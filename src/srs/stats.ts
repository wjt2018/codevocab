// 学习统计：每天听写了多少词、是否打卡、连续打卡天数、个人纪录、每周小结、热力图数据。
// 存在 globalState 的 codevocab.stats.v1 里，随 Settings Sync 同步。
// 这个文件不依赖 vscode 模块。规则见 docs/design/0.4-daily-dictation.md「自我对比」。

import type { ReviewLogRow } from './reviewLog';
import type { Grade } from './scheduler';
import type { Memento } from './store';
import { dayKey } from './daily';

/** globalState 里存统计的 key，需要用 setKeysForSync 声明同步 */
export const STATS_KEY = 'codevocab.stats.v1';

/** 一天的记录：[听写词数, 其中没评「忘记」的词数, 是否打卡 0/1] */
export type DayRow = [answers: number, passed: number, checked: 0 | 1];

export interface Records {
  /** 单组最高正确率（一组至少 ACCURACY_MIN 个词才算） */
  accuracy?: { passed: number; total: number; time: number };
  /** 最长连对：连续多少个词没评「忘记」，可以跨组 */
  run?: { n: number; time: number };
  /** 最快写对：拼写题一次写对、没用提示，单词至少 FASTEST_MIN_LETTERS 个字母 */
  fastest?: { word: string; ms: number; time: number };
}

export interface StatsV1 {
  v: 1;
  /** 学习日（按切日时刻算）-> 当天的记录 */
  days: Record<string, DayRow>;
  /** 累计听写词数（不随旧日期的清理而减少） */
  total: number;
  /** 当前连对了多少个 */
  run: number;
  records: Records;
  /** 已解锁的成就：id -> 解锁时间。0.6.0 早期的数据可能没有这一项 */
  ach: Record<string, number>;
}

export type RecordKind = keyof Records;

/** 单组正确率纪录要求一组至少这么多个词，避免 1/1 = 100% */
export const ACCURACY_MIN = 5;
/** 最快写对纪录要求单词至少这么多个字母 */
export const FASTEST_MIN_LETTERS = 4;
/** 每周（周一到周日）可以漏几天不断签：一周只有 5 个工作日 */
export const MISSES_PER_WEEK = 2;
/** 每天的记录保留多少天：热力图要一年，连续打卡再多留一些 */
export const KEEP_DAYS = 800;

const GOOD = 3 as Grade;
const AGAIN = 1 as Grade;

