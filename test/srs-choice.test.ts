import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  CHOICE_COUNT,
  ChoiceSource,
  buildChoices,
  buildPronunciationChoices,
  flagsAfterAnswer,
  meaningSenses,
  meaningsOverlap,
  posGroup,
  prefersChoice,
  reshuffle,
} from '../src/srs/choice';
import { Grade } from '../src/srs/scheduler';
import { CardRecord, FLAG_CHOICE_AGAIN, FLAG_EXCLUDED } from '../src/srs/store';
import { itemMode } from '../src/srs/session';
import { isValidLogRow } from '../src/srs/reviewLog';
import { parseWordbook } from '../src/wordbook';
import { readFileSync } from 'fs';
import { join } from 'path';

/** 可复现的伪随机数 */
function seeded(seed = 1): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

const w = (word: string, meaning: string, pos = 'n.'): ChoiceSource => ({ word, meaning, pos });

test('词性大类：vt. vi. v. 都算动词，取第一个词性', () => {
  assert.equal(posGroup('vt.'), 'v');
  assert.equal(posGroup('vi.'), 'v');
  assert.equal(posGroup('v.'), 'v');
  assert.equal(posGroup('a.'), 'adj');
  assert.equal(posGroup('n./v.'), 'n');
  assert.equal(posGroup(' adj. '), 'adj');
  assert.equal(posGroup(undefined), '');
});

test('释义拆成义项：去掉括号里的说明', () => {
  assert.deepEqual(meaningSenses('（合同的）一方'), ['一方']);
  assert.deepEqual(meaningSenses('情况；分支'), ['情况', '分支']);
  assert.deepEqual(meaningSenses('调研（market research 市场调研）'), ['调研']);
});

test('释义重复：有相同义项，或一个义项包含另一个', () => {
  assert.equal(meaningsOverlap('系统；体系', '体系'), true);
  assert.equal(meaningsOverlap('调用', '调用栈'), true);
  assert.equal(meaningsOverlap('部署', '缓存'), false);
  assert.equal(meaningsOverlap('谷歌的大模型；双子座', '一款人工智能助手'), false);
});

const POOL: ChoiceSource[] = [
  w('deploy', '部署', 'v.'),
  w('cache', '缓存'),
  w('buffer', '缓冲区'),
  w('queue', '队列'),
  w('stack', '栈；堆栈'),
  w('callstack', '调用栈'),
  w('invoke', '调用', 'vt.'),
  w('call', '调用', 'v.'),
  w('parse', '解析', 'v.'),
  w('render', '渲染', 'v.'),
  w('fetch', '获取', 'v.'),
  w('quick', '快的', 'adj.'),
];

test('四个选项：正确答案在 answer 位置，干扰项词性相同、释义不重复', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const c = buildChoices(POOL[0], POOL, seeded(seed));
    assert.ok(c);
    assert.equal(c.options.length, CHOICE_COUNT);
    assert.equal(c.options[c.answer], '部署');
    assert.equal(new Set(c.options).size, CHOICE_COUNT);
    const distractors = c.options.filter((_, i) => i !== c.answer);
    for (const d of distractors) {
      const src = POOL.find((p) => p.meaning === d);
      assert.equal(posGroup(src?.pos), 'v', `${d} 应该是动词`);
    }
    // 「调用」只能出现一次（invoke 和 call 释义相同）
    assert.ok(distractors.filter((d) => d === '调用').length <= 1);
  }
});

test('干扰项不和正确答案意思重复', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const c = buildChoices(w('stack', '栈；堆栈'), POOL, seeded(seed));
    assert.ok(c);
    assert.ok(!c.options.includes('调用栈'));
  }
});

test('同词性的不够时用其他词性补足', () => {
  const c = buildChoices(w('quick', '快的', 'adj.'), POOL, seeded(3));
  assert.ok(c);
  assert.equal(c.options.length, CHOICE_COUNT);
  assert.equal(c.options[c.answer], '快的');
});

test('词库太小凑不齐四个选项时返回 undefined；没有释义时也是', () => {
  assert.equal(buildChoices(POOL[0], POOL.slice(0, 3)), undefined);
  assert.equal(buildChoices(w('x', ''), POOL), undefined);
});

test('同一个词不会成为自己的干扰项（大小写不同也算同一个词）', () => {
  const pool = [w('API', '应用程序接口'), w('api', '程序入口'), w('cache', '缓存'), w('queue', '队列'), w('stack', '栈')];
  for (let seed = 1; seed <= 20; seed++) {
    const c = buildChoices(w('Api', '应用程序接口'), pool, seeded(seed));
    assert.ok(c);
    assert.ok(!c.options.includes('程序入口'));
  }
});

