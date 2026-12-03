// 未来待复习量：未来若干天每天到期的词数，学习中心画柱状图用。
// 这个文件不依赖 vscode 模块。界面见 docs/design/0.4-daily-dictation.md「未来待复习量」。

import { dayEnd, dayKey } from './daily';
import { CardRecord, FLAG_EXCLUDED } from './store';

export interface ForecastDay {
  /** 学习日，'2026-12-02'，按切日时刻算 */
  date: string;
  /** 第一次复习的词：只听写过一次 */
  first: number;
  /** 已经复习过的老词 */
  stable: number;
}

/** 柱状图默认显示多少天（含今天） */
export const FORECAST_DAYS = 14;

/**
 * 从今天起 days 天，每天到期的词数。今天这一天也算上已经过期、还没复习的词，
 * 和每日任务挑复习词用同一个界限（今天切日前到期）。跳过已排除的和还没听写过的词。
 * 今天的数字是全部到期的词，可能超过每日复习上限，超出的会顺延到之后几天。
 */
export function dueForecast(
  cards: Iterable<[string, CardRecord]>,
  now: number,
  dayStartHour: number,
  days = FORECAST_DAYS,
): ForecastDay[] {
  // 每天的结束时刻。逐天往后推，夏令时那天也按本地时间的切日时刻算
  const ends: number[] = [];
  const result: ForecastDay[] = [];
  let t = now;
  for (let i = 0; i < days; i++) {
    result.push({ date: dayKey(t, dayStartHour), first: 0, stable: 0 });
    t = dayEnd(t, dayStartHour);
    ends.push(t);
  }
  for (const [, card] of cards) {
    if (card.flags & FLAG_EXCLUDED || card.reps === 0) {
      continue;
    }
    const i = ends.findIndex((end) => card.due < end);
    if (i < 0) {
      continue;
    }
    if (card.reps === 1) {
      result[i].first++;
    } else {
      result[i].stable++;
    }
  }
  return result;
}
