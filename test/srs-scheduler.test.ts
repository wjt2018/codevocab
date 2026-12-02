import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { createEmptyCard, fsrs, generatorParameters } from 'ts-fsrs';
import { Grade, Scheduler, clampRetention } from '../src/srs/scheduler';
import { packRow, unpackRow } from '../src/srs/store';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1, 4, 0);
const scheduler = new Scheduler({ enableFuzz: false });

const days = (from: number, to: number) => (to - from) / DAY;

test('新词第一次作答：Again / Hard / Good / Easy 分别 1 / 2 / 3 / 8 天后到期，不会有分钟级间隔', () => {
  const result = [Grade.Again, Grade.Hard, Grade.Good, Grade.Easy].map((g) => days(NOW, scheduler.review(undefined, g, NOW, 'cet4').due));
  assert.deepEqual(result, [1, 2, 3, 8]);
});

test('评 Good 后的到期时间和直接调用 ts-fsrs 一致', () => {
  const f = fsrs(generatorParameters({ enable_fuzz: false, enable_short_term: false, maximum_interval: 365 }));
  const expected = f.next(createEmptyCard(new Date(NOW)), new Date(NOW), Grade.Good).card;
  const card = scheduler.review(undefined, Grade.Good, NOW, 'cet4');
  assert.equal(card.due, expected.due.getTime());
  assert.equal(card.stability, expected.stability);
  assert.equal(card.difficulty, expected.difficulty);
});

test('多次复习：间隔随答对增长，忘记后缩短并记一次 lapse', () => {
  let card = scheduler.review(undefined, Grade.Good, NOW, 'cet4');
  const first = days(NOW, card.due);
  let now = card.due;
  card = scheduler.review(card, Grade.Good, now, 'cet4');
  assert.ok(days(now, card.due) > first);
  const second = days(now, card.due);
  now = card.due;
  card = scheduler.review(card, Grade.Again, now, 'cet4');
  assert.ok(days(now, card.due) < second);
  assert.equal(card.lapses, 1);
  assert.equal(card.reps, 3);
  assert.equal(card.state, 2);
  assert.equal(card.lastReview, now);
});

test('经过存储压缩再展开后，下一次排期基本不变', () => {
  const a = scheduler.review(undefined, Grade.Good, NOW, 'cet4');
  const b = unpackRow(packRow(a));
  const nextA = scheduler.review(a, Grade.Good, a.due, 'cet4');
  const nextB = scheduler.review(b, Grade.Good, b.due, 'cet4');
  assert.equal(nextB.due, nextA.due);
  assert.ok(Math.abs(nextB.stability - nextA.stability) < 0.01);
});

test('不修改传入的卡片，保留首次来源词库和标记', () => {
  const card = { ...scheduler.review(undefined, Grade.Good, NOW, 'cet4'), flags: 2 };
  const copy = { ...card };
  const next = scheduler.review(card, Grade.Easy, card.due, 'cet6');
  assert.deepEqual(card, copy);
  assert.equal(next.book, 'cet4');
  assert.equal(next.flags, 2);
});

test('记忆保持率：新词没有 R；到期时约等于目标保持率；随时间下降', () => {
  assert.equal(scheduler.retrievability(scheduler.newCard('cet4', NOW), NOW), undefined);
  const card = scheduler.review(undefined, Grade.Good, NOW, 'cet4');
  const atReview = scheduler.retrievability(card, NOW)!;
  const atDue = scheduler.retrievability(card, card.due)!;
  const later = scheduler.retrievability(card, card.due + 10 * DAY)!;
  assert.ok(atReview > 0.99);
  assert.ok(Math.abs(atDue - 0.9) < 0.03, `到期时 R = ${atDue}`);
  assert.ok(later < atDue);
});

test('目标保持率超出范围时取边界值', () => {
  assert.equal(clampRetention(undefined), 0.9);
  assert.equal(clampRetention(Number.NaN), 0.9);
  assert.equal(clampRetention(0.5), 0.8);
  assert.equal(clampRetention(0.99), 0.95);
  assert.equal(clampRetention(0.85), 0.85);
});

test('开启抖动时，间隔不会短于 1 天', () => {
  const fuzzy = new Scheduler();
  for (let i = 0; i < 20; i++) {
    const t = NOW + i * 3_600_000;
    for (const g of [Grade.Again, Grade.Hard, Grade.Good, Grade.Easy]) {
      assert.ok(days(t, fuzzy.review(undefined, g, t, 'cet4').due) >= 1);
    }
  }
});
