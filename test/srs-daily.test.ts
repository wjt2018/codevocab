import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  DAILY_KEY,
  DEFAULT_DAILY_SETTINGS,
  DailyInput,
  DailyV1,
  appendNewWords,
  dayEnd,
  dayKey,
  dayStart,
  generateDaily,
  isStale,
  loadDaily,
  markDone,
  mergeDaily,
  parseDaily,
  pickNewWords,
  regenerateDaily,
  remaining,
  saveDaily,
  seededRandom,
  shouldRemind,
} from '../src/srs/daily';
import { CardRecord, FLAG_EXCLUDED, Memento } from '../src/srs/store';
import { isChoiceOnlyBook, misreadNote } from '../src/wordbook';

/** 本地时间，测试结果和运行环境的时区无关 */
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const NOW = local(2026, 12, 1, 15);
const DAY = 86_400_000;

function card(overrides: Partial<CardRecord> = {}): CardRecord {
  return { due: NOW, stability: 3, difficulty: 5, state: 2, reps: 1, lapses: 0, lastReview: NOW - 3 * DAY, book: 'cet4', flags: 0, ...overrides };
}

const BOOK = Array.from({ length: 200 }, (_, i) => `word${i}`);

function input(overrides: Partial<DailyInput> = {}): DailyInput {
  return {
    now: NOW,
    book: 'cet4',
    bookWords: BOOK,
    cards: [],
    retrievability: (c) => (c.reps ? c.stability / 10 : undefined),
    settings: DEFAULT_DAILY_SETTINGS,
    ...overrides,
  };
}

test('切日：凌晨 4 点前算前一天', () => {
  assert.equal(dayKey(local(2026, 12, 2, 3, 59), 4), '2026-12-01');
  assert.equal(dayKey(local(2026, 12, 2, 4, 0), 4), '2026-12-02');
  assert.equal(dayKey(local(2026, 1, 1, 1), 4), '2025-12-31');
  assert.equal(dayKey(local(2026, 3, 1, 0, 30), 0), '2026-03-01');
  assert.equal(dayStart(local(2026, 12, 2, 2), 4), local(2026, 12, 1, 4));
  assert.equal(dayEnd(local(2026, 12, 2, 2), 4), local(2026, 12, 2, 4));
  assert.equal(dayEnd(local(2026, 12, 31, 23), 4), local(2027, 1, 1, 4));
});

test('同一天重新生成，结果完全一样', () => {
  const a = generateDaily(input());
  const b = generateDaily(input({ now: local(2026, 12, 2, 3) }));
  assert.deepEqual(a, b);
  assert.equal(a.newWords.length, 10);
  assert.equal(new Set(a.newWords).size, 10);
});

test('换一天或换词库，抽到的新词不一样', () => {
  const a = generateDaily(input()).newWords;
  assert.notDeepEqual(generateDaily(input({ now: NOW + DAY })).newWords, a);
  assert.notDeepEqual(generateDaily(input({ book: 'cet6' })).newWords, a);
});

test('按顺序抽取：取词库里最前面的未学词', () => {
  const plan = generateDaily(
    input({ cards: [['word1', card()]], settings: { ...DEFAULT_DAILY_SETTINGS, order: 'sequential', newWords: 3 } }),
  );
  assert.deepEqual(plan.newWords, ['word0', 'word2', 'word3']);
});

test('新词跳过已有卡片的词（包括已排除的），重复词只算一次，统一成小写', () => {
  const words = pickNewWords(['Deploy', 'deploy', 'API', 'abandon', 'known'], new Map([['known', card()]]), new Set(), 10, 'sequential', 's');
  assert.deepEqual(words, ['deploy', 'api', 'abandon']);
});

test('复习词：今天结束前到期的都算，按保持率从低到高，跳过已排除的和没学过的', () => {
  const cards: [string, CardRecord][] = [
    ['high', card({ stability: 9 })],
    ['low', card({ stability: 1, book: 'cet6' })],
    ['tonight', card({ stability: 5, due: local(2026, 12, 2, 3) })],
    ['tomorrow', card({ stability: 0.5, due: local(2026, 12, 2, 4) })],
    ['excluded', card({ stability: 0.1, flags: FLAG_EXCLUDED })],
    ['fresh', card({ reps: 0, state: 0 })],
  ];
  assert.deepEqual(generateDaily(input({ cards })).reviewWords, ['low', 'tonight', 'high']);
});

