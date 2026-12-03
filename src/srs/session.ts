// 一组听写的流程：出题、判定、重试、提示、跳过、组末重考、结果汇总。
// 这个文件不依赖 vscode 模块。规则见 docs/design/0.4-daily-dictation.md「听写」。

import {
  DiffPart,
  RELATED_FORM_LABEL,
  diffAnswer,
  gradeAttempt,
  hint as makeHint,
  isCorrect,
  normalizeAnswer,
  relatedForm,
} from './grading';
import { Choices, reshuffle } from './choice';
import { Grade } from './scheduler';

/** 一道题需要的词条信息 */
export interface DictationItem {
  /** 卡片 key（小写单词） */
  key: string;
  word: string;
  variants?: string[];
  meaning: string;
  pos?: string;
  phonetic?: string;
  /** 朗读文本（系统语音直接读单词可能读错时） */
  speak?: string;
  /** 这道题记到哪本词库名下（新卡片的首次来源词库） */
  book: string;
  /** 有选项时是听音选义（选择题），没有时是拼写题 */
  choices?: Choices;
  /** 答完后显示的补充说明，比如「程序员易读错词」的常见误读 */
  note?: string;
}

/** 题目的作答方式：spell 键入拼写；choice 四个中文释义选一个；pronounce 几个音标里选出正确读音 */
export type ItemMode = 'spell' | 'choice' | 'pronounce';

export function itemMode(item: DictationItem): ItemMode {
  if (!item.choices) {
    return 'spell';
  }
  return item.choices.kind === 'pronounce' ? 'pronounce' : 'choice';
}

/** 一道题的最终结果，只记第一轮，组末重考不算 */
export interface ItemResult {
  key: string;
  word: string;
  mode: ItemMode;
  grade: Grade;
  /** 最后一次写错的答案（选择题是选错的那个释义）；一次写对时为 undefined */
  wrongAnswer?: string;
  hintLevel: 0 | 1 | 2;
  wrongTries: number;
  skipped: boolean;
  elapsedMs: number;
}

export type SubmitResult =
  /** 空答案，忽略 */
  | { outcome: 'empty' }
  /** 写对了。record 是要写入复习数据的结果，组末重考和练习模式时为 undefined */
  | { outcome: 'correct'; grade: Grade; record?: ItemResult }
  /** 第一次写错，可以再改一次；不公布答案，只在是变形时提示 */
  | { outcome: 'retry'; related?: string }
  /** 写错（或跳过），公布答案。选择题的 chosen 是选错的选项下标，跳过时为 undefined */
  | { outcome: 'wrong'; expected: string; diff: DiffPart[]; related?: string; chosen?: number; record?: ItemResult };

export interface SessionOptions {
  /** 练习模式（比如结果页的「重新编译」）：只练不记，不更新复习数据 */
  practice?: boolean;
  /** 组末重考时打乱选项用的随机数，测试时可以传入固定序列 */
  random?: () => number;
}

export interface SessionSummary {
  results: ItemResult[];
  /** 评 Again 的题数 */
  errors: number;
  /** 评 Hard 的题数 */
  warnings: number;
  passed: number;
  total: number;
  durationMs: number;
}

export class DictationSession {
  private readonly queue: DictationItem[];
  private pos = 0;
  /** 第一轮答错、要在组末重考的词 */
  private readonly retestQueue: DictationItem[] = [];
  private inRetest = false;
  /** 中途退出 */
  private stopped = false;
  private readonly results: ItemResult[] = [];
  private readonly startedAt: number;
  private finishedAt: number | undefined;

  // 当前这道题的状态
  private wrongTries = 0;
  private hintLevel: 0 | 1 | 2 = 0;
  private lastWrong: string | undefined;
  private answered = false;

  constructor(
    items: readonly DictationItem[],
    private readonly options: SessionOptions = {},
    now = Date.now(),
  ) {
    this.queue = items.slice();
    this.startedAt = now;
  }

  get practice(): boolean {
    return !!this.options.practice;
  }

  get current(): DictationItem | undefined {
    if (this.stopped) {
      return undefined;
    }
    return this.inRetest ? this.retestQueue[this.pos] : this.queue[this.pos];
  }

  /** 当前题号（从 1 开始）、总数、是否在组末重考 */
  get progress(): { index: number; total: number; retest: boolean } {
    const list = this.inRetest ? this.retestQueue : this.queue;
    return { index: Math.min(this.pos + 1, list.length), total: list.length, retest: this.inRetest };
  }

  get finished(): boolean {
    return this.current === undefined;
  }

  /** 当前这道题已经出结果（写对或公布了答案），等待进入下一题 */
  get isAnswered(): boolean {
    return this.answered;
  }

  get currentHintLevel(): 0 | 1 | 2 {
    return this.hintLevel;
  }

