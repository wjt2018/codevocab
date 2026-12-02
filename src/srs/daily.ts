// 每日任务：切日、带种子的随机抽词、新词和复习词的配比、今日计划的存取与多窗口合并。
// 这个文件不依赖 vscode 模块，也不依赖 ts-fsrs（保持率由调用方传入）。
// 规则见 docs/design/0.4-daily-dictation.md「每日任务」。

import { CardRecord, FLAG_EXCLUDED, Memento, cardKey } from './store';

/** globalState 里存今日计划的 key，需要用 setKeysForSync 声明同步 */
export const DAILY_KEY = 'codevocab.daily.v1';

export interface DailyV1 {
  /** 学习日，'2026-12-01'，按切日时刻算 */
  date: string;
  /** 任务单词本 id */
  book: string;
  /** 今日新词（卡片 key，即小写单词） */
  newWords: string[];
  /** 今日复习词（卡片 key），可能来自其他单词本 */
  reviewWords: string[];
  /** 今天已听写过的词（卡片 key） */
  done: string[];
}

export interface DailySettings {
  /** 每日新词数，0 表示只复习 */
  newWords: number;
  /** 每日复习上限，超出的顺延到明天 */
  maxReviews: number;
  /** 每日总量上限，复习多时自动少给新词 */
  maxTotal: number;
  /** 新词抽取方式 */
  order: 'random' | 'sequential';
  /** 切日时刻（本地时间的小时，0–23） */
  dayStartHour: number;
}

export const DEFAULT_DAILY_SETTINGS: DailySettings = {
  newWords: 10,
  maxReviews: 30,
  maxTotal: 40,
  order: 'random',
  dayStartHour: 4,
};

export interface DailyInput {
  now: number;
  book: string;
  /** 任务单词本里的词，按词库顺序 */
  bookWords: readonly string[];
  /** 所有卡片，key 是小写单词 */
  cards: Iterable<[string, CardRecord]>;
  /** 卡片当前的记忆保持率；还没听写过时返回 undefined */
  retrievability: (card: CardRecord) => number | undefined;
  settings: DailySettings;
}

// ---------------------------------------------------------------------------
// 切日
// ---------------------------------------------------------------------------

/** 学习日的开始时刻：本地时间当天（或前一天）的切日时刻 */
export function dayStart(now: number, dayStartHour: number): number {
  const d = new Date(now);
  const day = d.getHours() < dayStartHour ? d.getDate() - 1 : d.getDate();
  return new Date(d.getFullYear(), d.getMonth(), day, dayStartHour).getTime();
}

/** 学习日的结束时刻，也就是下一个切日时刻 */
export function dayEnd(now: number, dayStartHour: number): number {
  const start = new Date(dayStart(now, dayStartHour));
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, dayStartHour).getTime();
}

/** 学习日的日期字符串，比如凌晨 4 点切日时，12 月 2 日 02:00 仍算 '2026-12-01' */
export function dayKey(now: number, dayStartHour: number): string {
  const d = new Date(dayStart(now, dayStartHour));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 已存的计划是否需要重新生成：只看是不是今天的。
 * 当天换了任务单词本或改了数量，按设计“明天生效”，由用户决定要不要手动重新生成。
 */
export function isStale(plan: DailyV1 | undefined, now: number, dayStartHour: number): boolean {
  return !plan || plan.date !== dayKey(now, dayStartHour);
}

// ---------------------------------------------------------------------------
// 生成今日任务
// ---------------------------------------------------------------------------

export function generateDaily(input: DailyInput): DailyV1 {
  const { now, book, settings } = input;
  const date = dayKey(now, settings.dayStartHour);
  const cards = new Map(input.cards);
  const reviewWords = pickReviews(cards, dayEnd(now, settings.dayStartHour), input.retrievability, settings.maxReviews);
  const newCount = Math.min(Math.max(0, settings.newWords), Math.max(0, settings.maxTotal - reviewWords.length));
  const newWords = pickNewWords(input.bookWords, cards, new Set(), newCount, settings.order, `${date}:${book}`);
  return { date, book, newWords, reviewWords, done: [] };
}

/**
 * 复习部分：今天结束前到期的词，按保持率从低到高，最多 limit 个。
 * 不限于任务单词本；跳过已排除的和还没听写过的。
 */
export function pickReviews(
  cards: ReadonlyMap<string, CardRecord>,
  before: number,
  retrievability: (card: CardRecord) => number | undefined,
  limit: number,
): string[] {
  const due: { word: string; r: number; due: number }[] = [];
  for (const [word, card] of cards) {
    if (card.flags & FLAG_EXCLUDED || card.reps === 0 || card.due >= before) {
      continue;
    }
    due.push({ word, r: retrievability(card) ?? 0, due: card.due });
  }
  due.sort((a, b) => a.r - b.r || a.due - b.due || (a.word < b.word ? -1 : 1));
  return due.slice(0, Math.max(0, limit)).map((d) => d.word);
}

/**
 * 新词部分：任务单词本里还没有卡片、也不在 skip 里的词，抽 count 个。
 * 随机时用 seed 做种子，同一个种子抽到的总是同一批。
 */
export function pickNewWords(
  bookWords: readonly string[],
  cards: ReadonlyMap<string, CardRecord>,
  skip: ReadonlySet<string>,
  count: number,
  order: 'random' | 'sequential',
  seed: string,
): string[] {
  if (count <= 0) {
    return [];
  }
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const w of bookWords) {
    const key = cardKey(w);
    if (!key || seen.has(key) || cards.has(key) || skip.has(key)) {
      continue;
    }
    seen.add(key);
    candidates.push(key);
  }
  if (order === 'sequential') {
    return candidates.slice(0, count);
  }
  return sample(candidates, count, seededRandom(seed));
}

