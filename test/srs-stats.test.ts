import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  AnswerEvent,
  DayRow,
  STATS_KEY,
  StatsStore,
  addDays,
  applyAnswer,
  applySession,
  checkIn,
  currentStreak,
  emptyStats,
  heatmapDays,
  mergeStats,
  parseStats,
  prune,
  statsFromLogs,
  weekStart,
  weekSummary,
} from '../src/srs/stats';
import { Grade } from '../src/srs/scheduler';
import { ReviewLogRow } from '../src/srs/reviewLog';

const T = new Date(2026, 11, 2, 15).getTime();
const ev = (o: Partial<AnswerEvent> = {}): AnswerEvent => ({ time: T, day: '2026-12-02', word: 'deploy', mode: 'spell', grade: Grade.Good, elapsedMs: 3000, ...o });

test('日期工具：跨月、跨年，周一开始', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(weekStart('2026-12-02'), '2026-11-30'); // 周三 -> 周一
  assert.equal(weekStart('2026-12-06'), '2026-11-30'); // 周日
  assert.equal(weekStart('2026-11-30'), '2026-11-30');
});

test('applyAnswer：按天累加，忘记不算通过，连对中断', () => {
  let s = emptyStats();
  s = applyAnswer(s, ev()).stats;
  s = applyAnswer(s, ev({ grade: Grade.Hard })).stats;
  assert.equal(s.run, 2);
  s = applyAnswer(s, ev({ grade: Grade.Again })).stats;
  assert.deepEqual(s.days['2026-12-02'], [3, 2, 0]);
  assert.equal(s.total, 3);
  assert.equal(s.run, 0);
  assert.equal(s.records.run!.n, 2);
});

test('applyAnswer：纪录第一次产生不算打破，之后更好才算', () => {
  let r = applyAnswer(emptyStats(), ev({ elapsedMs: 3000 }));
  assert.deepEqual(r.broken, []);
  assert.equal(r.stats.records.fastest!.ms, 3000);
  r = applyAnswer(r.stats, ev({ elapsedMs: 2000, word: 'receive' }));
  assert.deepEqual(r.broken.sort(), ['fastest', 'run']);
  assert.equal(r.stats.records.fastest!.word, 'receive');
});

test('applyAnswer：最快写对只看拼写题、一次写对、至少 4 个字母', () => {
  let s = applyAnswer(emptyStats(), ev({ elapsedMs: 5000 })).stats;
  for (const e of [ev({ mode: 'choice', elapsedMs: 100 }), ev({ grade: Grade.Hard, elapsedMs: 100 }), ev({ word: 'API', elapsedMs: 100 })]) {
    s = applyAnswer(s, e).stats;
  }
  assert.equal(s.records.fastest!.ms, 5000);
});

test('applySession：一组至少 5 个词；一样的正确率，词多的算更好', () => {
  let r = applySession(emptyStats(), T, 4, 4);
  assert.equal(r.stats.records.accuracy, undefined);
  r = applySession(emptyStats(), T, 8, 10);
  assert.deepEqual(r.broken, []);
  r = applySession(r.stats, T, 4, 5);
  assert.equal(r.stats.records.accuracy!.total, 10);
  r = applySession(r.stats, T, 16, 20);
  assert.deepEqual(r.broken, ['accuracy']);
  r = applySession(r.stats, T, 10, 10);
  assert.deepEqual(r.stats.records.accuracy, { passed: 10, total: 10, time: T });
});

function days(spec: Record<string, 0 | 1>): Record<string, DayRow> {
  return Object.fromEntries(Object.entries(spec).map(([d, c]) => [d, [5, 5, c] as DayRow]));
}

test('currentStreak：今天还没打卡不算断；每周可以漏 2 天', () => {
  // 2026-11-30 是周一
  assert.equal(currentStreak(days({ '2026-11-30': 1, '2026-12-01': 1 }), '2026-12-02'), 2);
  assert.equal(currentStreak(days({ '2026-11-30': 1, '2026-12-01': 1, '2026-12-02': 1 }), '2026-12-02'), 3);
  // 同一周漏 2 天（周二、周三），不断
  assert.equal(currentStreak(days({ '2026-11-30': 1, '2026-12-03': 1 }), '2026-12-03'), 2);
  // 同一周漏第 3 天就断了：周一到周三漏了，周四打卡，上周日也打过卡
  assert.equal(currentStreak(days({ '2026-11-29': 1, '2026-12-03': 1 }), '2026-12-03'), 1);
  // 周末两天不学（上周六、周日），周一到周三打卡：不断
  assert.equal(
    currentStreak(days({ '2026-11-27': 1, '2026-11-30': 1, '2026-12-01': 1, '2026-12-02': 1 }), '2026-12-02'),
    4,
  );
  // 上周漏 2 天、这周漏 2 天：不同的周各自计算
  assert.equal(
    currentStreak(days({ '2026-11-25': 1, '2026-11-26': 1, '2026-11-27': 1, '2026-12-02': 1 }), '2026-12-02'),
    4,
  );
  assert.equal(currentStreak({}, '2026-12-02'), 0);
  // 有听写但没打卡的日子算漏
  assert.equal(currentStreak(days({ '2026-11-30': 0, '2026-12-01': 0, '2026-12-02': 1 }), '2026-12-02'), 1);
});