  /** 提交答案。elapsedMs：从发音结束（看中文写英文时从出题）到这次提交的用时 */
  submit(answer: string, elapsedMs: number): SubmitResult {
    const item = this.current;
    if (!item || this.answered || item.choices) {
      return { outcome: 'empty' };
    }
    if (!normalizeAnswer(answer)) {
      return { outcome: 'empty' };
    }
    if (isCorrect(answer, item)) {
      const grade = gradeAttempt(item.word, {
        correct: true,
        wrongTries: this.wrongTries,
        hintLevel: this.hintLevel,
        skipped: false,
        elapsedMs,
        kind: 'spell',
      });
      this.answered = true;
      return { outcome: 'correct', grade, record: this.record(item, grade, false, elapsedMs) };
    }
    this.wrongTries++;
    this.lastWrong = answer.trim();
    const related = relatedForm(answer, item);
    const relatedText = related ? RELATED_FORM_LABEL[related] : undefined;
    if (this.wrongTries < 2) {
      return { outcome: 'retry', related: relatedText };
    }
    return this.reveal(item, answer, false, elapsedMs, relatedText);
  }

  /**
   * 选择题选了第 index 个选项。选对按 Good 记（选择题最高只评 Good）；
   * 选错直接公布答案、评 Again：四选一排除一个后再猜，蒙对的概率太高，不给第二次机会。
   */
  choose(index: number, elapsedMs: number): SubmitResult {
    const item = this.current;
    const choices = item?.choices;
    if (!item || !choices || this.answered || !Number.isInteger(index) || index < 0 || index >= choices.options.length) {
      return { outcome: 'empty' };
    }
    if (index === choices.answer) {
      const grade = gradeAttempt(item.word, {
        correct: true,
        wrongTries: 0,
        hintLevel: 0,
        skipped: false,
        elapsedMs,
        kind: 'choice',
      });
      this.answered = true;
      return { outcome: 'correct', grade, record: this.record(item, grade, false, elapsedMs) };
    }
    this.wrongTries = 1;
    this.lastWrong = choices.options[index];
    const r = this.reveal(item, '', false, elapsedMs);
    return r.outcome === 'wrong' ? { ...r, chosen: index } : r;
  }

  /** 「我不会」：等同跳过，评 Again，公布答案 */
  skip(elapsedMs: number): SubmitResult {
    const item = this.current;
    if (!item || this.answered) {
      return { outcome: 'empty' };
    }
    return this.reveal(item, this.lastWrong ?? '', true, elapsedMs);
  }

  /** 提高一档提示并返回提示文本；已经是最高档时返回同样的文本 */
  hint(): string {
    const item = this.current;
    if (!item || item.choices) {
      return '';
    }
    if (!this.answered && this.hintLevel < 2) {
      this.hintLevel = (this.hintLevel + 1) as 1 | 2;
    }
    return this.hintLevel ? makeHint(item.word, this.hintLevel as 1 | 2) : '';
  }

  /** 进入下一题。第一轮结束后，如果有答错的词就进入组末重考 */
  next(now = Date.now()): DictationItem | undefined {
    if (this.finished) {
      return undefined;
    }
    this.pos++;
    this.wrongTries = 0;
    this.hintLevel = 0;
    this.lastWrong = undefined;
    this.answered = false;
    if (!this.inRetest && this.pos >= this.queue.length && this.retestQueue.length) {
      this.inRetest = true;
      this.pos = 0;
    }
    if (this.finished && this.finishedAt === undefined) {
      this.finishedAt = now;
    }
    return this.current;
  }

  /** 中途退出：已答的题保留，没答的不计 */
  stop(now = Date.now()) {
    this.stopped = true;
    if (this.finishedAt === undefined) {
      this.finishedAt = now;
    }
  }

  summary(now = Date.now()): SessionSummary {
    const errors = this.results.filter((r) => r.grade === Grade.Again).length;
    const warnings = this.results.filter((r) => r.grade === Grade.Hard).length;
    return {
      results: this.results.slice(),
      errors,
      warnings,
      passed: this.results.length - errors,
      total: this.results.length,
      durationMs: (this.finishedAt ?? now) - this.startedAt,
    };
  }

  /** 第一轮答错（评 Again）的词，结果页「重新编译」用 */
  failedItems(): DictationItem[] {
    const failed = new Set(this.results.filter((r) => r.grade === Grade.Again).map((r) => r.key));
    return this.queue.filter((item) => failed.has(item.key));
  }

  private reveal(item: DictationItem, answer: string, skipped: boolean, elapsedMs: number, related?: string): SubmitResult {
    this.answered = true;
    const record = this.record(item, Grade.Again, skipped, elapsedMs);
    if (!this.inRetest && !this.retestQueue.some((i) => i.key === item.key)) {
      // 选择题重考时打乱选项顺序，免得只记住了位置
      this.retestQueue.push(item.choices ? { ...item, choices: reshuffle(item.choices, this.options.random) } : item);
    }
    if (item.choices) {
      return { outcome: 'wrong', expected: item.choices.options[item.choices.answer], diff: [], record };
    }
    const { expected, parts } = diffAnswer(answer, item);
    return { outcome: 'wrong', expected: item.word || expected, diff: parts, related, record };
  }

  /** 记下第一轮的结果；组末重考时不记，练习模式时记进汇总但不返回（不写复习数据） */
  private record(item: DictationItem, grade: Grade, skipped: boolean, elapsedMs: number): ItemResult | undefined {
    if (this.inRetest) {
      return undefined;
    }
    const result: ItemResult = {
      key: item.key,
      word: item.word,
      mode: itemMode(item),
      grade,
      wrongAnswer: this.lastWrong,
      hintLevel: this.hintLevel,
      wrongTries: this.wrongTries,
      skipped,
      elapsedMs,
    };
    this.results.push(result);
    return this.options.practice ? undefined : result;
  }
}