test('配比：复习多时少给新词，复习超过上限时顺延', () => {
  const cards = Array.from({ length: 150 }, (_, i): [string, CardRecord] => [`old${i}`, card({ stability: i })]);
  const plan = generateDaily(input({ cards }));
  assert.equal(plan.reviewWords.length, 30);
  assert.equal(plan.newWords.length, 10);
  const tight = generateDaily(input({ cards, settings: { ...DEFAULT_DAILY_SETTINGS, maxTotal: 35 } }));
  assert.equal(tight.newWords.length, 5);
  const none = generateDaily(input({ cards, settings: { ...DEFAULT_DAILY_SETTINGS, maxTotal: 25 } }));
  assert.equal(none.newWords.length, 0);
  assert.equal(generateDaily(input({ settings: { ...DEFAULT_DAILY_SETTINGS, newWords: 0 } })).newWords.length, 0);
});

test('词库里的词不够时，有多少给多少', () => {
  assert.equal(generateDaily(input({ bookWords: ['a', 'b'] })).newWords.length, 2);
});

test('再来 N 个：追加不重复的新词，可以复现', () => {
  const plan = generateDaily(input());
  const more = appendNewWords(plan, BOOK, new Map(), 10, 'random');
  assert.equal(more.newWords.length, 20);
  assert.equal(new Set(more.newWords).size, 20);
  assert.deepEqual(more.newWords.slice(0, 10), plan.newWords);
  assert.deepEqual(appendNewWords(plan, BOOK, new Map(), 10, 'random'), more);
});

test('计划是否过期：只看日期，换词库要等明天或手动重新生成', () => {
  const plan = generateDaily(input());
  assert.equal(isStale(plan, NOW, 4), false);
  assert.equal(isStale(plan, local(2026, 12, 2, 3), 4), false);
  assert.equal(isStale(plan, local(2026, 12, 2, 4), 4), true);
  assert.equal(isStale(undefined, NOW, 4), true);
});

test('重新生成：已听写的词保留，其余按新设置重抽', () => {
  const old = markDone(generateDaily(input()), generateDaily(input()).newWords[0]);
  const kept = old.newWords[0];
  const cards: [string, CardRecord][] = [[kept, card({ due: NOW + 3 * DAY })]];
  const fresh = regenerateDaily(old, input({ book: 'cet6', bookWords: ['x', 'y', 'z'], cards }));
  assert.equal(fresh.book, 'cet6');
  assert.equal(fresh.newWords[0], kept);
  assert.deepEqual(fresh.newWords.slice(1).sort(), ['x', 'y', 'z']);
  assert.deepEqual(fresh.done, [kept]);
  // 不是同一天时就是全新的计划
  assert.deepEqual(regenerateDaily(old, input({ now: NOW + DAY })), generateDaily(input({ now: NOW + DAY })));
});

test('重新生成后用 replace 保存，旧词不会被合并回来', async () => {
  const data = new Map<string, unknown>();
  const memento: Memento = { get: <T>(k: string) => data.get(k) as T | undefined, update: async (k, v) => void data.set(k, v) };
  const old: DailyV1 = { date: '2026-12-01', book: 'cet4', newWords: ['a', 'b'], reviewWords: [], done: [] };
  await saveDaily(memento, old);
  await saveDaily(memento, { ...old, newWords: ['c'] }, true);
  assert.deepEqual(loadDaily(memento)!.newWords, ['c']);
});

test('已听写标记和剩余列表：新词在前、复习词在后', () => {
  let plan: DailyV1 = { date: '2026-12-01', book: 'cet4', newWords: ['a', 'b'], reviewWords: ['c'], done: [] };
  plan = markDone(plan, 'A');
  assert.deepEqual(plan.done, ['a']);
  assert.equal(markDone(plan, 'a'), plan);
  assert.deepEqual(remaining(plan), ['b', 'c']);
});

