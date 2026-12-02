// 分享卡片：本周或本月的成绩汇总，以及它的 Markdown 版本。PNG 版在学习中心网页里用 canvas 画。
// 这个文件不依赖 vscode 模块。界面见 docs/design/0.4-daily-dictation.md「分享卡片」。

import { DayRow, addDays, weekStart } from './stats';

export type SharePeriod = 'week' | 'month';

export interface ShareDay {
  date: string;
  answers: number;
  checked: boolean;
  /** 不在这个周期里（月历前后补齐的格子），或者还没到 */
  outside: boolean;
}

export interface ShareSummary {
  period: SharePeriod;
  /** 周期的第一天和今天（含） */
  from: string;
  to: string;
  answers: number;
  passed: number;
  /** 打过卡的天数 */
  checkedDays: number;
  /** 有听写的天数 */
  activeDays: number;
  streak: number;
  /** 这个周期里解锁的成就名字 */
  achievements: string[];
  /** 日历：从第一周的周一到最后一周的周日，每 7 个一行 */
  calendar: ShareDay[];
}

/**
 * 汇总一个周期：本周是这周一到今天，本月是这个月 1 号到今天。
 * achievements：这个周期里解锁的成就名字，由调用方按解锁时间筛好。
 */
export function shareSummary(
  days: Readonly<Record<string, DayRow>>,
  today: string,
  period: SharePeriod,
  streak: number,
  achievements: string[],
): ShareSummary {
  const from = period === 'week' ? weekStart(today) : today.slice(0, 8) + '01';
  let answers = 0;
  let passed = 0;
  let checkedDays = 0;
  let activeDays = 0;
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const row = days[d];
    if (row) {
      answers += row[0];
      passed += row[1];
      checkedDays += row[2];
      activeDays += row[0] > 0 ? 1 : 0;
    }
  }
  // 日历按整周排；本月的最后一周补到周日
  const end = period === 'week' ? addDays(from, 6) : addDays(weekStart(lastDayOfMonth(today)), 6);
  const calendar: ShareDay[] = [];
  for (let d = weekStart(from); d <= end; d = addDays(d, 1)) {
    const row = days[d];
    const outside = d < from || d > today;
    calendar.push({ date: d, answers: outside ? 0 : row?.[0] ?? 0, checked: !outside && row?.[2] === 1, outside });
  }
  return { period, from, to: today, answers, passed, checkedDays, activeDays, streak, achievements, calendar };
}

/** Markdown 版：几行文字加一个 emoji 日历，方便贴到聊天、issue、周报里 */
export function shareMarkdown(s: ShareSummary): string {
  const title = s.period === 'week' ? '本周' : `${Number(s.from.slice(5, 7))} 月`;
  const lines = [`**CodeVocab ${title}背单词成绩**（${s.from} – ${s.to}）`, ''];
  if (s.answers) {
    lines.push(`- 听写 ${s.answers} 个词，正确率 ${Math.round((s.passed / s.answers) * 100)}%`);
  } else {
    lines.push('- 还没有听写');
  }
  lines.push(`- 打卡 ${s.checkedDays} 天，连续打卡 ${s.streak} 天`);
  if (s.achievements.length) {
    lines.push(`- 解锁成就：${s.achievements.join('、')}`);
  }
  lines.push('', '| 一 | 二 | 三 | 四 | 五 | 六 | 日 |', '|:-:|:-:|:-:|:-:|:-:|:-:|:-:|');
  for (let i = 0; i < s.calendar.length; i += 7) {
    const cells = s.calendar.slice(i, i + 7).map((d) => (d.outside ? ' ' : d.checked ? '🟩' : d.answers ? '🟨' : '⬜'));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('', '🟩 打卡　🟨 听写了但没完成任务　⬜ 没学', '', '—— 来自 VS Code 插件 CodeVocab · 码上背单词');
  return lines.join('\n');
}

function lastDayOfMonth(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
