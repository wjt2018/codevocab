import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { shareMarkdown, shareSummary } from '../src/srs/share';
import { DayRow } from '../src/srs/stats';

const days: Record<string, DayRow> = {
  '2026-11-29': [50, 50, 1], // 上周日，不算进本周
  '2026-11-30': [20, 18, 1],
  '2026-12-01': [10, 6, 0],
  '2026-12-02': [5, 4, 1],
};

test('shareSummary：本周从周一到今天，日历补满一周', () => {
  const s = shareSummary(days, '2026-12-02', 'week', 3, ['Ship it']);
  assert.equal(s.from, '2026-11-30');
  assert.deepEqual([s.answers, s.passed, s.checkedDays, s.activeDays], [35, 28, 2, 3]);
  assert.equal(s.calendar.length, 7);
  assert.deepEqual(s.calendar[2], { date: '2026-12-02', answers: 5, checked: true, outside: false });
  assert.equal(s.calendar[3].outside, true);
});

test('shareSummary：本月从 1 号开始，日历按整周排，月初前和今天以后的格子标为 outside', () => {
  const s = shareSummary(days, '2026-12-02', 'month', 3, []);
  assert.equal(s.from, '2026-12-01');
  assert.deepEqual([s.answers, s.checkedDays], [15, 1]);
  // 12 月 1 日是周二，12 月 31 日是周四：从 11-30 到 2027-01-03，共 5 周
  assert.equal(s.calendar.length, 35);
  assert.equal(s.calendar[0].date, '2026-11-30');
  assert.equal(s.calendar[0].outside, true);
  assert.equal(s.calendar[0].answers, 0);
  assert.equal(s.calendar[34].date, '2027-01-03');
});

test('shareMarkdown：文字和 emoji 日历', () => {
  const md = shareMarkdown(shareSummary(days, '2026-12-02', 'week', 3, ['Ship it']));
  assert.match(md, /CodeVocab 本周背单词成绩/);
  assert.match(md, /听写 35 个词，正确率 80%/);
  assert.match(md, /打卡 2 天，连续打卡 3 天/);
  assert.match(md, /解锁成就：Ship it/);
  assert.match(md, /\| 🟩 \| 🟨 \| 🟩 \|   \|   \|   \|   \|/);
  const empty = shareMarkdown(shareSummary({}, '2026-12-02', 'month', 0, []));
  assert.match(empty, /12 月背单词成绩/);
  assert.match(empty, /还没有听写/);
  assert.doesNotMatch(empty, /解锁成就/);
});
