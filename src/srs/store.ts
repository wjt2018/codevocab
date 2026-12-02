// 复习卡片的存储：紧凑格式的压缩和展开、读写 globalState、多窗口合并。
// 这个文件不依赖 vscode 模块，也不依赖 ts-fsrs，方便直接用 node 测试。
// 格式说明见 docs/design/0.4-daily-dictation.md「数据模型与存储」。

/** globalState 里存卡片的 key，需要用 setKeysForSync 声明同步 */
export const CARDS_KEY = 'codevocab.cards.v1';

/** 卡片位标记：已排除（“太简单，不再复习”），不进今日任务 */
export const FLAG_EXCLUDED = 1;
/** 卡片位标记：收藏 */
export const FLAG_STARRED = 2;
/** 卡片位标记：上次听音选义选错了，下次复习还出听音选义，选对一次后去掉（0.5.0） */
export const FLAG_CHOICE_AGAIN = 4;

/** 内存里的卡片。时间都是毫秒时间戳，存储时压成分钟。 */
export interface CardRecord {
  /** 下次到期时间 */
  due: number;
  /** 稳定性 S（天） */
  stability: number;
  /** 难度 D（1–10） */
  difficulty: number;
  /** FSRS 状态：0 New、1 Learning、2 Review、3 Relearning。关闭短期复习后只有 0 和 2 */
  state: 0 | 1 | 2 | 3;
  reps: number;
  lapses: number;
  /** 上次听写时间；还没听写过时为 0 */
  lastReview: number;
  /** 首次来源词库 id，只用于复习列表筛选 */
  book: string;
  /** 位标记：FLAG_EXCLUDED、FLAG_STARRED、FLAG_CHOICE_AGAIN */
  flags: number;
}

/** 存储格式：每个词一个数组，比对象省掉字段名 */
export type CardRow = [
  due: number,
  stability: number,
  difficulty: number,
  state: 0 | 1 | 2 | 3,
  reps: number,
  lapses: number,
  lastReview: number,
  book: string,
  flags: number,
];

export interface CardsV1 {
  v: 1;
  cards: Record<string, CardRow>;
}

/** globalState 中本模块用到的部分，测试时可以用一个 Map 代替 */
export interface Memento {
  get<T>(key: string): T | undefined;
  /** vscode 的 Thenable 和 PromiseLike 结构相同，这里不引入 vscode 的类型 */
  update(key: string, value: unknown): PromiseLike<void>;
}

const MINUTE = 60_000;

/** 卡片 key：小写单词，词组里的连续空白合并成一个空格 */
export function cardKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function packRow(c: CardRecord): CardRow {
  return [
    Math.round(c.due / MINUTE),
    // 保留 3 位小数；四舍五入后不能变成 0，否则算保持率时会除以 0
    c.stability > 0 ? Math.max(round(c.stability, 3), 0.001) : 0,
    round(c.difficulty, 2),
    c.state,
    c.reps,
    c.lapses,
    Math.round(c.lastReview / MINUTE),
    c.book,
    c.flags,
  ];
}

export function unpackRow(row: CardRow): CardRecord {
  return {
    due: row[0] * MINUTE,
    stability: row[1],
    difficulty: row[2],
    state: row[3],
    reps: row[4],
    lapses: row[5],
    lastReview: row[6] * MINUTE,
    book: row[7],
    flags: row[8],
  };
}

/** 检查一行数据是否完整，坏数据（比如被手动改过）直接丢掉，不让它弄崩整个插件 */
export function isValidRow(row: unknown): row is CardRow {
  if (!Array.isArray(row) || row.length !== 9) {
    return false;
  }
  const nums = [row[0], row[1], row[2], row[4], row[5], row[6], row[8]];
  return (
    nums.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0) &&
    [0, 1, 2, 3].includes(row[3]) &&
    typeof row[7] === 'string'
  );
}