test('解析：字段不全或格式不对时返回 undefined', () => {
  const ok = { date: '2026-12-01', book: 'cet4', newWords: ['a'], reviewWords: [], done: [] };
  assert.deepEqual(parseDaily(ok), ok);
  assert.equal(parseDaily({ ...ok, date: 'today' }), undefined);
  assert.equal(parseDaily({ ...ok, done: [1] }), undefined);
  assert.equal(parseDaily(null), undefined);
});

test('多窗口合并：同一天取并集，不同天取较新的，同一天换词库以本窗口为准', () => {
  const base: DailyV1 = { date: '2026-12-01', book: 'cet4', newWords: ['a', 'b'], reviewWords: ['c'], done: ['a'] };
  const other = { ...base, newWords: ['a', 'b', 'x'], done: ['c'] };
  assert.deepEqual(mergeDaily(other, base), { ...base, newWords: ['a', 'b', 'x'], done: ['c', 'a'] });
  const tomorrow = { ...base, date: '2026-12-02', done: [] };
  assert.equal(mergeDaily(tomorrow, base), tomorrow);
  assert.equal(mergeDaily(base, tomorrow), tomorrow);
  const cet6 = { ...base, book: 'cet6' };
  assert.equal(mergeDaily(base, cet6), cet6);
});

test('存取：写入时和另一个窗口写的合并', async () => {
  const data = new Map<string, unknown>();
  const memento: Memento = {
    get: <T>(k: string) => data.get(k) as T | undefined,
    update: async (k, v) => void data.set(k, v),
  };
  const base: DailyV1 = { date: '2026-12-01', book: 'cet4', newWords: ['a'], reviewWords: [], done: [] };
  await saveDaily(memento, markDone(base, 'a'));
  const merged = await saveDaily(memento, base);
  assert.deepEqual(merged.done, ['a']);
  assert.deepEqual(loadDaily(memento), merged);
  assert.ok(data.has(DAILY_KEY));
});

test('种子随机：同一个种子序列相同，分布大致均匀', () => {
  const a = seededRandom('x');
  const b = seededRandom('x');
  const seq = Array.from({ length: 5 }, () => a());
  assert.deepEqual(Array.from({ length: 5 }, () => b()), seq);
  const r = seededRandom('2026-12-01:cet4');
  const buckets = new Array(10).fill(0);
  for (let i = 0; i < 10_000; i++) buckets[Math.floor(r() * 10)]++;
  assert.ok(buckets.every((n) => n > 850 && n < 1150), buckets.join(','));
});

test('复习提醒：开着提醒、今天有没听写的复习词、今天还没提醒过，才提醒', () => {
  const base = { enabled: true, planDate: '2026-12-02', lastDate: '2026-12-01', reviewsLeft: 3 };
  assert.equal(shouldRemind(base), true);
  assert.equal(shouldRemind({ ...base, lastDate: undefined }), true);
  assert.equal(shouldRemind({ ...base, enabled: false }), false);
  assert.equal(shouldRemind({ ...base, lastDate: '2026-12-02' }), false);
  assert.equal(shouldRemind({ ...base, reviewsLeft: 0 }), false);
  assert.equal(shouldRemind({ ...base, planDate: undefined }), false);
});

test('程序员易读错词只出听音选义；答完后显示的误读说明取自 ⚠ 开头的行', () => {
  assert.equal(isChoiceOnlyBook('mispronounced'), true);
  assert.equal(isChoiceOnlyBook('cet4'), false);
  assert.equal(isChoiceOnlyBook('custom:my.json'), false);
  assert.equal(
    misreadNote({ word: 'GNU', meaning: '自由软件项目', detail: '【读音】n. 自由软件项目\n⚠ 常见误读：读作一个音节 /ɡnuː/' }),
    '读作一个音节 /ɡnuː/',
  );
  assert.equal(misreadNote({ word: 'cache', meaning: '缓存', detail: '【计算机】缓存' }), undefined);
  assert.equal(misreadNote({ word: 'cache', meaning: '缓存' }), undefined);
});