/**
 * 重新生成今日任务：按当前设置重抽，已听写过的词保留在计划里。
 * 保存时要用 replace，否则会和旧计划取并集，换掉的词又回来了。
 */
export function regenerateDaily(old: DailyV1 | undefined, input: DailyInput): DailyV1 {
  const fresh = generateDaily(input);
  if (!old || old.date !== fresh.date) {
    return fresh;
  }
  const done = new Set(old.done);
  return {
    ...fresh,
    newWords: union(old.newWords.filter((w) => done.has(w)), fresh.newWords),
    reviewWords: union(old.reviewWords.filter((w) => done.has(w)), fresh.reviewWords),
    done: old.done,
  };
}

/** “再来 N 个”：追加新词到今日计划，返回新的计划 */
export function appendNewWords(
  plan: DailyV1,
  bookWords: readonly string[],
  cards: ReadonlyMap<string, CardRecord>,
  count: number,
  order: 'random' | 'sequential',
): DailyV1 {
  const skip = new Set([...plan.newWords, ...plan.reviewWords]);
  // 种子带上已有新词数，每次追加抽到的是不同的一批，但同样可以复现
  const extra = pickNewWords(bookWords, cards, skip, count, order, `${plan.date}:${plan.book}:${plan.newWords.length}`);
  return { ...plan, newWords: [...plan.newWords, ...extra] };
}

/** 标记一个词今天已听写过 */
export function markDone(plan: DailyV1, word: string): DailyV1 {
  const key = cardKey(word);
  return plan.done.includes(key) ? plan : { ...plan, done: [...plan.done, key] };
}

/** 今日任务里还没听写过的词，新词在前、复习词在后 */
export function remaining(plan: DailyV1): string[] {
  const done = new Set(plan.done);
  return [...plan.newWords, ...plan.reviewWords].filter((w) => !done.has(w));
}

// ---------------------------------------------------------------------------
// 存取与多窗口合并
// ---------------------------------------------------------------------------

export function parseDaily(value: unknown): DailyV1 | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const v = value as Partial<DailyV1>;
  const isList = (a: unknown): a is string[] => Array.isArray(a) && a.every((x) => typeof x === 'string');
  if (
    typeof v.date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(v.date) ||
    typeof v.book !== 'string' ||
    !isList(v.newWords) ||
    !isList(v.reviewWords) ||
    !isList(v.done)
  ) {
    return undefined;
  }
  return { date: v.date, book: v.book, newWords: v.newWords, reviewWords: v.reviewWords, done: v.done };
}

/**
 * 多窗口合并：同一天同一本词库时，各列表取并集（保持原有顺序）；
 * 日期不同时取较新的那天；同一天换了词库时以本窗口为准。
 */
export function mergeDaily(stored: DailyV1 | undefined, local: DailyV1): DailyV1 {
  if (!stored || stored.date < local.date) {
    return local;
  }
  if (stored.date > local.date) {
    return stored;
  }
  if (stored.book !== local.book) {
    return local;
  }
  return {
    date: local.date,
    book: local.book,
    newWords: union(stored.newWords, local.newWords),
    reviewWords: union(stored.reviewWords, local.reviewWords),
    done: union(stored.done, local.done),
  };
}

/** 读出今日计划 */
export function loadDaily(memento: Memento): DailyV1 | undefined {
  return parseDaily(memento.get(DAILY_KEY));
}

/** 写入今日计划：默认先和存储里的合并，返回实际写入的计划。replace 为 true 时直接覆盖 */
export async function saveDaily(memento: Memento, plan: DailyV1, replace = false): Promise<DailyV1> {
  const merged = replace ? plan : mergeDaily(loadDaily(memento), plan);
  await memento.update(DAILY_KEY, merged);
  return merged;
}

function union(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])];
}

// ---------------------------------------------------------------------------
// 带种子的随机
// ---------------------------------------------------------------------------

/** 由字符串种子得到一个 [0, 1) 的伪随机数生成器（FNV-1a 哈希 + mulberry32） */
export function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 从数组里不重复地随机取 count 个（部分 Fisher–Yates 洗牌），不修改原数组 */
function sample<T>(items: readonly T[], count: number, random: () => number): T[] {
  const a = items.slice();
  const n = Math.min(count, a.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(random() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

// ---------------------------------------------------------------------------
// 复习提醒
// ---------------------------------------------------------------------------

export interface ReminderInput {
  /** codevocab.review.reminder */
  enabled: boolean;
  /** 今日计划的日期；每日任务未开启或不可用时为 undefined */
  planDate: string | undefined;
  /** 上次提醒的日期 */
  lastDate: string | undefined;
  /** 今天还没听写的复习词数 */
  reviewsLeft: number;
}

/** 要不要提醒：开着提醒、今天有没听写的复习词、今天还没提醒过 */
export function shouldRemind(input: ReminderInput): boolean {
  return input.enabled && !!input.planDate && input.reviewsLeft > 0 && input.lastDate !== input.planDate;
}
