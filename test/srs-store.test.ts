import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  CARDS_KEY,
  CardRecord,
  CardStore,
  FLAG_EXCLUDED,
  FLAG_STARRED,
  Memento,
  cardKey,
  mergeCards,
  packRow,
  parseCards,
  serializeCards,
  unpackRow,
} from '../src/srs/store';

const MIN = 60_000;
const T = Date.UTC(2026, 11, 1, 4, 0);

function card(overrides: Partial<CardRecord> = {}): CardRecord {
  return {
    due: T + 3 * 1440 * MIN,
    stability: 2.3065,
    difficulty: 2.118104,
    state: 2,
    reps: 1,
    lapses: 0,
    lastReview: T,
    book: 'cet4',
    flags: 0,
    ...overrides,
  };
}

/** 模拟 globalState：多个 CardStore 共用同一个对象，就像多个窗口共用一份存储 */
class FakeMemento implements Memento {
  data = new Map<string, unknown>();
  writes = 0;
  get<T>(key: string): T | undefined {
    // 和真实的 globalState 一样，取出的是拷贝
    const v = this.data.get(key);
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }
  async update(key: string, value: unknown) {
    this.writes++;
    this.data.set(key, JSON.parse(JSON.stringify(value)));
  }
}

test('卡片 key：小写，合并空白', () => {
  assert.equal(cardKey('  Log   In '), 'log in');
  assert.equal(cardKey('Linux'), 'linux');
});

test('压缩：时间按分钟、S 保留 3 位、D 保留 2 位', () => {
  const row = packRow(card({ due: T + 90_500, lastReview: T + 29_000 }));
  assert.deepEqual(row, [T / MIN + 2, 2.307, 2.12, 2, 1, 0, T / MIN, 'cet4', 0]);
  const back = unpackRow(row);
  assert.equal(back.due, T + 2 * MIN);
  assert.equal(back.lastReview, T);
});

test('压缩：很小的 S 不会被舍成 0；新卡片的 S 保持 0', () => {
  assert.equal(packRow(card({ stability: 0.0004 }))[1], 0.001);
  assert.equal(packRow(card({ stability: 0, state: 0 }))[1], 0);
});

test('解析：跳过坏数据，不认识的版本当作空', () => {
  const good = packRow(card());
  const cards = parseCards({
    v: 1,
    cards: {
      ok: good,
      short: good.slice(0, 5),
      nan: [Number.NaN, ...good.slice(1)],
      state: [...good.slice(0, 3), 9, ...good.slice(4)],
      book: [...good.slice(0, 7), 1, 0],
    },
  });
  assert.deepEqual([...cards.keys()], ['ok']);
  assert.equal(parseCards({ v: 2, cards: { ok: good } }).size, 0);
  assert.equal(parseCards(undefined).size, 0);
  assert.equal(parseCards('garbage').size, 0);
});

test('序列化后再解析，内容不变（精度范围内）', () => {
  const map = new Map([['deploy', unpackRow(packRow(card()))]]);
  assert.deepEqual(parseCards(serializeCards(map)), map);
});

test('合并：保留 lastReview 较新的，一样新时以本窗口为准，没改过的词以存储为准', () => {
  const stored = new Map([
    ['a', card({ lastReview: T + 10 * MIN, reps: 5 })],
    ['b', card({ lastReview: T, flags: 0 })],
    ['c', card({ reps: 7 })],
  ]);
  const local = new Map([
    ['a', card({ lastReview: T, reps: 1 })],
    ['b', card({ lastReview: T, flags: FLAG_EXCLUDED })],
    ['c', card({ reps: 1 })],
    ['d', card({ reps: 2 })],
  ]);
  const merged = mergeCards(stored, local, ['a', 'b', 'd']);
  assert.equal(merged.get('a')!.reps, 5);
  assert.equal(merged.get('b')!.flags, FLAG_EXCLUDED);
  assert.equal(merged.get('c')!.reps, 7);
  assert.equal(merged.get('d')!.reps, 2);
});

test('仓库：改动在停顿后自动写回，多次改动只写一次', async () => {
  const memento = new FakeMemento();
  const store = new CardStore(memento, 20);
  store.set('Deploy', card());
  store.set('abandon', card());
  assert.equal(memento.writes, 0);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(memento.writes, 1);
  const saved = memento.data.get(CARDS_KEY) as { cards: object };
  assert.deepEqual(Object.keys(saved.cards).sort(), ['abandon', 'deploy']);
});

test('仓库：没有改动时 flush 不写', async () => {
  const memento = new FakeMemento();
  await new CardStore(memento).flush();
  assert.equal(memento.writes, 0);
});

test('两个窗口先后听写不同的词，两边的结果都保留', async () => {
  const memento = new FakeMemento();
  const w1 = new CardStore(memento, 10_000);
  const w2 = new CardStore(memento, 10_000);
  w1.set('alpha', card());
  w2.set('beta', card());
  await w1.flush();
  await w2.flush();
  const fresh = new CardStore(memento);
  assert.ok(fresh.get('alpha'));
  assert.ok(fresh.get('beta'));
  // w1 写的时候 beta 还不存在，reload 后就能看到
  assert.equal(w1.get('beta'), undefined);
  w1.reload();
  assert.ok(w1.get('beta'));
});

test('两个窗口听写同一个词，保留较新的那次', async () => {
  const memento = new FakeMemento();
  const w1 = new CardStore(memento, 10_000);
  const w2 = new CardStore(memento, 10_000);
  w2.set('alpha', card({ lastReview: T + 5 * MIN, reps: 2 }));
  w1.set('alpha', card({ lastReview: T, reps: 1 }));
  await w2.flush();
  await w1.flush();
  assert.equal(new CardStore(memento).get('alpha')!.reps, 2);
});

test('标记：设置和清除，没有卡片的词返回 false', async () => {
  const store = new CardStore(new FakeMemento(), 10_000);
  store.set('alpha', card());
  assert.ok(store.setFlag('alpha', FLAG_EXCLUDED, true));
  assert.ok(store.setFlag('ALPHA', FLAG_STARRED, true));
  assert.equal(store.get('alpha')!.flags, FLAG_EXCLUDED | FLAG_STARRED);
  store.setFlag('alpha', FLAG_EXCLUDED, false);
  assert.equal(store.get('alpha')!.flags, FLAG_STARRED);
  assert.equal(store.setFlag('missing', FLAG_EXCLUDED, true), false);
  await store.dispose();
});

test('写入失败时保留改动，下次 flush 重试', async () => {
  const memento = new FakeMemento();
  let fail = true;
  const original = memento.update.bind(memento);
  memento.update = async (k: string, v: unknown) => {
    if (fail) {
      throw new Error('disk full');
    }
    return original(k, v);
  };
  const store = new CardStore(memento, 10_000);
  store.set('alpha', card());
  await assert.rejects(store.flush(), /disk full/);
  fail = false;
  await store.flush();
  assert.ok(new CardStore(memento).get('alpha'));
});
