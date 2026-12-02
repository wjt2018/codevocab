import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as os from 'os';
import * as path from 'path';
import { promises as fs } from 'fs';
import { DictationItem, DictationSession } from '../src/srs/session';
import { ReviewLog, logFileName } from '../src/srs/reviewLog';
import { Grade } from '../src/srs/scheduler';

const item = (word: string, extra: Partial<DictationItem> = {}): DictationItem => ({
  key: word.toLowerCase(),
  word,
  meaning: '释义',
  book: 'cet4',
  ...extra,
});

const SLOW = 60_000;

test('一次写对：评 Good，够快评 Easy；写对后不能再提交', () => {
  const s = new DictationSession([item('deploy'), item('cache')]);
  const r = s.submit('Deploy', SLOW);
  assert.equal(r.outcome, 'correct');
  assert.equal(r.outcome === 'correct' && r.grade, Grade.Good);
  assert.equal(s.submit('deploy', 1).outcome, 'empty');
  s.next();
  const fast = s.submit('cache', 100);
  assert.equal(fast.outcome === 'correct' && fast.grade, Grade.Easy);
});

test('空答案被忽略，不算写错', () => {
  const s = new DictationSession([item('deploy')]);
  assert.equal(s.submit('   ', 1).outcome, 'empty');
  assert.equal(s.submit('deploy', SLOW).outcome, 'correct');
  assert.equal(s.summary().results[0].wrongTries, 0);
});

test('写错一次可以再改，改对评 Hard；变形会提示', () => {
  const s = new DictationSession([item('analysis')]);
  const first = s.submit('analyses', SLOW);
  assert.deepEqual(first, { outcome: 'retry', related: '是它的复数或第三人称单数形式' });
  const second = s.submit('analysis', SLOW);
  assert.equal(second.outcome === 'correct' && second.grade, Grade.Hard);
  assert.equal(second.outcome === 'correct' && second.record?.wrongAnswer, 'analyses');
});

test('改了还错：评 Again，公布答案和 diff', () => {
  const s = new DictationSession([item('receive')]);
  assert.equal(s.submit('recieve', SLOW).outcome, 'retry');
  const r = s.submit('recieve', SLOW);
  assert.equal(r.outcome, 'wrong');
  if (r.outcome === 'wrong') {
    assert.equal(r.expected, 'receive');
    assert.equal(r.record?.grade, Grade.Again);
    assert.ok(r.diff.some((p) => p.op === 'extra'));
  }
});

test('用了提示后写对，最高 Hard；提示最多两档', () => {
  const s = new DictationSession([item('deploy')]);
  assert.equal(s.hint(), 'd_____');
  assert.equal(s.hint(), 'd_p_o_');
  assert.equal(s.hint(), 'd_p_o_');
  assert.equal(s.currentHintLevel, 2);
  const r = s.submit('deploy', 100);
  assert.equal(r.outcome === 'correct' && r.grade, Grade.Hard);
  assert.equal(r.outcome === 'correct' && r.record?.hintLevel, 2);
});

test('「我不会」：评 Again，公布答案', () => {
  const s = new DictationSession([item('deploy')]);
  const r = s.skip(SLOW);
  assert.equal(r.outcome, 'wrong');
  assert.equal(r.outcome === 'wrong' && r.record?.skipped, true);
});

test('答错的词在组末重考一次，重考不记复习数据，汇总只算第一轮', () => {
  const s = new DictationSession([item('a1'), item('b2'), item('c3')]);
  s.skip(SLOW);
  s.next();
  s.submit('b2', SLOW);
  s.next();
  s.submit('x', SLOW);
  s.submit('x', SLOW);
  assert.deepEqual(s.progress, { index: 3, total: 3, retest: false });
  assert.equal(s.next()?.key, 'a1');
  assert.deepEqual(s.progress, { index: 1, total: 2, retest: true });
  const retest = s.submit('a1', SLOW);
  assert.equal(retest.outcome, 'correct');
  assert.equal(retest.outcome === 'correct' && retest.record, undefined);
  s.next();
  assert.equal(s.current?.key, 'c3');
  s.skip(SLOW);
  assert.equal(s.next(), undefined);
  assert.ok(s.finished);
  const sum = s.summary();
  assert.equal(sum.total, 3);
  assert.equal(sum.errors, 2);
  assert.equal(sum.passed, 1);
  assert.deepEqual(
    s.failedItems().map((i) => i.key),
    ['a1', 'c3'],
  );
});

