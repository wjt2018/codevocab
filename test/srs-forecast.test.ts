import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { dueForecast } from '../src/srs/forecast';
import { CardRecord, FLAG_EXCLUDED } from '../src/srs/store';

const NOW = new Date(2026, 11, 2, 15).getTime();
/** 本地时间 2026-12-xx hh:00 */
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

function card(overrides: Partial<CardRecord> = {}): CardRecord {
  return { due: at(5, 10), stability: 3, difficulty: 5, state: 2, reps: 2, lapses: 0, lastReview: at(1, 10), book: 'cet4', flags: 0, ...overrides };
}

test('dueForecast：按切日时刻分天，日期从今天起连续', () => {
  const days = dueForecast([], NOW, 4, 14);
  assert.equal(days.length, 14);
  assert.equal(days[0].date, '2026-12-02');
  assert.equal(days[13].date, '2026-12-15');
  // 凌晨 2 点还算前一天
  assert.equal(dueForecast([], at(3, 2), 4, 1)[0].date, '2026-12-02');
});

test('dueForecast：过期的词算在今天，第一次复习和老词分开数', () => {
  const days = dueForecast(
    [
      ['overdue', card({ due: at(1, 9) })],
      ['today', card({ due: at(3, 3), reps: 1 })],
      ['tomorrow', card({ due: at(3, 4) })],
      ['first', card({ due: at(5, 10), reps: 1 })],
      ['old', card({ due: at(5, 23) })],
    ],
    NOW,
    4,
  );
  assert.deepEqual(days[0], { date: '2026-12-02', first: 1, stable: 1 });
  assert.deepEqual(days[1], { date: '2026-12-03', first: 0, stable: 1 });
  assert.deepEqual(days[3], { date: '2026-12-05', first: 1, stable: 1 });
});

test('dueForecast：跳过已排除、没听写过和超出范围的词', () => {
  const days = dueForecast(
    [
      ['excluded', card({ flags: FLAG_EXCLUDED })],
      ['new', card({ reps: 0, due: NOW })],
      ['far', card({ due: at(30, 10) })],
    ],
    NOW,
    4,
  );
  assert.equal(
    days.reduce((n, d) => n + d.first + d.stable, 0),
    0,
  );
});