test('checkIn 和 prune', () => {
  let s = checkIn(emptyStats(), '2026-12-02');
  assert.deepEqual(s.days['2026-12-02'], [0, 0, 1]);
  assert.equal(checkIn(s, '2026-12-02'), s);
  s.days['2024-01-01'] = [1, 1, 1];
  s = prune(s, '2026-12-02');
  assert.equal(s.days['2024-01-01'], undefined);
  assert.ok(s.days['2026-12-02']);
});

test('weekSummary 和 heatmapDays', () => {
  const d: Record<string, DayRow> = { '2026-11-24': [10, 6, 1], '2026-11-30': [20, 18, 1], '2026-12-02': [5, 4, 0] };
  assert.deepEqual(weekSummary(d, '2026-12-02'), { thisWeek: { answers: 25, passed: 22 }, lastWeek: { answers: 10, passed: 6 } });
  const h = heatmapDays(d, '2026-12-02', 2);
  assert.equal(h[0].date, '2026-11-23');
  assert.equal(h.length, 7 + 3);
  assert.deepEqual(h[h.length - 1], { date: '2026-12-02', answers: 5, checked: false });
});

test('statsFromLogs：有听写的日子算打卡，按切日时刻分天', () => {
  const logs: ReviewLogRow[] = [
    [new Date(2026, 11, 2, 2).getTime(), 'deploy', 'listen', Grade.Good, 2000, 0, 'deploy'],
    [new Date(2026, 11, 2, 9).getTime(), 'cache', 'choice', Grade.Again, 2000, 0, 'x'],
  ];
  const s = statsFromLogs(logs, 4);
  assert.deepEqual(s.days, { '2026-12-01': [1, 1, 1], '2026-12-02': [1, 0, 1] });
  assert.equal(s.total, 2);
  assert.equal(s.records.fastest!.word, 'deploy');
});

test('mergeStats：每项取较大的，纪录取较好的', () => {
  const a = { ...emptyStats(), days: { '2026-12-01': [5, 4, 0] as DayRow }, total: 5, records: { run: { n: 3, time: 1 }, fastest: { word: 'a', ms: 900, time: 1 } } };
  const b = { ...emptyStats(), days: { '2026-12-01': [3, 3, 1] as DayRow, '2026-12-02': [1, 1, 1] as DayRow }, total: 9, records: { run: { n: 7, time: 2 }, fastest: { word: 'b', ms: 1200, time: 2 }, accuracy: { passed: 9, total: 10, time: 2 } } };
  const m = mergeStats(a, b);
  assert.deepEqual(m.days, { '2026-12-01': [5, 4, 1], '2026-12-02': [1, 1, 1] });
  assert.equal(m.total, 9);
  assert.equal(m.records.run!.n, 7);
  assert.equal(m.records.fastest!.word, 'a');
  assert.equal(m.records.accuracy!.passed, 9);
});

test('parseStats：坏数据丢掉，认不出的格式返回 undefined', () => {
  assert.equal(parseStats(undefined), undefined);
  assert.equal(parseStats({ v: 2 }), undefined);
  const s = parseStats({ v: 1, days: { '2026-12-01': [3, 5, 1], bad: [1, 1, 1], '2026-12-02': [1, 'x', 0] }, total: -1, run: 2, records: { run: { n: 'x' } } })!;
  assert.deepEqual(s.days, { '2026-12-01': [3, 3, 1] });
  assert.equal(s.total, 0);
  assert.equal(s.run, 2);
  assert.deepEqual(s.records, {});
});

test('StatsStore：每次在存储的最新数据上改，别的窗口写入的不会被覆盖', async () => {
  const map = new Map<string, unknown>();
  const memento = { get: <T>(k: string) => map.get(k) as T, update: async (k: string, v: unknown) => void map.set(k, v) };
  const store = new StatsStore(memento);
  assert.ok(store.isEmpty);
  await store.update('2026-12-02', (s) => ({ stats: applyAnswer(s, ev()).stats, result: null }));
  // 模拟别的窗口写入
  const other = applyAnswer(parseStats(map.get(STATS_KEY))!, ev()).stats;
  map.set(STATS_KEY, other);
  await store.update('2026-12-02', (s) => ({ stats: applyAnswer(s, ev()).stats, result: null }));
  assert.deepEqual(store.read().days['2026-12-02'], [3, 3, 0]);
  assert.ok(!store.isEmpty);
});
