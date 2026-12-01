// 听写判定：答案比对、提示、字符级 diff、相关词形识别、自动分级。
// 这个文件不依赖 vscode 模块。规则见 docs/design/0.4-daily-dictation.md「听写」。

import { Grade } from './scheduler';

/** 判定只用到词条的这两个字段 */
export interface Target {
  word: string;
  /** 其他可接受的拼写（如英美差异） */
  variants?: readonly string[];
}

// ---------------------------------------------------------------------------
// 答案比对
// ---------------------------------------------------------------------------

/**
 * 统一答案格式：忽略大小写和首尾空白；连续空白和连字符都视为一个空格（log in = log-in）；
 * 弯引号视为直引号（don’t = don't）；全角字母转成半角。
 */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[\s\-‐‑–]+/g, ' ')
    .trim();
}

/** 所有可接受的写法（已统一格式，去重） */
export function acceptedAnswers(target: Target): string[] {
  return [...new Set([target.word, ...(target.variants ?? [])].map(normalizeAnswer).filter(Boolean))];
}

export function isCorrect(answer: string, target: Target): boolean {
  const a = normalizeAnswer(answer);
  return a !== '' && acceptedAnswers(target).includes(a);
}

// ---------------------------------------------------------------------------
// 相关词形：答案是目标词的变形时，判错但在反馈里提示
// ---------------------------------------------------------------------------

/** s：加 -s/-es（复数或第三人称单数）；ed：过去式；ing：现在分词；base：写成了原形 */
export type RelatedForm = 's' | 'ed' | 'ing' | 'base';

export const RELATED_FORM_LABEL: Record<RelatedForm, string> = {
  s: '是它的复数或第三人称单数形式',
  ed: '是它的过去式或过去分词',
  ing: '是它的 -ing 形式',
  base: '是它的原形',
};

/** 答案是不是目标词的常见屈折变形（或者反过来，目标词是答案的变形）。只认单个词。 */
export function relatedForm(answer: string, target: Target): RelatedForm | undefined {
  const a = normalizeAnswer(answer);
  if (!/^[a-z]+$/.test(a)) {
    return undefined;
  }
  for (const t of acceptedAnswers(target)) {
    if (!/^[a-z]+$/.test(t) || a === t) {
      continue;
    }
    const kind = inflectionOf(a, t);
    if (kind) {
      return kind;
    }
    if (inflectionOf(t, a)) {
      return 'base';
    }
  }
  return undefined;
}

/** form 是不是 base 的变形 */
function inflectionOf(form: string, base: string): Exclude<RelatedForm, 'base'> | undefined {
  const stem = base.replace(/e$/, '');
  const last = base[base.length - 1];
  const doubled = base + last;
  const yStem = /[^aeiou]y$/.test(base) ? base.slice(0, -1) : undefined;
  const s = [base + 's', base + 'es'];
  if (yStem) s.push(yStem + 'ies');
  if (base.endsWith('is')) s.push(base.slice(0, -2) + 'es'); // analysis → analyses
  if (/(?:[^f]f|fe)$/.test(base)) s.push(base.replace(/fe?$/, 'ves')); // knife → knives
  if (s.includes(form)) {
    return 's';
  }
  const ed = [base + 'ed', base + 'd', doubled + 'ed'];
  if (yStem) ed.push(yStem + 'ied');
  if (ed.includes(form)) {
    return 'ed';
  }
  const ing = [base + 'ing', stem + 'ing', doubled + 'ing'];
  if (base.endsWith('ie')) ing.push(base.slice(0, -2) + 'ying'); // die → dying
  if (ing.includes(form)) {
    return 'ing';
  }
  return undefined;
}

/** 题干（释义）里出现答案本身时遮住，比如释义写着「部署（deploy）」。只遮完整的词 */
export function maskAnswer(text: string, words: readonly string[]): string {
  let out = text;
  for (const w of words) {
    const t = w.trim();
    if (!t) {
      continue;
    }
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, 'gi'), '___');
  }
  return out;
}

// ---------------------------------------------------------------------------
// 提示
// ---------------------------------------------------------------------------

