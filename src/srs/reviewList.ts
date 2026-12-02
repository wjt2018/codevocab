// 复习列表：把卡片整理成表格行，按条件筛选、排序。
// 这个文件不依赖 vscode 模块。界面见 docs/design/0.4-daily-dictation.md「复习列表」。

import { CardRecord, FLAG_EXCLUDED } from './store';

/** 错误次数达到多少算“易错词” */
export const LAPSED_MIN = 2;

export interface ReviewRow {
  /** 卡片 key（小写单词） */
  key: string;
  /** 显示用的单词（保留词库里的大小写）；查不到词条时就是 key */
  word: string;
  /** 简短释义；查不到词条时为空 */
  meaning: string;
  /** 当前记忆保持率 0–1；还没听写过时为 null */
  r: number | null;
  due: number;
  reps: number;
  lapses: number;
  /** 首次来源词库 id */
  book: string;
  /** 今天切日前到期、没被排除：会进今日复习 */
  isDue: boolean;
  excluded: boolean;
}

export type ReviewFilter = 'all' | 'due' | 'lapsed';
export type ReviewSort = 'r' | 'due' | 'reps' | 'lapses' | 'word';

export interface ReviewQuery {
  filter: ReviewFilter;
  /** 只看某本词库；空字符串表示全部 */
  book: string;
  /** 按单词或释义搜索，不区分大小写 */
  search: string;
  sort: ReviewSort;
  desc: boolean;
}

export const DEFAULT_REVIEW_QUERY: ReviewQuery = { filter: 'all', book: '', search: '', sort: 'r', desc: false };

/**
 * 卡片做成表格行。还没听写过的卡片（reps 为 0）不列出。
 * dueBefore：今天切日的时刻，和每日任务挑复习词用同一个界限。
 */
export function buildReviewRows(
  cards: Iterable<[string, CardRecord]>,
  dueBefore: number,
  retrievability: (card: CardRecord) => number | undefined,
  lookup: (key: string, card: CardRecord) => { word: string; meaning: string } | undefined,
): ReviewRow[] {
  const rows: ReviewRow[] = [];
  for (const [key, card] of cards) {
    if (card.reps === 0) {
      continue;
    }
    const excluded = (card.flags & FLAG_EXCLUDED) !== 0;
    const entry = lookup(key, card);
    rows.push({
      key,
      word: entry?.word ?? key,
      meaning: entry?.meaning ?? '',
      r: retrievability(card) ?? null,
      due: card.due,
      reps: card.reps,
      lapses: card.lapses,
      book: card.book,
      isDue: !excluded && card.due < dueBefore,
      excluded,
    });
  }
  return rows;
}

/** 按条件筛选、排序，返回新数组 */
export function queryReviewRows(rows: readonly ReviewRow[], q: ReviewQuery): ReviewRow[] {
  const search = q.search.trim().toLowerCase();
  const result = rows.filter(
    (row) =>
      (q.filter === 'all' || (q.filter === 'due' ? row.isDue : row.lapses >= LAPSED_MIN)) &&
      (!q.book || row.book === q.book) &&
      (!search || row.key.includes(search) || row.meaning.toLowerCase().includes(search)),
  );
  const dir = q.desc ? -1 : 1;
  result.sort(
    (a, b) =>
      (q.sort === 'r' ? nullsLast(a.r, b.r) : 0) || dir * compareBy(q.sort, a, b) || a.due - b.due || compareText(a.key, b.key),
  );
  return result;
}

/** 每本词库有几个词，用于筛选下拉框，按数量从多到少 */
export function countByBook(rows: readonly ReviewRow[]): { book: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.book, (counts.get(row.book) ?? 0) + 1);
  }
  return [...counts]
    .map(([book, count]) => ({ book, count }))
    .sort((a, b) => b.count - a.count || compareText(a.book, b.book));
}

/** 校验网页发来的查询条件，不认识的字段用默认值 */
export function parseReviewQuery(value: unknown): ReviewQuery {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof ReviewQuery, unknown>>;
  const pick = <T extends string>(x: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(x as T) ? (x as T) : fallback;
  return {
    filter: pick(v.filter, ['all', 'due', 'lapsed'], DEFAULT_REVIEW_QUERY.filter),
    book: typeof v.book === 'string' ? v.book : '',
    search: typeof v.search === 'string' ? v.search.slice(0, 100) : '',
    sort: pick(v.sort, ['r', 'due', 'reps', 'lapses', 'word'], DEFAULT_REVIEW_QUERY.sort),
    desc: v.desc === true,
  };
}

function compareBy(sort: ReviewSort, a: ReviewRow, b: ReviewRow): number {
  switch (sort) {
    case 'r':
      // 有一边为 null 时已经由 nullsLast 处理
      return (a.r ?? 0) - (b.r ?? 0);
    case 'due':
      return a.due - b.due;
    case 'reps':
      return a.reps - b.reps;
    case 'lapses':
      return a.lapses - b.lapses;
    case 'word':
      return compareText(a.key, b.key);
  }
}

/** 没有 R 的排在最后，不受升降序影响 */
function nullsLast(a: number | null, b: number | null): number {
  return a === null ? (b === null ? 0 : 1) : b === null ? -1 : 0;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
