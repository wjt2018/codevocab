import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { customBookId, formatPhonetic, isCustomBookId, normalizeBuiltinBook, parseWordbook } from '../src/wordbook';

test('JSON 单词本：保留各字段并去掉首尾空白', () => {
  const words = parseWordbook(
    JSON.stringify([
      { word: ' colour ', phonetic: '/ˈkʌlə/', phonetic_us: '/ˈkʌlər/', pos: 'n.', meaning: ' 颜色 ', variants: ['color', ' colour ', ''], misreads: [' /ˈkoʊlɚ/ ', ''] },
      { word: 'deploy', meaning: '部署' },
    ]),
    'json',
  );
  assert.equal(words.length, 2);
  assert.deepEqual(words[0], {
    word: 'colour',
    phonetic: '/ˈkʌlə/',
    phonetic_us: '/ˈkʌlər/',
    pos: 'n.',
    meaning: '颜色',
    detail: undefined,
    definition_en: undefined,
    speak: undefined,
    // 和 word 相同的、空的拼写都去掉
    variants: ['color'],
    misreads: ['/ˈkoʊlɚ/'],
  });
  assert.equal(words[1].variants, undefined);
  assert.equal(words[1].misreads, undefined);
});

test('JSON 单词本必须是数组', () => {
  assert.throws(() => parseWordbook('{"word":"a"}', 'json'), /必须是一个数组/);
});

test('JSON 单词本：跳过没有 word 的条目', () => {
  const words = parseWordbook(JSON.stringify([{ meaning: '无' }, { word: '  ' }, null, { word: 'ok', meaning: '好' }]), 'json');
  assert.deepEqual(
    words.map((w) => w.word),
    ['ok'],
  );
});

test('文本单词本：逗号、制表符、两列、三列、注释和 BOM', () => {
  const text = '﻿# 注释\nabandon,v.,放弃,抛弃\r\n\ndeploy\t部署\nlonely\n';
  const words = parseWordbook(text, 'text');
  assert.deepEqual(
    words.map((w) => [w.word, w.pos, w.meaning]),
    [
      ['abandon', 'v.', '放弃,抛弃'],
      ['deploy', undefined, '部署'],
      ['lonely', undefined, ''],
    ],
  );
});

test('自定义单词本 id 按文件名区分', () => {
  assert.equal(customBookId('/home/me/words/my.json'), 'custom:my.json');
  assert.ok(isCustomBookId(customBookId('a.csv')));
  assert.ok(!isCustomBookId('cet4'));
});

test('不认识的内置单词本回退到默认', () => {
  assert.equal(normalizeBuiltinBook('cet6'), 'cet6');
  assert.equal(normalizeBuiltinBook('nope'), 'programmer');
});

test('音标显示', () => {
  assert.equal(formatPhonetic({ word: 'a', meaning: '', phonetic: '/x/', phonetic_us: '/y/' }), '英 /x/ 美 /y/');
  assert.equal(formatPhonetic({ word: 'a', meaning: '', phonetic: '/x/', phonetic_us: '/x/' }), '/x/');
  assert.equal(formatPhonetic({ word: 'a', meaning: '', phonetic_us: '/y/' }), '美 /y/');
  assert.equal(formatPhonetic({ word: 'a', meaning: '' }), '');
});