export function emptyStats(): StatsV1 {
  return { v: 1, days: {}, total: 0, run: 0, records: {}, ach: {} };
}

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 从 globalState 读出的原始值解析出统计；格式不认识时返回 undefined，坏的部分丢掉 */
export function parseStats(value: unknown): StatsV1 | undefined {
  const s = value as Partial<StatsV1> | null;
  if (!s || typeof s !== 'object' || s.v !== 1) {
    return undefined;
  }
  const result = emptyStats();
  if (s.days && typeof s.days === 'object') {
    for (const [date, row] of Object.entries(s.days)) {
      if (DATE_RE.test(date) && Array.isArray(row) && row.length === 3 && isNum(row[0]) && isNum(row[1]) && (row[2] === 0 || row[2] === 1)) {
        result.days[date] = [row[0], Math.min(row[1], row[0]), row[2]];
      }
    }
  }
  result.total = isNum(s.total) ? s.total : 0;
  result.run = isNum(s.run) ? s.run : 0;
  const r = (s.records ?? {}) as Records;
  if (r.accuracy && isNum(r.accuracy.passed) && isNum(r.accuracy.total) && isNum(r.accuracy.time) && r.accuracy.total > 0) {
    result.records.accuracy = { passed: r.accuracy.passed, total: r.accuracy.total, time: r.accuracy.time };
  }
  if (r.run && isNum(r.run.n) && isNum(r.run.time)) {
    result.records.run = { n: r.run.n, time: r.run.time };
  }
  if (r.fastest && typeof r.fastest.word === 'string' && isNum(r.fastest.ms) && isNum(r.fastest.time)) {
    result.records.fastest = { word: r.fastest.word, ms: r.fastest.ms, time: r.fastest.time };
  }
  if (s.ach && typeof s.ach === 'object') {
    for (const [id, time] of Object.entries(s.ach)) {
      if (isNum(time)) {
        result.ach[id] = time;
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 记录作答和一组的结果
// ---------------------------------------------------------------------------

export interface AnswerEvent {
  time: number;
  /** 学习日 */
  day: string;
  word: string;
  mode: 'spell' | 'choice' | 'pronounce';
  grade: Grade;
  elapsedMs: number;
}

export interface Updated {
  stats: StatsV1;
  /** 这次打破了哪些纪录（之前已经有纪录、这次更好才算；第一次产生纪录不算） */
  broken: RecordKind[];
}

function clone(s: StatsV1): StatsV1 {
  return { ...s, days: { ...s.days }, records: { ...s.records }, ach: { ...s.ach } };
}

/** 记一次计入复习安排的作答（组末重考和练习不记） */
export function applyAnswer(stats: StatsV1, e: AnswerEvent): Updated {
  const s = clone(stats);
  const broken: RecordKind[] = [];
  const passed = e.grade > AGAIN;
  const [n, p, checked] = s.days[e.day] ?? [0, 0, 0];
  s.days[e.day] = [n + 1, p + (passed ? 1 : 0), checked];
  s.total += 1;

  s.run = passed ? s.run + 1 : 0;
  if (passed && (!s.records.run || s.run > s.records.run.n)) {
    if (s.records.run) {
      broken.push('run');
    }
    s.records.run = { n: s.run, time: e.time };
  }

  const letters = e.word.replace(/[^a-z]/gi, '').length;
  if (e.mode === 'spell' && e.grade >= GOOD && letters >= FASTEST_MIN_LETTERS && e.elapsedMs > 0) {
    const ms = Math.round(e.elapsedMs);
    if (!s.records.fastest || ms < s.records.fastest.ms) {
      if (s.records.fastest) {
        broken.push('fastest');
      }
      s.records.fastest = { word: e.word, ms, time: e.time };
    }
  }
  return { stats: s, broken };
}

/** 一组结束：更新单组最高正确率 */
export function applySession(stats: StatsV1, time: number, passed: number, total: number): Updated {
  if (total < ACCURACY_MIN) {
    return { stats, broken: [] };
  }
  const best = stats.records.accuracy;
  if (!isBetterAccuracy(passed, total, best)) {
    return { stats, broken: [] };
  }
  const s = clone(stats);
  s.records.accuracy = { passed, total, time };
  return { stats: s, broken: best ? ['accuracy'] : [] };
}

/** 正确率更高，或者一样高但这组词更多 */
function isBetterAccuracy(passed: number, total: number, best: Records['accuracy']): boolean {
  if (!best) {
    return true;
  }
  const a = passed * best.total;
  const b = best.passed * total;
  return a > b || (a === b && total > best.total);
}

/** 今天打卡。已经打过卡时原样返回 */
export function checkIn(stats: StatsV1, day: string): StatsV1 {
  const row = stats.days[day];
  if (row?.[2] === 1) {
    return stats;
  }
  const s = clone(stats);
  s.days[day] = [row?.[0] ?? 0, row?.[1] ?? 0, 1];
  return s;
}

/** 删掉 KEEP_DAYS 天以前的记录 */
export function prune(stats: StatsV1, today: string): StatsV1 {
  const oldest = addDays(today, -KEEP_DAYS);
  const old = Object.keys(stats.days).filter((d) => d < oldest);
  if (!old.length) {
    return stats;
  }
  const s = clone(stats);
  old.forEach((d) => delete s.days[d]);
  return s;
}

// ---------------------------------------------------------------------------
// 连续打卡
// ---------------------------------------------------------------------------

/**
 * 连续打卡天数：从今天往前数打过卡的天数。今天还没打卡不算断（今天还没结束）。
 * 每周（周一到周日）可以漏 MISSES_PER_WEEK 天不断签，漏的那几天不计入天数；同一周再多漏一天就断了。
 */
export function currentStreak(days: Readonly<Record<string, DayRow>>, today: string): number {
  const checkedDays = Object.keys(days).filter((d) => days[d][2] === 1);
  if (!checkedDays.length) {
    return 0;
  }
  const earliest = checkedDays.reduce((a, b) => (a < b ? a : b));
  const missed = new Map<string, number>();
  let n = 0;
  let d = days[today]?.[2] === 1 ? today : addDays(today, -1);
  while (d >= earliest) {
    if (days[d]?.[2] === 1) {
      n++;
    } else {
      const week = weekStart(d);
      const n = (missed.get(week) ?? 0) + 1;
      if (n > MISSES_PER_WEEK) {
        break;
      }
      missed.set(week, n);
    }
    d = addDays(d, -1);
  }
  return n;
}

// ---------------------------------------------------------------------------
// 每周小结、热力图
// ---------------------------------------------------------------------------

export interface WeekTotals {
  answers: number;
  passed: number;
}

/** 本周（周一到今天）和上周的听写词数、没评「忘记」的词数 */
export function weekSummary(days: Readonly<Record<string, DayRow>>, today: string): { thisWeek: WeekTotals; lastWeek: WeekTotals } {
  const monday = weekStart(today);
  const lastMonday = addDays(monday, -7);
  const sum = (from: string, to: string): WeekTotals => {
    const t = { answers: 0, passed: 0 };
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const row = days[d];
      if (row) {
        t.answers += row[0];
        t.passed += row[1];
      }
    }
    return t;
  };
  return { thisWeek: sum(monday, today), lastWeek: sum(lastMonday, addDays(monday, -1)) };
}

export interface HeatmapDay {
  date: string;
  answers: number;
  checked: boolean;
}

/** 热力图：从 weeks 周前的周一到今天，每天一格，按日期排序（每 7 个是一列） */
export function heatmapDays(days: Readonly<Record<string, DayRow>>, today: string, weeks = 53): HeatmapDay[] {
  const result: HeatmapDay[] = [];
  for (let d = addDays(weekStart(today), -7 * (weeks - 1)); d <= today; d = addDays(d, 1)) {
    const row = days[d];
    result.push({ date: d, answers: row?.[0] ?? 0, checked: row?.[2] === 1 });
  }
  return result;
}

// ---------------------------------------------------------------------------
// 从作答日志补出统计（升级到 0.6.0 后第一次启动时），导入时合并
// ---------------------------------------------------------------------------

/**
 * 用作答日志补出统计。日志里没有当天的任务，不知道那天有没有完成，
 * 所以有听写记录的日子都算打过卡。日志里也没有分组，单组正确率纪录补不出来。
 */
export function statsFromLogs(logs: readonly ReviewLogRow[], dayStartHour: number): StatsV1 {
  let s = emptyStats();
  for (const [time, word, kind, grade, elapsedMs] of [...logs].sort((a, b) => a[0] - b[0])) {
    const day = dayKey(time, dayStartHour);
    const mode = kind === 'listen' || kind === 'read' ? 'spell' : 'choice';
    s = applyAnswer(s, { time, day, word, mode, grade, elapsedMs }).stats;
    s = checkIn(s, day);
  }
  return s;
}

/** 合并两份统计（导入学习记录时）：每天每项取较大的，纪录取较好的 */
export function mergeStats(a: StatsV1, b: StatsV1): StatsV1 {
  const s = clone(a);
  for (const [date, row] of Object.entries(b.days)) {
    const mine = s.days[date];
    s.days[date] = mine
      ? [Math.max(mine[0], row[0]), Math.max(mine[1], row[1]), (mine[2] || row[2]) as 0 | 1]
      : row;
  }
  s.total = Math.max(a.total, b.total);
  const ra = a.records;
  const rb = b.records;
  if (rb.accuracy && isBetterAccuracy(rb.accuracy.passed, rb.accuracy.total, ra.accuracy)) {
    s.records.accuracy = rb.accuracy;
  }
  if (rb.run && (!ra.run || rb.run.n > ra.run.n)) {
    s.records.run = rb.run;
  }
  if (rb.fastest && (!ra.fastest || rb.fastest.ms < ra.fastest.ms)) {
    s.records.fastest = rb.fastest;
  }
  // 成就：两边解锁过的都算，解锁时间取较早的
  for (const [id, time] of Object.entries(b.ach)) {
    s.ach[id] = id in s.ach ? Math.min(s.ach[id], time) : time;
  }
  return s;
}

// ---------------------------------------------------------------------------
// 存储
// ---------------------------------------------------------------------------

/**
 * 统计仓库。每次改动都先重新读一遍存储，在最新数据上改完立即写回：
 * 多个窗口各自听写时，按天累加的词数不会互相覆盖。
 */
export class StatsStore {
  private writing: Promise<unknown> = Promise.resolve();

  constructor(private readonly memento: Memento) {}

  /** 存储里还没有统计（新装或刚从 0.5.0 升级） */
  get isEmpty(): boolean {
    return parseStats(this.memento.get(STATS_KEY)) === undefined;
  }

  read(): StatsV1 {
    return parseStats(this.memento.get(STATS_KEY)) ?? emptyStats();
  }

  /** 在最新数据上改，然后写回。fn 返回的附加结果原样返回 */
  update<T>(today: string, fn: (s: StatsV1) => { stats: StatsV1; result: T }): Promise<T> {
    const run = this.writing.catch(() => undefined).then(async () => {
      const { stats, result } = fn(this.read());
      await this.memento.update(STATS_KEY, prune(stats, today));
      return result;
    });
    this.writing = run;
    return run;
  }
}

// ---------------------------------------------------------------------------
// 日期工具：'YYYY-MM-DD' 按日历计算，不受时区和夏令时影响
// ---------------------------------------------------------------------------

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 这一天所在周的周一 */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 周一为 0
  return addDays(date, -weekday);
}
