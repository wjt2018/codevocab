// 学习记录的导出和导入：备份文件的格式、校验，以及导入时怎么和现有数据合并。
// 这个文件不依赖 vscode 模块。规则见 docs/design/0.4-daily-dictation.md「导出与导入」。

import { ReviewLogRow, isValidLogRow } from './reviewLog';
import { CardRecord, CardsV1, parseCards, serializeCards } from './store';
import { StatsV1, parseStats } from './stats';

/** 备份文件里的格式标记，用来认出这是 CodeVocab 的备份 */
export const BACKUP_FORMAT = 'codevocab-backup';
/** v2（0.6.0）：加上统计（打卡、每天听写词数、个人纪录）。仍然能导入 v1 */
export const BACKUP_VERSION = 2;

export interface BackupV2 {
  format: typeof BACKUP_FORMAT;
  v: 2;
  /** 导出时间，ISO 字符串，只给人看 */
  exportedAt: string;
  /** 导出时的插件版本，只给人看 */
  extensionVersion: string;
  cards: CardsV1;
  /** 作答日志，按时间排序 */
  logs: ReviewLogRow[];
  /** 统计；v1 没有 */
  stats?: StatsV1;
}

export interface ParsedBackup {
  cards: Map<string, CardRecord>;
  logs: ReviewLogRow[];
  /** v1 的备份或者统计格式不对时为 undefined */
  stats: StatsV1 | undefined;
  exportedAt: string;
  /** 格式不对被丢掉的卡片和日志行数 */
  invalidCards: number;
  invalidLogs: number;
}

export function buildBackup(
  cards: ReadonlyMap<string, CardRecord>,
  logs: readonly ReviewLogRow[],
  now: number,
  extensionVersion: string,
  stats?: StatsV1,
): BackupV2 {
  return {
    format: BACKUP_FORMAT,
    v: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    extensionVersion,
    cards: serializeCards(cards),
    logs: [...logs].sort((a, b) => a[0] - b[0]),
    ...(stats ? { stats } : {}),
  };
}

/** 解析备份文件内容。不是 CodeVocab 的备份、或者版本更新时抛出异常，异常信息可以直接给用户看 */
export function parseBackup(text: string): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw new Error('文件不是有效的 JSON。');
  }
  const b = data as Partial<BackupV2> | null;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) {
    throw new Error('这不是 CodeVocab 导出的学习记录文件。');
  }
  if (typeof b.v !== 'number' || b.v > BACKUP_VERSION) {
    throw new Error('这个文件是新版 CodeVocab 导出的，请先把插件升级到最新版本再导入。');
  }
  const rawCards = b.cards && typeof b.cards === 'object' ? (b.cards as CardsV1).cards : undefined;
  const cardCount = rawCards && typeof rawCards === 'object' ? Object.keys(rawCards).length : 0;
  const cards = parseCards(b.cards);
  const rawLogs: unknown[] = Array.isArray(b.logs) ? b.logs : [];
  const logs = rawLogs.filter(isValidLogRow);
  return {
    cards,
    logs,
    stats: parseStats(b.stats),
    exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : '',
    invalidCards: cardCount - cards.size,
    invalidLogs: rawLogs.length - logs.length,
  };
}

export interface CardImportPlan {
  /** 要写入的卡片（新增的和要更新的） */
  changes: Map<string, CardRecord>;
  added: number;
  updated: number;
  /** 现有的更新或一样新，保留现有的 */
  kept: number;
}

/**
 * 卡片按单词合并，和多窗口合并的规则一致：同一个词保留 lastReview 较新的。
 * 一样新时保留现有的（重复导入同一个文件不会有任何改动）。
 */
export function planCardImport(
  existing: ReadonlyMap<string, CardRecord>,
  imported: ReadonlyMap<string, CardRecord>,
): CardImportPlan {
  const changes = new Map<string, CardRecord>();
  let added = 0;
  let updated = 0;
  let kept = 0;
  for (const [word, card] of imported) {
    const mine = existing.get(word);
    if (!mine) {
      changes.set(word, card);
      added++;
    } else if (card.lastReview > mine.lastReview) {
      // 收藏、排除等标记以较新的一方为准，和多窗口合并一致
      changes.set(word, card);
      updated++;
    } else {
      kept++;
    }
  }
  return { changes, added, updated, kept };
}

/** 导入的日志里，现有日志里还没有的行（完全相同的行算重复），按时间排序 */
export function newLogRows(existing: readonly ReviewLogRow[], imported: readonly ReviewLogRow[]): ReviewLogRow[] {
  const seen = new Set(existing.map((row) => JSON.stringify(row)));
  const result: ReviewLogRow[] = [];
  for (const row of imported) {
    const key = JSON.stringify(row);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(row);
    }
  }
  return result.sort((a, b) => a[0] - b[0]);
}
