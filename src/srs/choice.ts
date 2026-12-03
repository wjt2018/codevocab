// 听音选义：生成四个中文释义选项（一个正确答案加三个干扰项）。
// 这个文件不依赖 vscode 模块。规则见 docs/design/0.4-daily-dictation.md「听写 · 题型」。

import { Grade } from './scheduler';
import { CardRecord, FLAG_CHOICE_AGAIN } from './store';

/** 生成选项只用到词条的这几个字段 */
export interface ChoiceSource {
  word: string;
  meaning: string;
  pos?: string;
}

/** 一道选择题的选项 */
export interface Choices {
  options: string[];
  /** 正确答案在 options 里的下标 */
  answer: number;
  /** 选什么：meaning 听音选义（选中文释义，默认）；pronounce 选正确读音（选音标） */
  kind?: 'meaning' | 'pronounce';
}

/** 一道选择题有几个选项 */
export const CHOICE_COUNT = 4;

/**
 * 这个词该不该出听音选义（不算「程序员易读错词」这种始终出听音选义的单词本）：
 * 还没听写过的新词，或者上次听音选义选错了。先认得，再考拼写。
 */
export function prefersChoice(card: CardRecord | undefined): boolean {
  return !card || card.reps === 0 || (card.flags & FLAG_CHOICE_AGAIN) !== 0;
}

/** 答完一道题后卡片的位标记：听音选义选错就打上 FLAG_CHOICE_AGAIN，选对就去掉；拼写题、选正确读音不改 */
export function flagsAfterAnswer(flags: number, mode: 'spell' | 'choice' | 'pronounce', grade: Grade): number {
  if (mode !== 'choice') {
    return flags;
  }
  return grade === Grade.Again ? flags | FLAG_CHOICE_AGAIN : flags & ~FLAG_CHOICE_AGAIN;
}

/**
 * 词性大类，比较“词性相同”时用：vt. / vi. / v. 都算动词。
 * 有多个词性（比如 n./v.）时取第一个。认不出的返回空串。
 */
export function posGroup(pos: string | undefined): string {
  const first = (pos ?? '').trim().toLowerCase().split(/[\s/,，、&]+/)[0].replace(/\.$/, '');
  if (!first) {
    return '';
  }
  if (first === 'v' || first === 'vt' || first === 'vi' || first === 'aux') {
    return 'v';
  }
  if (first === 'a' || first === 'adj') {
    return 'adj';
  }
  return first;
}

/** 释义拆成义项：按分号、逗号、顿号、斜杠拆开，去掉括号里的补充说明和首尾空白 */
export function meaningSenses(meaning: string): string[] {
  return meaning
    .replace(/[（(][^（()）]*[)）]/g, '')
    .split(/[；;，,、/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 两个释义是不是意思重复：有一个义项相同，或者一个义项包含另一个（比如「栈」和「调用栈」）。
 * 用作干扰项时会让题目有两个“对”的答案，所以要排除。
 */
export function meaningsOverlap(a: string, b: string): boolean {
  const sa = meaningSenses(a);
  const sb = meaningSenses(b);
  if (!sa.length || !sb.length) {
    return a.trim() === b.trim();
  }
  // 单字义项也查包含关系（「栈」和「调用栈」）：宁可多排除一个干扰项，也不能出现两个都对的选项
  return sa.some((x) => sb.some((y) => x.includes(y) || y.includes(x)));
}

/**
 * 从同一本词库里挑三个干扰项，和正确答案一起打乱顺序。
 * - 干扰项和正确答案的释义不重复，干扰项之间也不重复。
 * - 优先挑词性相同的；同词性的不够时，用其他词性的补足。
 * - 词库太小、凑不齐时返回 undefined，调用方改出拼写题。
 * random 返回 [0, 1) 的数，测试时可以传入固定序列。
 */
export function buildChoices(
  target: ChoiceSource,
  pool: readonly ChoiceSource[],
  random: () => number = Math.random,
): Choices | undefined {
  const correct = target.meaning.trim();
  if (!correct) {
    return undefined;
  }
  const targetKey = target.word.trim().toLowerCase();
  const group = posGroup(target.pos);
  const candidates = pool.filter((w) => w.word.trim().toLowerCase() !== targetKey && w.meaning.trim());
  const samePos = shuffle(
    candidates.filter((w) => posGroup(w.pos) === group),
    random,
  );
  const otherPos = shuffle(
    candidates.filter((w) => posGroup(w.pos) !== group),
    random,
  );

  const picked: string[] = [];
  for (const w of [...samePos, ...otherPos]) {
    const m = w.meaning.trim();
    if (meaningsOverlap(m, correct) || picked.some((p) => meaningsOverlap(p, m))) {
      continue;
    }
    picked.push(m);
    if (picked.length === CHOICE_COUNT - 1) {
      break;
    }
  }
  if (picked.length < CHOICE_COUNT - 1) {
    return undefined;
  }
  const options = shuffle([correct, ...picked], random);
  return { options, answer: options.indexOf(correct) };
}

/**
 * 选正确读音（「程序员易读错词」）：正确的美式音标（没有时用英式）加上词表里的错误读音，打乱顺序。
 * 错误读音最多取三个；一个都没有时返回 undefined，调用方改出听音选义。
 * 错误读音是照着美式音标的写法改出来的，所以正确答案也用美式，免得一眼看出哪个是对的。
 */
export function buildPronunciationChoices(
  target: { phonetic?: string; phonetic_us?: string; misreads?: readonly string[] },
  random: () => number = Math.random,
): Choices | undefined {
  const correct = (target.phonetic_us || target.phonetic || '').trim();
  const wrong = [...new Set((target.misreads ?? []).map((m) => m.trim()))].filter((m) => m && m !== correct).slice(0, CHOICE_COUNT - 1);
  if (!correct || !wrong.length) {
    return undefined;
  }
  const options = shuffle([correct, ...wrong], random);
  return { options, answer: options.indexOf(correct), kind: 'pronounce' };
}

/** 打乱选项顺序，正确答案跟着走。组末重考时用，免得记住位置 */
export function reshuffle(choices: Choices, random: () => number = Math.random): Choices {
  const correct = choices.options[choices.answer];
  const options = shuffle(choices.options, random);
  return { ...choices, options, answer: options.indexOf(correct) };
}

/** Fisher–Yates 洗牌，返回新数组 */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