test('英美拼写、连字符和空格都算对', () => {
  const s = new DictationSession([item('color', { variants: ['colour'] }), item('log in')]);
  assert.equal(s.submit('COLOUR', SLOW).outcome, 'correct');
  s.next();
  assert.equal(s.submit('log-in', SLOW).outcome, 'correct');
});

test('练习模式：照常判定，但不返回要写入的记录', () => {
  const s = new DictationSession([item('deploy')], { practice: true });
  const r = s.submit('deploy', SLOW);
  assert.equal(r.outcome === 'correct' && r.record, undefined);
  assert.equal(s.summary().total, 1);
});

test('中途退出：已答的保留，没答的不计，不进入重考', () => {
  const s = new DictationSession([item('a1'), item('b2'), item('c3')], {}, 0);
  s.skip(SLOW);
  s.next();
  s.stop(5000);
  assert.ok(s.finished);
  assert.equal(s.next(), undefined);
  const sum = s.summary();
  assert.equal(sum.total, 1);
  assert.equal(sum.durationMs, 5000);
});

test('作答日志：按年切分追加，坏行跳过', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codevocab-log-'));
  try {
    const log = new ReviewLog(path.join(dir, 'nested'));
    const t = new Date(2026, 11, 1).getTime();
    await Promise.all([
      log.append([t, 'deploy', 'listen', Grade.Good, 3000, 0, 'deploy']),
      log.append([t + 1, 'cache', 'read', Grade.Again, 9000, 1, 'cahce']),
    ]);
    await log.append([new Date(2027, 0, 1).getTime(), 'next', 'listen', Grade.Easy, 1000, 0, 'next']);
    const file = path.join(dir, 'nested', logFileName(t));
    await fs.appendFile(file, '{broken\n');
    const rows = await log.read(2026);
    assert.deepEqual(
      rows.map((r) => r[1]),
      ['deploy', 'cache'],
    );
    assert.equal((await log.read(2027)).length, 1);
    assert.deepEqual(await log.read(2020), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

// ---- 听音选义 ----

const CHOICES = { options: ['缓存', '部署', '队列', '栈'], answer: 1 };

test('选择题选对：评 Good（再快也不评 Easy），记下题型；选择题不接受键入答案和提示', () => {
  const s = new DictationSession([item('deploy', { choices: CHOICES })]);
  assert.equal(s.submit('deploy', 1).outcome, 'empty');
  assert.equal(s.hint(), '');
  const r = s.choose(1, 100);
  assert.equal(r.outcome === 'correct' && r.grade, Grade.Good);
  assert.equal(r.outcome === 'correct' && r.record?.mode, 'choice');
  assert.equal(s.choose(1, 100).outcome, 'empty');
});

test('选择题选错：直接评 Again，公布正确释义和选错的下标，组末重考时选项重新打乱', () => {
  const s = new DictationSession([item('deploy', { choices: CHOICES }), item('cache')], { random: () => 0 });
  const r = s.choose(2, SLOW);
  assert.equal(r.outcome, 'wrong');
  if (r.outcome !== 'wrong') return;
  assert.equal(r.expected, '部署');
  assert.equal(r.chosen, 2);
  assert.equal(r.record?.grade, Grade.Again);
  assert.equal(r.record?.wrongAnswer, '队列');
  s.next();
  s.submit('cache', SLOW);
  s.next();
  assert.equal(s.progress.retest, true);
  const retest = s.current!;
  assert.equal(retest.key, 'deploy');
  assert.notDeepEqual(retest.choices!.options, CHOICES.options);
  assert.equal(retest.choices!.options[retest.choices!.answer], '部署');
  // 重考选对不再记结果
  const again = s.choose(retest.choices!.answer, SLOW);
  assert.equal(again.outcome === 'correct' && again.record, undefined);
  assert.deepEqual(s.failedItems().map((i) => i.choices), [CHOICES]);
});

test('选择题跳过：评 Again，不带 chosen；越界的下标被忽略', () => {
  const s = new DictationSession([item('deploy', { choices: CHOICES })]);
  assert.equal(s.choose(9, 1).outcome, 'empty');
  assert.equal(s.choose(-1, 1).outcome, 'empty');
  const r = s.skip(SLOW);
  assert.equal(r.outcome === 'wrong' && r.chosen, undefined);
  assert.equal(r.outcome === 'wrong' && r.record?.skipped, true);
  assert.equal(r.outcome === 'wrong' && r.expected, '部署');
});

test('拼写题不接受选择', () => {
  const s = new DictationSession([item('deploy')]);
  assert.equal(s.choose(0, 1).outcome, 'empty');
  assert.equal(s.summary().results[0], undefined);
});