test('重新打乱：正确答案跟着移动', () => {
  const c = buildChoices(POOL[0], POOL, seeded(7))!;
  for (let seed = 1; seed <= 20; seed++) {
    const r = reshuffle(c, seeded(seed));
    assert.deepEqual([...r.options].sort(), [...c.options].sort());
    assert.equal(r.options[r.answer], '部署');
  }
});

const card = (extra: Partial<CardRecord> = {}): CardRecord => ({
  due: 0,
  stability: 3,
  difficulty: 5,
  state: 2,
  reps: 1,
  lapses: 0,
  lastReview: 0,
  book: 'programmer',
  flags: 0,
  ...extra,
});

test('出听音选义：新词，或上次听音选义选错了；其他复习词出拼写', () => {
  assert.equal(prefersChoice(undefined), true);
  assert.equal(prefersChoice(card({ reps: 0, state: 0 })), true);
  assert.equal(prefersChoice(card()), false);
  assert.equal(prefersChoice(card({ flags: FLAG_CHOICE_AGAIN })), true);
  assert.equal(prefersChoice(card({ flags: FLAG_EXCLUDED })), false);
});

test('听音选义选错打上标记，选对去掉；拼写题不改标记，其他标记保留', () => {
  assert.equal(flagsAfterAnswer(0, 'choice', Grade.Again), FLAG_CHOICE_AGAIN);
  assert.equal(flagsAfterAnswer(FLAG_CHOICE_AGAIN, 'choice', Grade.Good), 0);
  assert.equal(flagsAfterAnswer(FLAG_EXCLUDED | FLAG_CHOICE_AGAIN, 'choice', Grade.Good), FLAG_EXCLUDED);
  assert.equal(flagsAfterAnswer(FLAG_EXCLUDED, 'choice', Grade.Again), FLAG_EXCLUDED | FLAG_CHOICE_AGAIN);
  assert.equal(flagsAfterAnswer(FLAG_CHOICE_AGAIN, 'spell', Grade.Again), FLAG_CHOICE_AGAIN);
  assert.equal(flagsAfterAnswer(0, 'spell', Grade.Again), 0);
});

test('buildPronunciationChoices：美式音标加错误读音，打乱顺序，去掉重复和与正确答案相同的', () => {
  const c = buildPronunciationChoices(
    { phonetic: '/kæʃ/', phonetic_us: '/kæʃ/', misreads: ['/keɪtʃ/', ' /kæʃ/ ', '/keɪtʃ/', '/kæˈʃeɪ/', '/kætʃ/', '/kɑːʃ/'] },
    () => 0,
  )!;
  assert.equal(c.kind, 'pronounce');
  assert.equal(c.options.length, 4);
  assert.equal(c.options[c.answer], '/kæʃ/');
  assert.deepEqual([...c.options].sort(), ['/kæʃ/', '/kæˈʃeɪ/', '/kætʃ/', '/keɪtʃ/'].sort());
  // 没有美式音标时用英式；没有错误读音时返回 undefined
  assert.equal(buildPronunciationChoices({ phonetic: '/ɡɪt/', misreads: ['/dʒɪt/'] })!.options.length, 2);
  assert.equal(buildPronunciationChoices({ phonetic_us: '/ɡɪt/' }), undefined);
  assert.equal(buildPronunciationChoices({ misreads: ['/dʒɪt/'] }), undefined);
});

test('选正确读音：reshuffle 保留题型，itemMode 认得出，答完不改听音选义的标记', () => {
  const c = buildPronunciationChoices({ phonetic_us: '/ɡɪt/', misreads: ['/dʒɪt/', '/ɡaɪt/'] })!;
  assert.equal(reshuffle(c).kind, 'pronounce');
  assert.equal(itemMode({ key: 'git', word: 'Git', meaning: '版本控制', book: 'mispronounced', choices: c }), 'pronounce');
  assert.equal(flagsAfterAnswer(FLAG_CHOICE_AGAIN, 'pronounce', Grade.Good), FLAG_CHOICE_AGAIN);
  assert.equal(flagsAfterAnswer(0, 'pronounce', Grade.Again), 0);
  assert.ok(isValidLogRow([1, 'Git', 'pronounce', 3, 1000, 0, '/ɡɪt/']));
});

test('词库数据：易读错词每个词都能出选正确读音，至少 3 个选项，错误读音都和正确读音不同', () => {
  const book = parseWordbook(readFileSync(join(process.cwd(), 'wordbooks', 'mispronounced.json'), 'utf8'), 'json');
  assert.equal(book.length, 109);
  for (const w of book) {
    const c = buildPronunciationChoices(w);
    assert.ok(c, w.word);
    assert.ok(c.options.length >= 3, w.word);
    assert.equal(new Set(c.options).size, c.options.length, w.word);
    assert.ok(c.options.every((o) => /^\/[^/]+\/$/.test(o)), w.word);
  }
});
