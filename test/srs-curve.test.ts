import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { buildWordCurve } from '../src/srs/curve';
import { ReviewLogRow } from '../src/srs/reviewLog';
import { Grade, Scheduler } from '../src/srs/scheduler';
import { CardRecord } from '../src/srs/store';

const DAY = 86_400_000;
const T0 = new Date(2026, 10, 20, 10).getTime();
const scheduler = new Scheduler({ enableFuzz: false });

function replay(rows: ReviewLogRow[]): CardRecord {
  let card: CardRecord | undefined;
  for (const r of rows) card = scheduler.review(card, r[3], r[0], 'cet4');
  return card as CardRecord;
}

const row = (time: number, grade: Grade): ReviewLogRow => [time, 'Abandon', 'listen', grade, 3000, 0, 'abandon'];

function curve(card: CardRecord, logs: ReviewLogRow[], now: number) {
  return buildWordCurve({
    card,
    logs,
    now,
    review: (c, g, t) => scheduler.review(c, g, t, 'cet4'),
    forgettingCurve: (t, s) => scheduler.forgettingCurve(t, s),
  });
}

test('buildWordCurve：每条日志一个点，曲线每次听写后跳回 100%', () => {
  const logs = [row(T0 + 3 * DAY, Grade.Good), row(T0, Grade.Again), row(T0 + DAY, Grade.Good)];
  const card = replay([logs[1], logs[2], logs[0]]);
  const now = T0 + 5 * DAY;
  const c = curve(card, logs, now)!;
  assert.deepEqual(c.points.map((p) => p.time), [T0, T0 + DAY, T0 + 3 * DAY]);
  assert.equal(c.points[0].rBefore, null);
  assert.ok(c.points[1].rBefore! < 1 && c.points[1].rBefore! > 0);
  assert.equal(c.history.length, 3);
  for (const seg of c.history) {
    assert.equal(seg[0][1], 1);
    assert.ok(seg[seg.length - 1][1] < 1);
  }
  // 段与段首尾相接，最后一段到现在
  assert.equal(c.history[0][c.history[0].length - 1][0], T0 + DAY);
  assert.equal(c.history[2][c.history[2].length - 1][0], now);
  assert.equal(c.future[0][0], now);
  assert.ok(c.end > card.due);
  assert.equal(c.missing, 0);
});

test('buildWordCurve：卡片的时间只精确到分钟，最后一条日志不重复画', () => {
  const logs = [row(T0 + 30_000, Grade.Good)];
  const card = { ...replay(logs), lastReview: T0 };
  const c = curve(card, logs, T0 + 2 * DAY)!;
  assert.equal(c.history.length, 1);
  assert.equal(c.history[0][0][0], T0);
});

test('buildWordCurve：日志不全时最后一段按卡片画，并报告缺了几次', () => {
  const logs = [row(T0, Grade.Good)];
  const card = replay([logs[0], row(T0 + 3 * DAY, Grade.Good)]);
  const c = curve(card, logs, T0 + 5 * DAY)!;
  assert.equal(c.points.length, 1);
  assert.equal(c.missing, 1);
  assert.equal(c.history.length, 2);
  assert.equal(c.history[1][0][0], T0 + 3 * DAY);
  assert.equal(c.due, card.due);
});

test('buildWordCurve：没有日志也能按卡片画；没听写过返回 undefined', () => {
  const card = replay([row(T0, Grade.Hard)]);
  const c = curve(card, [], T0 + DAY)!;
  assert.equal(c.points.length, 0);
  assert.equal(c.history.length, 1);
  assert.equal(c.missing, 1);
  assert.equal(curve(scheduler.newCard('cet4', T0), [], T0), undefined);
});
