// 播放进度（当前单词下标）在 globalState 里的 key，以及旧 key 的迁移。
// 这个文件不依赖 vscode 模块，方便直接用 node 测试。

import * as path from 'path';

const PREFIX = 'codevocab.progress:';

/** 内置单词本：按词库 id 存，和插件安装目录、版本号无关 */
export function builtinProgressKey(id: string): string {
  return `${PREFIX}builtin:${id}`;
}

/** 自定义单词本：按文件绝对路径存（和 0.3.0 之前的格式相同，无需迁移） */
export function fileProgressKey(file: string): string {
  return `${PREFIX}${file}`;
}

/**
 * 0.3.0 及之前，内置单词本的进度 key 是词库文件的绝对路径，例如
 * `codevocab.progress:c:\Users\me\.vscode\extensions\miaoo.codevocab-0.2.1\wordbooks\cet4.json`。
 * 安装目录带版本号，所以每次升级进度都会丢。
 *
 * 这个函数找出这类旧 key，算出要写入的新 key 和要删除的旧 key：
 * - 新 key 已有值时不覆盖（说明已经迁移过，或者升级后已经在新 key 上学过）。
 * - 同一本词库有多个旧 key 时，优先用当前安装目录的，其次用版本号最高的。
 * - 匹配上的旧 key 都删除，它们指向的目录已经不存在了。
 */
export function planProgressMigration(
  keys: readonly string[],
  get: (key: string) => unknown,
  builtinIds: readonly string[],
  extensionPath: string,
): { set: Record<string, number>; remove: string[] } {
  const ids = new Set(builtinIds);
  const current = normalize(extensionPath);
  /** 词库 id -> 候选旧 key 及优先级 */
  const candidates = new Map<string, { key: string; rank: number[] }[]>();

  for (const key of keys) {
    if (!key.startsWith(PREFIX)) {
      continue;
    }
    const file = key.slice(PREFIX.length);
    const m = /^(.*)[\\/]wordbooks[\\/]([^\\/]+)\.json$/i.exec(file);
    if (!m || !ids.has(m[2])) {
      continue;
    }
    const [, dir, id] = m;
    let rank: number[];
    if (normalize(dir) === current) {
      rank = [Number.MAX_SAFE_INTEGER];
    } else {
      const v = /[\\/][^\\/]+\.codevocab-(\d+)\.(\d+)\.(\d+)$/i.exec(dir);
      if (!v) {
        continue; // 不是插件安装目录（比如用户自己放的同名文件），不动
      }
      rank = [Number(v[1]), Number(v[2]), Number(v[3])];
    }
    const list = candidates.get(id) ?? [];
    list.push({ key, rank });
    candidates.set(id, list);
  }

  const set: Record<string, number> = {};
  const remove: string[] = [];
  for (const [id, list] of candidates) {
    list.sort((a, b) => compareRank(b.rank, a.rank));
    remove.push(...list.map((c) => c.key));
    const newKey = builtinProgressKey(id);
    if (get(newKey) !== undefined) {
      continue;
    }
    const best = list.map((c) => get(c.key)).find((v): v is number => typeof v === 'number' && v >= 0);
    if (best !== undefined) {
      set[newKey] = best;
    }
  }
  return { set, remove };
}

function normalize(p: string): string {
  return path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
}

function compareRank(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) {
      return d;
    }
  }
  return 0;
}
