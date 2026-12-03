// 成就：全部从本地数据算出。解锁时间存在统计（codevocab.stats.v1 的 ach）里，随 Settings Sync 同步。
// 这个文件不依赖 vscode 模块。清单见 docs/design/0.4-daily-dictation.md「成就」。

import type { Grade } from './scheduler';

export interface Achievement {
  id: string;
  /** 名字用英文，和编译风格的结果页一致 */
  name: string;
  /** 怎么解锁 */
  desc: string;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'hello-world', name: 'Hello, World', desc: '完成第一组听写' },
  { id: 'zero-warnings', name: '0 warnings', desc: '一组至少 5 个词，全部一次写对，没用提示' },
  { id: 'speedrun', name: 'Speedrun', desc: '一组至少 5 个词，全部评「简单」' },
  { id: 'ship-it', name: 'Ship it', desc: '连续打卡 7 天' },
  { id: 'never-break-the-build', name: 'Never break the build', desc: '连续打卡 30 天' },
  { id: 'hotfix', name: 'Hotfix', desc: '一个忘记过 3 次的词，隔了 7 天以上再听写时一次写对' },
  { id: 'inbox-zero', name: 'Inbox zero', desc: '一天里复习了至少 20 个词，并且把到期的词全部复习完' },
  { id: 'night-owl', name: 'Night owl', desc: '在凌晨 0–4 点完成一组听写' },
  { id: '1k-commits', name: '1k commits', desc: '累计听写 1000 个词' },
  { id: 'full-coverage', name: '100% coverage', desc: '一本单词本里的每个词都听写过' },
];

/** 一组最少多少个词才算 0 warnings、Speedrun */
export const SESSION_MIN = 5;
export const HOTFIX_LAPSES = 3;
export const HOTFIX_DAYS = 7;
export const INBOX_ZERO_MIN = 20;

const DAY = 86_400_000;
const GOOD = 3;
const EASY = 4;

/** 判定用到的事实。调用方只填当时知道的部分，没填的那几个成就这次不判定 */
export interface AchievementFacts {
  /** 刚结束的一组（练习不算） */
  session?: { grades: readonly Grade[]; endTime: number };
  /** 刚答的一题，以及答题前这个词的卡片 */
  answer?: { grade: Grade; time: number; prevLapses: number; prevLastReview: number };
  /** 当前连续打卡天数 */
  streak?: number;
  /** 累计听写词数 */
  total?: number;
  /** 今天复习完的词数，以及今天还有没有到期没复习的词 */
  reviews?: { doneToday: number; dueLeft: number };
  /** 有没有一本单词本的词全部听写过 */
  coveredBook?: boolean;
}

/** 按这些事实满足条件的成就 id（包括已经解锁过的，由调用方过滤） */
export function satisfied(f: AchievementFacts): string[] {
  const ids: string[] = [];
  if (f.session && f.session.grades.length > 0) {
    const g = f.session.grades;
    ids.push('hello-world');
    if (g.length >= SESSION_MIN && g.every((x) => x >= GOOD)) {
      ids.push('zero-warnings');
    }
    if (g.length >= SESSION_MIN && g.every((x) => x === EASY)) {
      ids.push('speedrun');
    }
    if (new Date(f.session.endTime).getHours() < 4) {
      ids.push('night-owl');
    }
  }
  if (f.streak !== undefined) {
    if (f.streak >= 7) {
      ids.push('ship-it');
    }
    if (f.streak >= 30) {
      ids.push('never-break-the-build');
    }
  }
  const a = f.answer;
  if (a && a.grade >= GOOD && a.prevLapses >= HOTFIX_LAPSES && a.prevLastReview > 0 && a.time - a.prevLastReview >= HOTFIX_DAYS * DAY) {
    ids.push('hotfix');
  }
  if (f.reviews && f.reviews.doneToday >= INBOX_ZERO_MIN && f.reviews.dueLeft === 0) {
    ids.push('inbox-zero');
  }
  if (f.total !== undefined && f.total >= 1000) {
    ids.push('1k-commits');
  }
  if (f.coveredBook) {
    ids.push('full-coverage');
  }
  return ids;
}

/** 把新满足的成就记上解锁时间，返回新解锁的 id（按清单顺序） */
export function unlock(ach: Readonly<Record<string, number>>, ids: readonly string[], time: number): { ach: Record<string, number>; unlocked: string[] } {
  const known = new Set(ACHIEVEMENTS.map((x) => x.id));
  const fresh = ACHIEVEMENTS.map((x) => x.id).filter((id) => ids.includes(id) && !(id in ach) && known.has(id));
  if (!fresh.length) {
    return { ach: ach as Record<string, number>, unlocked: [] };
  }
  const next = { ...ach };
  fresh.forEach((id) => (next[id] = time));
  return { ach: next, unlocked: fresh };
}

export function achievementName(id: string): string {
  return ACHIEVEMENTS.find((x) => x.id === id)?.name ?? id;
}
