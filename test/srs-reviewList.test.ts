import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  DEFAULT_REVIEW_QUERY,
  ReviewQuery,
  ReviewRow,
  buildReviewRows,
  countByBook,
  parseReviewQuery,
  queryReviewRows,
} from '../src/srs/reviewList';
import { CardRecord, FLAG_EXCLUDED } from '../src/srs/store';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 2, 15).getTime();
const DAY_END = new Date(2026, 11, 3, 4).getTime();

function card(overrides: Partial<CardRecord> = {}): CardRecord {
  return { due: NOW + 5 * DAY, stability: 3, difficulty: 5, state: 2, reps: 1, lapses: 0, lastReview: NOW - DAY, book: 'cet4', flags: 0, ...overrides };
}

const WORDS: Record<string, { word: string; meaning: string }> = {
  abandon: { word: 'abandon', meaning: '放弃' },
  linux: { word: 'Linux', meaning: '一种操作系统' },
  ability: { word: 'ability', meaning: '能力' },
};

function rows(cards: [string, CardRecord][], r: Record<string, number | undefined> = {}): ReviewRow[] {
  const byCard = new Map(cards.map(([key, c]) => [c, r[key]]));
  return buildReviewRows(cards, DAY_END, (c) => byCard.get(c), (key) => WORDS[key]);
}

const q = (overrides: Partial<ReviewQuery> = {}): ReviewQuery => ({ ...DEFAULT_REVIEW_QUERY, ...overrides });

test('buildReviewRows：跳过没听写过的卡片，取词库里的大小写和释义', () => {
  const result = rows([
    ['linux', card({ book: 'programmer' })],
    ['never', card({ reps: 0 })],
    ['gone', card()],
  ]);
  assert.deepEqual(
    result.map((x) => [x.key, x.word, x.meaning]),
    [
      ['linux', 'Linux', '一种操作系统'],
      ['gone', 'gone', ''],
    ],
  );
});

test('buildReviewRows：到期界限和每日任务一致，已排除的不算到期', () => {
  const result = rows([
    ['abandon', card({ due: DAY_END - 1 })],
    ['ability', card({ due: DAY_END })],
    ['linux', card({ due: NOW - DAY, flags: FLAG_EXCLUDED })],
  ]);
  assert.deepEqual(
    result.map((x) => [x.key, x.isDue, x.excluded]),
    [
      ['abandon', true, false],
      ['ability', false, false],
      ['linux', false, true],
    ],
  );
});

test('queryReviewRows：默认按 R 从低到高，没有 R 的排最后', () => {
  const result = rows([['abandon', card()], ['ability', card()], ['linux', card()]], { abandon: 0.95, linux: 0.4 });
  assert.deepEqual(queryReviewRows(result, q()).map((x) => x.key), ['linux', 'abandon', 'ability']);
  assert.deepEqual(queryReviewRows(result, q({ desc: true })).map((x) => x.key), ['abandon', 'linux', 'ability']);
});

test('queryReviewRows：筛选已到期、易错词、词库，搜索单词和释义', () => {
  const result = rows([
    ['abandon', card({ due: NOW - DAY, lapses: 2 })],
    ['ability', card({ lapses: 1 })],
    ['linux', card({ due: NOW, book: 'programmer' })],
  ]);
  const keys = (query: Partial<ReviewQuery>) => queryReviewRows(result, q({ sort: 'word', ...query })).map((x) => x.key);
  assert.deepEqual(keys({ filter: 'due' }), ['abandon', 'linux']);
  assert.deepEqual(keys({ filter: 'lapsed' }), ['abandon']);
  assert.deepEqual(keys({ book: 'programmer' }), ['linux']);
  assert.deepEqual(keys({ search: 'LIN' }), ['linux']);
  assert.deepEqual(keys({ search: '能力' }), ['ability']);
  assert.deepEqual(keys({ filter: 'due', book: 'cet4' }), ['abandon']);
});

test('queryReviewRows：按其他列排序，相同时按到期时间', () => {
  const result = rows([
    ['abandon', card({ reps: 3, due: NOW + 2 * DAY })],
    ['ability', card({ reps: 1 })],
    ['linux', card({ reps: 3, due: NOW + DAY })],
  ]);
  assert.deepEqual(queryReviewRows(result, q({ sort: 'reps', desc: true })).map((x) => x.key), ['linux', 'abandon', 'ability']);
  assert.deepEqual(queryReviewRows(result, q({ sort: 'due' })).map((x) => x.key), ['linux', 'abandon', 'ability']);
});

test('countByBook：按数量从多到少', () => {
  const result = rows([['abandon', card()], ['ability', card()], ['linux', card({ book: 'programmer' })]]);
  assert.deepEqual(countByBook(result), [
    { book: 'cet4', count: 2 },
    { book: 'programmer', count: 1 },
  ]);
});

test('parseReviewQuery：不认识的值用默认值', () => {
  assert.deepEqual(parseReviewQuery(undefined), DEFAULT_REVIEW_QUERY);
  assert.deepEqual(parseReviewQuery({ filter: 'x', sort: 'lapses', desc: true, book: 3, search: 'ab' }), {
    filter: 'all',
    book: '',
    search: 'ab',
    sort: 'lapses',
    desc: true,
  });
});
