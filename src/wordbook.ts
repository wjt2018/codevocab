// 单词本：词条类型、内置词库列表、文件解析。
// 这个文件不依赖 vscode 模块，方便直接用 node 测试。

import * as fs from 'fs';
import * as path from 'path';

export interface Word {
  word: string;
  /** 英式音标（内置词库来自 ECDICT）；自定义单词本里不区分英美时也写在这里 */
  phonetic?: string;
  /** 美式音标（内置词库来自 CMUdict） */
  phonetic_us?: string;
  pos?: string;
  /** 简短释义：显示在状态栏，也用于朗读 */
  meaning: string;
  /** 完整释义（可多行）：显示在悬停提示和发音面板里 */
  detail?: string;
  /** 英文释义（可多行）：只显示在悬停提示和发音面板里，不显示在状态栏 */
  definition_en?: string;
  /** 朗读文本：系统语音直接读单词可能读错时（如 Nginx），改为朗读这段文本 */
  speak?: string;
  /** 其他可接受的拼写（如英美差异 colour / color），听写时都判为正确 */
  variants?: string[];
  /** 常见的错误读音（美式音标），「选正确读音」题的干扰项。目前只有「程序员易读错词」有 */
  misreads?: string[];
}

/** 内置单词本，数据由 scripts/build_wordbooks.py 从 ECDICT 生成 */
export const BUILTIN_BOOKS: Record<string, string> = {
  programmer: '程序员词汇',
  business: '商务英语',
  mispronounced: '程序员易读错词',
  cet4: '大学英语四级',
  cet6: '大学英语六级',
  kaoyan: '考研',
  ielts: '雅思 IELTS',
  toefl: '托福 TOEFL',
  gre: 'GRE',
  gaokao: '高考',
  zhongkao: '中考',
};

/** 只出听音选义、不出拼写题的单词本：重点是认得和读对，不是拼写 */
export const CHOICE_ONLY_BOOKS: ReadonlySet<string> = new Set(['mispronounced']);

/** 这本单词本里的词是不是只出听音选义 */
export function isChoiceOnlyBook(id: string): boolean {
  return CHOICE_ONLY_BOOKS.has(id);
}

/**
 * 词条里的常见误读说明：完整释义（detail）中以 ⚠ 开头的行，去掉「⚠ 常见误读：」前缀。
 * 「程序员易读错词」的听音选义答完后显示。没有时返回 undefined。
 */
export function misreadNote(w: Word): string | undefined {
  const lines = (w.detail ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('⚠'))
    .map((line) => line.replace(/^⚠\s*(常见误读[：:]\s*)?/, '').trim())
    .filter(Boolean);
  return lines.length ? lines.join('\n') : undefined;
}

/** 首次安装时默认使用的单词本 */
export const DEFAULT_BOOK = 'programmer';

/** 自定义单词本 id 的前缀 */
export const CUSTOM_PREFIX = 'custom:';

/** 自定义单词本的 id：`custom:<文件名>`，用于区分不同的自定义文件 */
export function customBookId(file: string): string {
  return CUSTOM_PREFIX + path.basename(file);
}

export function isCustomBookId(id: string): boolean {
  return id.startsWith(CUSTOM_PREFIX);
}

/** 单词本的显示名：内置的用中文名，自定义的用文件名 */
export function bookDisplayName(id: string): string {
  return BUILTIN_BOOKS[id] ?? (isCustomBookId(id) ? id.slice(CUSTOM_PREFIX.length) : id);
}

/** 内置单词本 id 不认识时回退到默认单词本 */
export function normalizeBuiltinBook(id: string): string {
  return id in BUILTIN_BOOKS ? id : DEFAULT_BOOK;
}

/** 音标显示文本：两种都有时写成「英 /…/ 美 /…/」，只有一种时直接显示（只有美式时标上“美”） */
export function formatPhonetic(w: Word): string {
  const { phonetic: gb, phonetic_us: us } = w;
  if (gb && us && gb !== us) {
    return `英 ${gb} 美 ${us}`;
  }
  if (gb) {
    return gb;
  }
  return us ? `美 ${us}` : '';
}

export function parseWordbookFile(file: string): Word[] {
  return parseWordbook(fs.readFileSync(file, 'utf8'), file.toLowerCase().endsWith('.json') ? 'json' : 'text');
}

/**
 * 支持两种格式：
 * - JSON：[{ "word": "abandon", "phonetic": "/əˈbændən/", "phonetic_us": "/əˈbændən/", "pos": "v.", "meaning": "放弃" }]
 *   phonetic 是英式音标（不区分英美时也写在这里），phonetic_us 是美式音标，都可以省略；
 *   还可以有 detail（完整中文释义）、definition_en（英文释义）、speak（朗读文本），多行用 \n 分隔；
 *   variants 是其他可接受的拼写（字符串数组）；misreads 是常见的错误读音（美式音标，字符串数组）
 * - CSV / TSV / TXT：每行「单词,词性,释义」或「单词,释义」，# 开头的行是注释
 */
export function parseWordbook(text: string, format: 'json' | 'text'): Word[] {
  text = text.replace(/^﻿/, '');
  let raw: Partial<Word>[];
  if (format === 'json') {
    const data = JSON.parse(text);
    if (!Array.isArray(data)) {
      throw new Error('JSON 单词本必须是一个数组');
    }
    raw = data;
  } else {
    raw = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => {
        const sep = line.includes('\t') ? '\t' : ',';
        const [word, second = '', ...rest] = line.split(sep);
        return rest.length ? { word, pos: second, meaning: rest.join(sep) } : { word, meaning: second };
      });
  }
  return raw
    .filter((w) => w && typeof w.word === 'string' && w.word.trim())
    .map((w) => {
      const word = String(w.word).trim();
      const variants = Array.isArray(w.variants)
        ? w.variants.map((v) => String(v).trim()).filter((v) => v && v !== word)
        : [];
      const misreads = Array.isArray(w.misreads) ? w.misreads.map((v) => String(v).trim()).filter(Boolean) : [];
      return {
        word,
        phonetic: w.phonetic ? String(w.phonetic).trim() : undefined,
        phonetic_us: w.phonetic_us ? String(w.phonetic_us).trim() : undefined,
        pos: w.pos ? String(w.pos).trim() : undefined,
        meaning: String(w.meaning ?? '').trim(),
        detail: w.detail ? String(w.detail).trim() : undefined,
        definition_en: w.definition_en ? String(w.definition_en).trim() : undefined,
        speak: w.speak ? String(w.speak).trim() : undefined,
        variants: variants.length ? variants : undefined,
        misreads: misreads.length ? misreads : undefined,
      };
    });
}
