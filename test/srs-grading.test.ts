import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  Attempt,
  diffAnswer,
  diffChars,
  fastThresholdMs,
  gradeAttempt,
  hint,
  isCorrect,
  maskAnswer,
  normalizeAnswer,
  relatedForm,
} from '../src/srs/grading';
import { Grade } from '../src/srs/scheduler';

test('统一格式：大小写、空白、连字符、弯引号、全角', () => {
  assert.equal(normalizeAnswer('  Log   In '), 'log in');
  assert.equal(normalizeAnswer('log-in'), 'log in');
  assert.equal(normalizeAnswer('don’t'), "don't");
  assert.equal(normalizeAnswer('ＡＰＩ'), 'api');
});

test('判定：忽略大小写，连字符和空格互相算对，接受其他拼写', () => {
  assert.ok(isCorrect('DEPLOY ', { word: 'deploy' }));
  assert.ok(isCorrect('log-in', { word: 'log in' }));
  assert.ok(isCorrect('log  in', { word: 'log-in' }));
  assert.ok(isCorrect('colour', { word: 'color', variants: ['colour'] }));
  assert.ok(!isCorrect('colour', { word: 'color' }));
  assert.ok(!isCorrect('', { word: 'a' }));
  assert.ok(!isCorrect('login', { word: 'log in' }));
});

test('相关词形：判错，但识别出是变形', () => {
  assert.equal(relatedForm('analyses', { word: 'analysis' }), 's');
  assert.equal(relatedForm('policies', { word: 'policy' }), 's');
  assert.equal(relatedForm('boxes', { word: 'box' }), 's');
  assert.equal(relatedForm('knives', { word: 'knife' }), 's');
  assert.equal(relatedForm('deployed', { word: 'deploy' }), 'ed');
  assert.equal(relatedForm('deprecated', { word: 'deprecate' }), 'ed');
  assert.equal(relatedForm('stopped', { word: 'stop' }), 'ed');
  assert.equal(relatedForm('copied', { word: 'copy' }), 'ed');
  assert.equal(relatedForm('running', { word: 'run' }), 'ing');
  assert.equal(relatedForm('caching', { word: 'cache' }), 'ing');
  assert.equal(relatedForm('dying', { word: 'die' }), 'ing');
  assert.equal(relatedForm('analysis', { word: 'analyses' }), 'base');
  assert.equal(relatedForm('deploy', { word: 'deploy' }), undefined);
  assert.equal(relatedForm('recieve', { word: 'receive' }), undefined);
  assert.equal(relatedForm('log ins', { word: 'log in' }), undefined);
});

test('提示：第 1 档只显示首字母，第 2 档大约显示一半，空格和符号总是显示', () => {
  assert.equal(hint('deploy', 1), 'd_____');
  assert.equal(hint('deploy', 2), 'd_p_o_');
  assert.equal(hint('log in', 1), 'l__ __');
  assert.equal(hint('log in', 2), 'l_g _n');
  assert.equal(hint("don't", 2), "d_n'_");
});

test('diff：多写的和漏写的分开标出', () => {
  const { parts } = diffAnswer('Recieve', { word: 'receive' });
  const rebuilt = parts.filter((p) => p.op !== 'extra').map((p) => p.text).join('');
  const typed = parts.filter((p) => p.op !== 'missing').map((p) => p.text).join('');
  assert.equal(rebuilt, 'receive');
  assert.equal(typed, 'recieve');
  assert.deepEqual(parts[0], { op: 'same', text: 'rec' });
  assert.ok(parts.some((p) => p.op === 'extra'));
  assert.ok(parts.some((p) => p.op === 'missing'));
});

test('diff：空答案时全部是漏写；多写时只标多出来的', () => {
  assert.deepEqual(diffChars('', 'api'), [{ op: 'missing', text: 'api' }]);
  assert.deepEqual(diffChars('apii', 'api'), [
    { op: 'same', text: 'api' },
    { op: 'extra', text: 'i' },
  ]);
});

test('diff：有多种拼写时和最接近的比较', () => {
  assert.equal(diffAnswer('colur', { word: 'color', variants: ['colour'] }).expected, 'colour');
  assert.equal(diffAnswer('colr', { word: 'color', variants: ['colour'] }).expected, 'color');
});

test('快速阈值：2 秒 + 每个字母 0.4 秒，空格和符号不算', () => {
  assert.equal(fastThresholdMs('deploy'), 4400);
  assert.equal(fastThresholdMs('log-in'), 4000);
});

const attempt = (a: Partial<Attempt>): Attempt => ({
  correct: true,
  wrongTries: 0,
  hintLevel: 0,
  skipped: false,
  elapsedMs: 10_000,
  kind: 'spell',
  ...a,
});

test('分级：一次写对评 Good，够快评 Easy', () => {
  assert.equal(gradeAttempt('deploy', attempt({})), Grade.Good);
  assert.equal(gradeAttempt('deploy', attempt({ elapsedMs: 4400 })), Grade.Easy);
  assert.equal(gradeAttempt('deploy', attempt({ elapsedMs: 4401 })), Grade.Good);
});

test('分级：用了提示或改了 1 次才对，最高 Hard', () => {
  assert.equal(gradeAttempt('deploy', attempt({ hintLevel: 1, elapsedMs: 100 })), Grade.Hard);
  assert.equal(gradeAttempt('deploy', attempt({ hintLevel: 2 })), Grade.Hard);
  assert.equal(gradeAttempt('deploy', attempt({ wrongTries: 1, elapsedMs: 100 })), Grade.Hard);
});

test('分级：写错、跳过、改了还错，评 Again', () => {
  assert.equal(gradeAttempt('deploy', attempt({ correct: false })), Grade.Again);
  assert.equal(gradeAttempt('deploy', attempt({ skipped: true })), Grade.Again);
  assert.equal(gradeAttempt('deploy', attempt({ wrongTries: 2 })), Grade.Again);
});

test('题干里出现答案本身时遮住，只遮完整的词', () => {
  assert.equal(maskAnswer('部署（Deploy）', ['deploy']), '部署（___）');
  assert.equal(maskAnswer('颜色 color/colour', ['color', 'colour']), '颜色 ___/___');
  assert.equal(maskAnswer('部署 deployment', ['deploy']), '部署 deployment');
  assert.equal(maskAnswer('C++ 语言', ['C++']), '___ 语言');
});

test('分级：选择题最高只评 Good', () => {
  assert.equal(gradeAttempt('deploy', attempt({ kind: 'choice', elapsedMs: 100 })), Grade.Good);
  assert.equal(gradeAttempt('deploy', attempt({ kind: 'choice', correct: false })), Grade.Again);
});
