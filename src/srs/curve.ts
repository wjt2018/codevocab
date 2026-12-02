// 单词遗忘曲线：用作答日志重放 FSRS，算出每次听写后的稳定性，画出记忆保持率随时间下降、听写后跳回的曲线。
// 这个文件不依赖 vscode 模块，也不直接依赖 ts-fsrs（重放和遗忘曲线由调用方传入）。
// 界面见 docs/design/0.4-daily-dictation.md「单词遗忘曲线」。

import type { QuestionKind, ReviewLogRow } from './reviewLog';
import type { Grade } from './scheduler';
import type { CardRecord } from './store';

const DAY = 86_400_000;
/** 卡片的时间存到分钟，和日志的毫秒时间比较时允许这么多误差 */
const SAME_TIME = 60_000;
/** 每段曲线取多少个点 */
const SAMPLES = 48;

export interface CurvePoint {
  time: number;
  kind: QuestionKind;
  grade: Grade;
  elapsedMs: number;
  hintLevel: number;
  answer: string;
  /** 听写前一刻的记忆保持率；第一次听写时为 null */
  rBefore: number | null;
}

/** 曲线上的一个采样点：[时间戳, 保持率 0–1] */
export type Sample = [time: number, r: number];

export interface WordCurve {
  /** 作答日志里这个词的每一次听写，按时间排序 */
  points: CurvePoint[];
  /** 过去的曲线，每段从一次听写开始，到下一次听写（或现在）结束 */
  history: Sample[][];
  /** 从现在往后的预测，画成虚线 */
  future: Sample[];
  /** 横轴范围 */
  start: number;
  end: number;
  now: number;
  due: number;
  /**
   * 卡片的复习次数比日志里的多：有的听写记录不在这台电脑上（比如在别的电脑听写，卡片同步过来了，日志不同步）。
   * 这时最后一段曲线仍按卡片画，前面缺的部分没有点
   */
  missing: number;
}

export interface CurveInput {
  card: CardRecord;
  /** 这个词的作答日志，顺序不限 */
  logs: readonly ReviewLogRow[];
  now: number;
  /** 重放一次听写：和真正听写时用同一个调度器 */
  review: (card: CardRecord | undefined, grade: Grade, time: number) => CardRecord;
  /** 遗忘曲线 R(t, S)，t 以天计，可以是小数 */
  forgettingCurve: (elapsedDays: number, stability: number) => number;
}

/** 算一个词的遗忘曲线。卡片还没听写过时返回 undefined */
export function buildWordCurve(input: CurveInput): WordCurve | undefined {
  const { card, now, forgettingCurve } = input;
  if (card.reps === 0 || !card.lastReview) {
    return undefined;
  }
  const logs = [...input.logs].sort((a, b) => a[0] - b[0]);

  // 重放日志：每次听写后的卡片状态
  const states: CardRecord[] = [];
  let state: CardRecord | undefined;
  const points: CurvePoint[] = logs.map(([time, , kind, grade, elapsedMs, hintLevel, answer]) => {
    const rBefore = state ? forgettingCurve((time - state.lastReview) / DAY, state.stability) : null;
    state = input.review(state, grade, time);
    states.push(state);
    return { time, kind, grade, elapsedMs, hintLevel, answer, rBefore };
  });

  // 最后一段以卡片为准：日志可能不全，或者日志里的旧记录是导入的
  const last = points.length ? points[points.length - 1].time : undefined;
  const cardIsLatest = last === undefined || card.lastReview > last - SAME_TIME;
  const current = cardIsLatest ? card : states[states.length - 1];
  const currentStart = cardIsLatest ? card.lastReview : (last as number);

  const segment = (from: number, to: number, stability: number): Sample[] => {
    const samples: Sample[] = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const t = from + ((to - from) * i) / SAMPLES;
      samples.push([t, forgettingCurve((t - from) / DAY, stability)]);
    }
    return samples;
  };

  const history: Sample[][] = [];
  points.forEach((p, i) => {
    const next = i + 1 < points.length ? points[i + 1].time : currentStart;
    // 最后一个点就是卡片的上次复习时，由下面的「当前段」来画
    if (next - p.time > SAME_TIME) {
      history.push(segment(p.time, Math.min(next, now), states[i].stability));
    }
  });
  const nowEnd = Math.max(now, currentStart);
  history.push(segment(currentStart, nowEnd, current.stability));

  const start = points.length ? Math.min(points[0].time, currentStart) : currentStart;
  const due = current.due;
  const until = Math.max(due, nowEnd);
  // 到期日之后再多画一点，看得出曲线还在往下走
  const end = until + Math.max(3 * DAY, (until - start) * 0.25);
  const future = segment(nowEnd, end, current.stability).map(([t]): Sample => [t, forgettingCurve((t - currentStart) / DAY, current.stability)]);

  return {
    points,
    history,
    future,
    start,
    end,
    now,
    due,
    missing: Math.max(0, card.reps - points.length),
  };
}
