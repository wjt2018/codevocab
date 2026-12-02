// 单词本仓库：按词库 id 加载并缓存单词本，按单词查词条。
// 今日复习词可能来自其他单词本，卡片里只存了来源词库 id，播放和听写时靠这里取回释义。
// 这个文件不依赖 vscode 模块。

import * as path from 'path';
import { cardKey } from './srs/store';
import { BUILTIN_BOOKS, Word, isCustomBookId, parseWordbookFile } from './wordbook';

interface LoadedBook {
  words: Word[];
  /** 卡片 key → 词条；同一个词出现多次时取第一个 */
  byKey: Map<string, Word>;
}

export class WordbookLibrary {
  private readonly cache = new Map<string, LoadedBook>();
  /** 加载失败的词库，避免每次查词都重新读文件 */
  private readonly failed = new Set<string>();

  constructor(
    private readonly extensionPath: string,
    /** 自定义单词本 id → 文件路径（id 只含文件名，路径要另外记下来） */
    private readonly customPath: (id: string) => string | undefined,
  ) {}

  /** 词库文件路径；不认识的 id 返回 undefined */
  fileFor(id: string): string | undefined {
    if (id in BUILTIN_BOOKS) {
      return path.join(this.extensionPath, 'wordbooks', `${id}.json`);
    }
    return isCustomBookId(id) ? this.customPath(id) : undefined;
  }

  /** 加载单词本，出错时抛出异常（调用方负责提示用户） */
  load(id: string, file = this.fileFor(id)): Word[] {
    if (!file) {
      throw new Error(`找不到单词本 ${id}`);
    }
    const words = parseWordbookFile(file);
    const byKey = new Map<string, Word>();
    for (const w of words) {
      const key = cardKey(w.word);
      if (!byKey.has(key)) {
        byKey.set(key, w);
      }
    }
    this.cache.set(id, { words, byKey });
    this.failed.delete(id);
    return words;
  }

  /** 取单词本，已加载过就用缓存；加载失败返回 undefined，不抛异常 */
  get(id: string): Word[] | undefined {
    return this.loaded(id)?.words;
  }

  /** 按顺序在几本词库里查一个词，返回第一个找到的词条 */
  lookup(key: string, books: readonly string[]): Word | undefined {
    return this.lookupEntry(key, books)?.word;
  }

  /** 和 lookup 一样，同时返回词条是在哪本词库里找到的 */
  lookupEntry(key: string, books: readonly string[]): { word: Word; book: string } | undefined {
    for (const id of books) {
      const w = this.loaded(id)?.byKey.get(key);
      if (w) {
        return { word: w, book: id };
      }
    }
    return undefined;
  }

  /** 文件改过之后丢掉缓存，下次重新读 */
  invalidate(id?: string): void {
    if (id === undefined) {
      this.cache.clear();
      this.failed.clear();
    } else {
      this.cache.delete(id);
      this.failed.delete(id);
    }
  }

  private loaded(id: string): LoadedBook | undefined {
    const hit = this.cache.get(id);
    if (hit || this.failed.has(id)) {
      return hit;
    }
    try {
      this.load(id);
      return this.cache.get(id);
    } catch {
      this.failed.add(id);
      return undefined;
    }
  }
}