/** 提示里被隐藏的字母用这个字符代替 */
export const HIDDEN = '_';

/**
 * 两档提示，空格和符号总是显示：
 * - 第 1 档：只显示首字母，其余字母用 _ 代替，比如 d_____
 * - 第 2 档：再隔一个显示一个字母，大约显示一半，比如 d_p_o_
 */
export function hint(word: string, level: 1 | 2): string {
  let letterIndex = 0;
  return [...word]
    .map((ch) => {
      if (!/\p{L}/u.test(ch)) {
        return ch;
      }
      const i = letterIndex++;
      const show = i === 0 || (level === 2 && i % 2 === 0);
      return show ? ch : HIDDEN;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// 字符级 diff
// ---------------------------------------------------------------------------

/** same：写对的部分；extra：用户多写的（划线）；missing：用户漏写的（高亮） */
export interface DiffPart {
  op: 'same' | 'extra' | 'missing';
  text: string;
}

/**
 * 把用户答案和正确答案逐字符比较（最长公共子序列）。
 * 有多个可接受写法时，和最接近的那个比较。比较前统一格式。
 */
export function diffAnswer(answer: string, target: Target): { expected: string; parts: DiffPart[] } {
  const a = normalizeAnswer(answer);
  let best: { expected: string; parts: DiffPart[]; same: number } | undefined;
  for (const expected of acceptedAnswers(target)) {
    const parts = diffChars(a, expected);
    const same = parts.filter((p) => p.op === 'same').reduce((n, p) => n + p.text.length, 0);
    if (!best || same > best.same) {
      best = { expected, parts, same };
    }
  }
  return best ? { expected: best.expected, parts: best.parts } : { expected: '', parts: [] };
}

export function diffChars(actual: string, expected: string): DiffPart[] {
  const a = [...actual];
  const b = [...expected];
  // lcs[i][j]：a[i..] 和 b[j..] 的最长公共子序列长度
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (op: DiffPart['op'], ch: string) => {
    const last = parts[parts.length - 1];
    if (last?.op === op) {
      last.text += ch;
    } else {
      parts.push({ op, text: ch });
    }
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push('same', a[i]);
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push('extra', a[i++]);
    } else {
      push('missing', b[j++]);
    }
  }
  while (i < a.length) push('extra', a[i++]);
  while (j < b.length) push('missing', b[j++]);
  return parts;
}

// ---------------------------------------------------------------------------
// 自动分级
// ---------------------------------------------------------------------------

export interface Attempt {
  /** 最终是否写对 */
  correct: boolean;
  /** 写对之前提交错了几次。允许改 1 次，第 2 次还错就算忘记 */
  wrongTries: number;
  /** 用到的最高提示档位，0 表示没用 */
  hintLevel: 0 | 1 | 2;
  /** 点了「我不会」 */
  skipped: boolean;
  /** 从发音结束到提交正确答案的用时，毫秒 */
  elapsedMs: number;
  /** spell：键入拼写；choice：听音选义（四选一） */
  kind: 'spell' | 'choice';
}

/** 快速阈值：2 秒 + 每个字母 0.4 秒。一次写对且不超过它评 Easy */
export function fastThresholdMs(word: string): number {
  const letters = (normalizeAnswer(word).match(/\p{L}/gu) ?? []).length;
  return 2000 + 400 * letters;
}

/**
 * 按作答行为换算成 FSRS 评分：
 * - 写错、跳过、改了还错 → Again
 * - 看了提示后写对，或改 1 次后写对 → Hard
 * - 一次写对 → Good；用时不超过快速阈值 → Easy
 * - 选择题最高只评 Good
 */
export function gradeAttempt(word: string, attempt: Attempt): Grade {
  if (attempt.skipped || !attempt.correct || attempt.wrongTries >= 2) {
    return Grade.Again;
  }
  if (attempt.hintLevel > 0 || attempt.wrongTries === 1) {
    return Grade.Hard;
  }
  if (attempt.kind === 'choice') {
    return Grade.Good;
  }
  return attempt.elapsedMs <= fastThresholdMs(word) ? Grade.Easy : Grade.Good;
}
