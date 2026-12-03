// 复习调度：封装 ts-fsrs，把听写评分换算成下次到期时间，计算记忆保持率 R。
// 这个文件不依赖 vscode 模块。卡片格式见 store.ts。

import { Card, FSRS, Rating, State, fsrs, generatorParameters } from 'ts-fsrs';
import type { CardRecord } from './store';

/** 听写评分，数值和 ts-fsrs 的 Rating 一致 */
export const Grade = {
  Again: Rating.Again,
  Hard: Rating.Hard,
  Good: Rating.Good,
  Easy: Rating.Easy,
} as const;
export type Grade = (typeof Grade)[keyof typeof Grade];

export interface SchedulerOptions {
  /** 目标保持率，0.8–0.95，默认 0.9，超出范围时取边界值 */
  requestRetention?: number;
  /** 最大间隔天数，默认 365 */
  maximumInterval?: number;
  /** 间隔随机抖动，默认开启；测试时关掉以便结果可预测 */
  enableFuzz?: boolean;
}

const DAY = 86_400_000;

export const DEFAULT_RETENTION = 0.9;
export const MIN_RETENTION = 0.8;
export const MAX_RETENTION = 0.95;

export class Scheduler {
  private readonly f: FSRS;

  constructor(options: SchedulerOptions = {}) {
    const retention = clampRetention(options.requestRetention);
    this.f = fsrs(
      generatorParameters({
        request_retention: retention,
        maximum_interval: options.maximumInterval ?? 365,
        enable_fuzz: options.enableFuzz ?? true,
        // 只按天排期，不做分钟级的短期复习。见 ADR 0001
        enable_short_term: false,
      }),
    );
  }

  /** 一张还没听写过的新卡片 */
  newCard(book: string, now: number): CardRecord {
    return { due: now, stability: 0, difficulty: 0, state: 0, reps: 0, lapses: 0, lastReview: 0, book, flags: 0 };
  }

  /**
   * 记一次听写结果，返回更新后的卡片。传入的卡片不会被修改。
   * card 为 undefined 时当作新词，book 记为首次来源词库。
   */
  review(card: CardRecord | undefined, grade: Grade, now: number, book: string): CardRecord {
    const base = card ?? this.newCard(book, now);
    const next = this.f.next(toFsrsCard(base), new Date(now), grade).card;
    return {
      due: next.due.getTime(),
      stability: next.stability,
      difficulty: next.difficulty,
      state: next.state as CardRecord['state'],
      reps: next.reps,
      lapses: next.lapses,
      lastReview: now,
      book: base.book,
      flags: base.flags,
    };
  }

  /** 目标保持率，曲线上画参考线用 */
  get targetRetention(): number {
    return this.f.parameters.request_retention;
  }

  /** 遗忘曲线：上次复习后过了 elapsedDays 天（可以是小数）时的记忆保持率 */
  forgettingCurve(elapsedDays: number, stability: number): number {
    return stability > 0 ? this.f.forgetting_curve(Math.max(0, elapsedDays), stability) : 0;
  }

  /** 当前记忆保持率 R（0–1）。还没听写过的词返回 undefined */
  retrievability(card: CardRecord, now: number): number | undefined {
    if (card.state === State.New || !card.lastReview) {
      return undefined;
    }
    return this.f.get_retrievability(toFsrsCard(card), new Date(now), false);
  }
}

/** 把存储里的卡片还原成 ts-fsrs 的 Card */
export function toFsrsCard(c: CardRecord): Card {
  return {
    due: new Date(c.due),
    stability: c.stability,
    difficulty: c.difficulty,
    // 已废弃字段，库会根据 last_review 自己算
    elapsed_days: 0,
    scheduled_days: c.lastReview ? Math.max(0, Math.round((c.due - c.lastReview) / DAY)) : 0,
    // 关闭短期复习后恒为 0
    learning_steps: 0,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state as State,
    last_review: c.lastReview ? new Date(c.lastReview) : undefined,
  };
}

/** 目标保持率限制在 0.8–0.95；没填或不是数字时用 0.9 */
export function clampRetention(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_RETENTION;
  }
  return Math.min(Math.max(value, MIN_RETENTION), MAX_RETENTION);
}
