// 「导出学习记录」「导入学习记录」两个命令：选文件、确认、提示结果。
// 格式和合并规则在 srs/backup.ts 里。

import * as vscode from 'vscode';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DailyTask } from './dailyTask';
import { buildBackup, newLogRows, parseBackup, planCardImport } from './srs/backup';
import { ReviewLog } from './srs/reviewLog';
import { mergeStats } from './srs/stats';

export async function exportStudyData(ctx: vscode.ExtensionContext, daily: DailyTask, log: ReviewLog): Promise<void> {
  // 先写回本窗口的改动，再读一遍存储，把别的窗口刚写入的也带上
  await daily.cards.flush();
  daily.cards.reload();
  const cards = new Map(daily.cards.entries());
  const logs = await log.readAll();
  const stats = daily.stats.read();
  if (!cards.size && !logs.length) {
    void vscode.window.showInformationMessage('CodeVocab：还没有学习记录可以导出。听写过的词才会有记录。');
    return;
  }

  const now = Date.now();
  const target = await vscode.window.showSaveDialog({
    title: '导出 CodeVocab 学习记录',
    defaultUri: vscode.Uri.file(path.join(os.homedir(), `codevocab-backup-${localDate(now)}.json`)),
    filters: { 'CodeVocab 学习记录': ['json'] },
    saveLabel: '导出',
  });
  if (!target) {
    return;
  }
  const version = String((ctx.extension.packageJSON as { version?: string }).version ?? '');
  try {
    await fs.writeFile(target.fsPath, JSON.stringify(buildBackup(cards, logs, now, version, stats)), 'utf8');
  } catch (e) {
    void vscode.window.showErrorMessage(`CodeVocab：导出失败：${(e as Error).message}`);
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    `CodeVocab：已导出 ${cards.size} 个词的复习记录和 ${logs.length} 条作答记录。`,
    '打开所在文件夹',
  );
  if (choice) {
    void vscode.commands.executeCommand('revealFileInOS', target);
  }
}

export async function importStudyData(daily: DailyTask, log: ReviewLog): Promise<void> {
  const picked = await vscode.window.showOpenDialog({
    title: '导入 CodeVocab 学习记录',
    filters: { 'CodeVocab 学习记录': ['json'] },
    canSelectMany: false,
    openLabel: '导入',
  });
  const file = picked?.[0];
  if (!file) {
    return;
  }

  let backup: ReturnType<typeof parseBackup>;
  try {
    backup = parseBackup(await fs.readFile(file.fsPath, 'utf8'));
  } catch (e) {
    void vscode.window.showErrorMessage(`CodeVocab：无法导入 ${path.basename(file.fsPath)}：${(e as Error).message}`);
    return;
  }

  await daily.cards.flush();
  daily.cards.reload();
  const plan = planCardImport(new Map(daily.cards.entries()), backup.cards);
  const logs = newLogRows(await log.readAll(), backup.logs);
  const skipped = backup.invalidCards + backup.invalidLogs;
  const current = daily.stats.read();
  const statsChanged = !!backup.stats && JSON.stringify(mergeStats(current, backup.stats)) !== JSON.stringify(current);

  if (!plan.changes.size && !logs.length && !statsChanged) {
    void vscode.window.showInformationMessage(
      'CodeVocab：没有需要导入的内容，文件里的记录这里都已经有了（或者这里的更新）。' +
        (skipped ? `另有 ${skipped} 条记录格式不对，已跳过。` : ''),
    );
    return;
  }

  const lines = [
    `复习记录：新增 ${plan.added} 个词，更新 ${plan.updated} 个词` + (plan.kept ? `，${plan.kept} 个词保留这里较新的记录` : ''),
    `作答记录：新增 ${logs.length} 条`,
  ];
  if (statsChanged) {
    lines.push('打卡和个人纪录：按天合并，纪录保留较好的');
  }
  if (skipped) {
    lines.push(`有 ${skipped} 条记录格式不对，会跳过`);
  }
  lines.push('', '同一个词两边都有时，保留上次听写时间较新的那条。');
  const exported = backup.exportedAt ? new Date(backup.exportedAt) : undefined;
  const when = exported && !isNaN(exported.getTime()) ? `（导出于 ${exported.toLocaleString()}）` : '';
  const ok = await vscode.window.showInformationMessage(
    `导入学习记录${when}`,
    { modal: true, detail: lines.join('\n') },
    '导入',
  );
  if (ok !== '导入') {
    return;
  }

  try {
    for (const [word, card] of plan.changes) {
      daily.cards.set(word, card);
    }
    await daily.cards.flush();
    await log.appendMany(logs);
    if (backup.stats) {
      const imported = backup.stats;
      await daily.stats.update(daily.todayKey(), (s) => ({ stats: mergeStats(s, imported), result: null }));
    }
  } catch (e) {
    void vscode.window.showErrorMessage(`CodeVocab：导入时出错：${(e as Error).message}`);
    return;
  }
  daily.refresh();
  void vscode.window.showInformationMessage(
    `CodeVocab：已导入 ${plan.changes.size} 个词的复习记录和 ${logs.length} 条作答记录。` +
      '导入后到期的词明天会进入今日任务；想现在就复习，可以在今日任务里选「重新生成今日任务」，或在复习列表里勾选听写。',
  );
}

function localDate(time: number): string {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