/** 从 globalState 读出的原始值解析出卡片；格式不认识时返回空表 */
export function parseCards(value: unknown): Map<string, CardRecord> {
  const result = new Map<string, CardRecord>();
  if (!value || typeof value !== 'object' || (value as CardsV1).v !== 1) {
    return result;
  }
  const cards = (value as CardsV1).cards;
  if (!cards || typeof cards !== 'object') {
    return result;
  }
  for (const [word, row] of Object.entries(cards)) {
    if (isValidRow(row)) {
      result.set(word, unpackRow(row));
    }
  }
  return result;
}

export function serializeCards(cards: ReadonlyMap<string, CardRecord>): CardsV1 {
  const out: Record<string, CardRow> = {};
  for (const [word, card] of cards) {
    out[word] = packRow(card);
  }
  return { v: 1, cards: out };
}

/**
 * 多窗口合并：以存储里的最新数据为底，把本窗口改过的词盖上去。
 * 同一个词两边都有时，保留 lastReview 较新的；一样新时以本窗口为准（比如只改了标记）。
 */
export function mergeCards(
  stored: ReadonlyMap<string, CardRecord>,
  local: ReadonlyMap<string, CardRecord>,
  dirty: Iterable<string>,
): Map<string, CardRecord> {
  const merged = new Map(stored);
  for (const word of dirty) {
    const mine = local.get(word);
    if (!mine) {
      continue;
    }
    const theirs = stored.get(word);
    if (!theirs || mine.lastReview >= theirs.lastReview) {
      merged.set(word, mine);
    }
  }
  return merged;
}

/**
 * 卡片仓库：内存里维护所有卡片，改动后停顿一段时间再一次性写回 globalState。
 * 写之前重新读一遍存储，和其他窗口的改动合并。
 */
export class CardStore {
  private cards: Map<string, CardRecord>;
  private dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** 串行化写入，避免两次 flush 交错 */
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly memento: Memento,
    /** 停顿多久后写回，毫秒 */
    private readonly flushDelay = 2000,
  ) {
    this.cards = parseCards(memento.get(CARDS_KEY));
  }

  get size(): number {
    return this.cards.size;
  }

  get(word: string): CardRecord | undefined {
    return this.cards.get(cardKey(word));
  }

  entries(): IterableIterator<[string, CardRecord]> {
    return this.cards.entries();
  }

  /** 写入一张卡片，稍后自动写回存储 */
  set(word: string, card: CardRecord): void {
    const key = cardKey(word);
    this.cards.set(key, card);
    this.dirty.add(key);
    this.scheduleFlush();
  }

  /** 设置或清除位标记。词还没有卡片时不做任何事，返回 false */
  setFlag(word: string, flag: number, on: boolean): boolean {
    const card = this.get(word);
    if (!card) {
      return false;
    }
    this.set(word, { ...card, flags: on ? card.flags | flag : card.flags & ~flag });
    return true;
  }

  /** 重新读取存储，丢弃本窗口没改过的旧数据（比如别的窗口刚写入后） */
  reload(): void {
    const stored = parseCards(this.memento.get(CARDS_KEY));
    this.cards = mergeCards(stored, this.cards, this.dirty);
  }

  /** 立即写回存储。一组听写结束、插件停用时调用 */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    // 上一次写入失败不影响这一次：失败的词已经放回待写列表，这次会一起重试
    this.writing = this.writing.catch(() => undefined).then(() => this.doFlush());
    return this.writing;
  }

  dispose(): Promise<void> {
    return this.flush();
  }

  private scheduleFlush() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // 自动写回失败时只记日志，改动还在待写列表里，下次 flush 会重试
      this.flush().catch((e) => console.error('[CodeVocab] 保存复习卡片失败', e));
    }, this.flushDelay);
  }

  private async doFlush() {
    if (this.dirty.size === 0) {
      return;
    }
    const dirty = [...this.dirty];
    this.dirty.clear();
    const stored = parseCards(this.memento.get(CARDS_KEY));
    this.cards = mergeCards(stored, this.cards, dirty);
    try {
      await this.memento.update(CARDS_KEY, serializeCards(this.cards));
    } catch (e) {
      // 写失败时把这些词放回待写列表，下次再试
      dirty.forEach((w) => this.dirty.add(w));
      throw e;
    }
  }
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}
