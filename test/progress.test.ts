import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as path from 'path';
import { builtinProgressKey, fileProgressKey, planProgressMigration } from '../src/progress';

const EXT_ROOT = path.resolve('/home/me/.vscode/extensions');
const installDir = (version: string) => path.join(EXT_ROOT, `miaoo.codevocab-${version}`);
const oldKey = (version: string, book: string) => fileProgressKey(path.join(installDir(version), 'wordbooks', `${book}.json`));

function plan(state: Record<string, unknown>, current = installDir('0.4.0')) {
  return planProgressMigration(Object.keys(state), (k) => state[k], ['cet4', 'cet6'], current);
}

test('优先迁移当前安装目录的进度', () => {
  const state = { [oldKey('0.3.0', 'cet4')]: 10, [oldKey('0.4.0', 'cet4')]: 20 };
  const result = plan(state);
  assert.deepEqual(result.set, { [builtinProgressKey('cet4')]: 20 });
  assert.deepEqual(new Set(result.remove), new Set(Object.keys(state)));
});

test('没有当前目录的进度时，取版本号最高的（按数字比较）', () => {
  const state = { [oldKey('0.2.9', 'cet6')]: 1, [oldKey('0.10.0', 'cet6')]: 2, [oldKey('0.3.0', 'cet6')]: 3 };
  assert.deepEqual(plan(state).set, { [builtinProgressKey('cet6')]: 2 });
});

test('新 key 已有值时不覆盖，但仍删除旧 key', () => {
  const state = { [builtinProgressKey('cet4')]: 99, [oldKey('0.3.0', 'cet4')]: 10 };
  const result = plan(state);
  assert.deepEqual(result.set, {});
  assert.deepEqual(result.remove, [oldKey('0.3.0', 'cet4')]);
});

test('不动自定义单词本、未知词库和非插件目录的 key', () => {
  const state = {
    [fileProgressKey(path.resolve('/home/me/words/my.json'))]: 5,
    [fileProgressKey(path.resolve('/home/me/wordbooks/cet4.json'))]: 6,
    [oldKey('0.3.0', 'unknown')]: 7,
    'codevocab.visible': true,
  };
  assert.deepEqual(plan(state), { set: {}, remove: [] });
});

test('旧值不是有效数字时不写新 key', () => {
  const state = { [oldKey('0.3.0', 'cet4')]: 'bad', [oldKey('0.2.0', 'cet4')]: -1 };
  const result = plan(state);
  assert.deepEqual(result.set, {});
  assert.equal(result.remove.length, 2);
});
