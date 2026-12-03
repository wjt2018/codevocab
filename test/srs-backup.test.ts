import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BACKUP_FORMAT, buildBackup, newLogRows, parseBackup, planCardImport } from '../src/srs/backup';
import { ReviewLog, ReviewLogRow, isValidLogRow } from '../src/srs/reviewLog';
import { Grade } from '../src/srs/scheduler';
import { CardRecord, FLAG_STARRED } from '../src/srs/store';

const MIN = 60_000;
const T = new Date(2026, 11, 2, 10).getTime();

function card(lastReview: number, overrides: Partial<CardRecord> = {}): CardRecord {
  return { due: lastReview + 3 * 1440 * MIN, stability: 3, difficulty: 5, state: 2, reps: 1, lapses: 0, lastReview, book: 'cet4', flags: 0, ...overrides };
}

const log = (time: number, word: string, grade: ReviewLogRow[3] = Grade.Good): ReviewLogRow => [time, word, 'listen', grade, 2000, 0, word];

test('导出再导入：卡片和日志原样还原', () => {
  const cards = new Map([
    ['abandon', card(T)],
    ['log in', card(T - 1440 * MIN, { lapses: 2, flags: FLAG_STARRED })],
  ]);
  const logs = [log(T, 'abandon'), log(T - 1440 * MIN, 'log in', Grade.Again)];
  const backup = buildBackup(cards, logs, T, '0.4.0');
  assert.equal(backup.format, BACKUP_FORMAT);
  assert.deepEqual(backup.logs.map((r) => r[0]), [T - 1440 * MIN, T], '日志按时间排序');

  const parsed = parseBackup(JSON.stringify(backup));
  assert.deepEqual(parsed.cards, cards);
  assert.deepEqual(parsed.logs, backup.logs);
  assert.equal(parsed.invalidCards, 0);
  assert.equal(parsed.invalidLogs, 0);
});

test('parseBackup：认不出的文件给出能看懂的错误', () => {
  assert.throws(() => parseBackup('not json'), /不是有效的 JSON/);
  assert.throws(() => parseBackup('{"cards":{}}'), /不是 CodeVocab 导出的/);
  assert.throws(() => parseBackup(JSON.stringify({ format: BACKUP_FORMAT, v: 3 })), /新版 CodeVocab/);
});

test('parseBackup：带 BOM 也能读；坏卡片和坏日志行跳过并计数', () => {
  const text =
    '﻿' +
    JSON.stringify({
      format: BACKUP_FORMAT,
      v: 1,
      cards: { v: 1, cards: { ok: [1, 3, 5, 2, 1, 0, 1, 'cet4', 0], bad: [1, 2] } },
      logs: [log(T, 'ok'), [T, 'x'], 'junk', [T, 'y', 'sing', 3, 1, 0, 'y']],
    });
  const parsed = parseBackup(text);
  assert.deepEqual([...parsed.cards.keys()], ['ok']);
  assert.equal(parsed.invalidCards, 1);
  assert.equal(parsed.logs.length, 1);
  assert.equal(parsed.invalidLogs, 3);
});

test('planCardImport：保留上次听写较新的一方，一样新时不改', () => {
  const existing = new Map([
    ['newer-here', card(T)],
    ['newer-there', card(T - MIN)],
    ['same', card(T)],
  ]);
  const imported = new Map([
    ['newer-here', card(T - MIN)],
    ['newer-there', card(T, { reps: 5 })],
    ['same', card(T, { reps: 9 })],
    ['brand-new', card(T)],
  ]);
  const plan = planCardImport(existing, imported);
  assert.deepEqual([...plan.changes.keys()].sort(), ['brand-new', 'newer-there']);
  assert.equal(plan.changes.get('newer-there')?.reps, 5);
  assert.deepEqual([plan.added, plan.updated, plan.kept], [1, 1, 2]);
});

test('planCardImport：重复导入同一份数据没有任何改动', () => {
  const cards = new Map([['abandon', card(T)]]);
  const plan = planCardImport(cards, new Map(cards));
  assert.equal(plan.changes.size, 0);
  assert.equal(plan.kept, 1);
});

test('newLogRows：去掉已有的和重复的行，按时间排序', () => {
  const existing = [log(T, 'a')];
  const imported = [log(T + MIN, 'c'), log(T, 'a'), log(T - MIN, 'b'), log(T - MIN, 'b')];
  assert.deepEqual(newLogRows(existing, imported).map((r) => r[1]), ['b', 'c']);
});

test('isValidLogRow：检查题型和评分', () => {
  assert.equal(isValidLogRow(log(T, 'a')), true);
  assert.equal(isValidLogRow([T, 'a', 'listen', 5, 1, 0, 'a']), false);
  assert.equal(isValidLogRow([T, 'a', 'speak', 3, 1, 0, 'a']), false);
  assert.equal(isValidLogRow([NaN, 'a', 'listen', 3, 1, 0, 'a']), false);
});

test('ReviewLog：批量追加到各年份文件，列出年份，读出全部并排序', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codevocab-backup-'));
  try {
    const store = new ReviewLog(dir);
    const y2025 = new Date(2025, 5, 1).getTime();
    await store.append(log(T, 'later'));
    await store.appendMany([log(y2025, 'old'), log(T - MIN, 'earlier')]);
    await store.appendMany([]);
    await fs.writeFile(path.join(dir, 'notes.txt'), 'x');
    assert.deepEqual(await store.years(), [2025, 2026]);
    assert.deepEqual((await store.readAll()).map((r) => r[1]), ['old', 'earlier', 'later']);
    assert.deepEqual(await new ReviewLog(path.join(dir, 'missing')).years(), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('备份 v2 带统计；v1 的备份没有统计也能导入', () => {
  const stats = { v: 1 as const, days: { '2026-12-01': [5, 4, 1] as [number, number, 0 | 1] }, total: 5, run: 2, records: { run: { n: 4, time: T } }, ach: { 'hello-world': T } };
  const parsed = parseBackup(JSON.stringify(buildBackup(new Map(), [], T, '0.6.0', stats)));
  assert.deepEqual(parsed.stats, stats);
  const v1 = parseBackup(JSON.stringify({ format: BACKUP_FORMAT, v: 1, exportedAt: '', cards: { v: 1, cards: {} }, logs: [] }));
  assert.equal(v1.stats, undefined);
});
