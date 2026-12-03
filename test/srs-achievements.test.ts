import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { ACHIEVEMENTS, satisfied, unlock } from '../src/srs/achievements';
import { mergeStats, emptyStats, parseStats } from '../src/srs/stats';
import { Grade } from '../src/srs/scheduler';

const DAY = 86_400_000;
const at = (h: number) => new Date(2026, 11, 2, h, 30).getTime();
const { Again, Hard, Good, Easy } = Grade;

test('清单：10 个，id 不重复', () => {
  assert.equal(ACHIEVEMENTS.length, 10);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, 10);
});

test('一组听写：Hello World、0 warnings、Speedrun、Night owl', () => {
  assert.deepEqual(satisfied({ session: { grades: [Again], endTime: at(15) } }), ['hello-world']);
  assert.deepEqual(satisfied({ session: { grades: [Good, Easy, Good, Good, Easy], endTime: at(15) } }), ['hello-world', 'zero-warnings']);
  assert.deepEqual(satisfied({ session: { grades: [Easy, Easy, Easy, Easy, Easy], endTime: at(3) } }), [
    'hello-world',
    'zero-warnings',
    'speedrun',
    'night-owl',
  ]);
  // 少于 5 个词、有困难，都不算
  assert.deepEqual(satisfied({ session: { grades: [Easy, Easy, Easy, Easy], endTime: at(15) } }), ['hello-world']);
  assert.deepEqual(satisfied({ session: { grades: [Good, Good, Good, Good, Hard], endTime: at(4) } }), ['hello-world']);
  assert.deepEqual(satisfied({ session: { grades: [], endTime: at(1) } }), []);
});

test('连续打卡、累计词数、单词本全部听写过', () => {
  assert.deepEqual(satisfied({ streak: 6 }), []);
  assert.deepEqual(satisfied({ streak: 7 }), ['ship-it']);
  assert.deepEqual(satisfied({ streak: 30 }), ['ship-it', 'never-break-the-build']);
  assert.deepEqual(satisfied({ total: 999 }), []);
  assert.deepEqual(satisfied({ total: 1000 }), ['1k-commits']);
  assert.deepEqual(satisfied({ coveredBook: true }), ['full-coverage']);
});

test('Hotfix：忘记过 3 次、隔 7 天以上、一次写对', () => {
  const t = at(15);
  assert.deepEqual(satisfied({ answer: { grade: Good, time: t, prevLapses: 3, prevLastReview: t - 7 * DAY } }), ['hotfix']);
  assert.deepEqual(satisfied({ answer: { grade: Hard, time: t, prevLapses: 3, prevLastReview: t - 7 * DAY } }), []);
  assert.deepEqual(satisfied({ answer: { grade: Easy, time: t, prevLapses: 2, prevLastReview: t - 9 * DAY } }), []);
  assert.deepEqual(satisfied({ answer: { grade: Easy, time: t, prevLapses: 3, prevLastReview: t - 6 * DAY } }), []);
});

test('Inbox zero：复习至少 20 个，并且没有剩下到期的', () => {
  assert.deepEqual(satisfied({ reviews: { doneToday: 20, dueLeft: 0 } }), ['inbox-zero']);
  assert.deepEqual(satisfied({ reviews: { doneToday: 19, dueLeft: 0 } }), []);
  assert.deepEqual(satisfied({ reviews: { doneToday: 30, dueLeft: 1 } }), []);
});

test('unlock：只记新解锁的，按清单顺序；不认识的 id 忽略', () => {
  const r = unlock({ 'hello-world': 1 }, ['speedrun', 'hello-world', 'zero-warnings', 'bogus'], 5);
  assert.deepEqual(r.unlocked, ['zero-warnings', 'speedrun']);
  assert.deepEqual(r.ach, { 'hello-world': 1, 'zero-warnings': 5, speedrun: 5 });
  const same = { 'hello-world': 1 };
  assert.equal(unlock(same, ['hello-world'], 5).ach, same);
});

test('成就存在统计里：解析和合并（解锁时间取较早的）', () => {
  assert.deepEqual(parseStats({ v: 1, days: {}, ach: { 'hello-world': 5, bad: 'x' } })!.ach, { 'hello-world': 5 });
  assert.deepEqual(parseStats({ v: 1, days: {} })!.ach, {});
  const a = { ...emptyStats(), ach: { 'hello-world': 5, speedrun: 9 } };
  const b = { ...emptyStats(), ach: { 'hello-world': 3, hotfix: 7 } };
  assert.deepEqual(mergeStats(a, b).ach, { 'hello-world': 3, speedrun: 9, hotfix: 7 });
});
