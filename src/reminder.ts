// 复习提醒：每天第一次有到期复习时弹一个通知，一天只弹一次。
// 规则见 docs/design/0.4-daily-dictation.md「界面与交互 · 入口」。

import * as vscode from 'vscode';
import { DailyTask } from './dailyTask';
import { ReminderInput, shouldRemind } from './srs/daily';

/** globalState 里记上次提醒的日期（今日计划的 date），多个窗口共用，不随 Settings Sync 同步 */
export const REMINDER_KEY = 'codevocab.reminder.lastDate';

/** 插件激活后等一会儿再提醒，不和启动时的其他通知挤在一起 */
const STARTUP_DELAY_MS = 5000;

export class ReviewReminder implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  private showing = false;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly daily: DailyTask,
    private readonly startDictation: () => void,
  ) {
    this.timer = setTimeout(() => this.check(), STARTUP_DELAY_MS);
    this.disposables.push(
      // 过了切日时刻换了新的一天，或者别的窗口听写过
      daily.onDidChange(() => this.check()),
      // 只在正在用的窗口里提醒；开着几个窗口时，先切到的那个提醒
      vscode.window.onDidChangeWindowState((s) => s.focused && this.check()),
    );
  }

  dispose() {
    clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
  }

  private check() {
    if (this.showing || !vscode.window.state.focused) {
      return;
    }
    const plan = this.daily.today();
    const c = this.daily.counts();
    const input: ReminderInput = {
      enabled: vscode.workspace.getConfiguration('codevocab').get<boolean>('review.reminder', true),
      planDate: plan?.date,
      lastDate: this.ctx.globalState.get<string>(REMINDER_KEY),
      reviewsLeft: c.reviewTotal - c.reviewDone,
    };
    if (!plan || !shouldRemind(input)) {
      return;
    }
    // 先记下来再弹，别的窗口不会再弹一次
    void this.ctx.globalState.update(REMINDER_KEY, plan.date);
    void this.show(input.reviewsLeft, c.newTotal - c.newDone);
  }

  private async show(reviewsLeft: number, newLeft: number) {
    this.showing = true;
    try {
      const choice = await vscode.window.showInformationMessage(
        `CodeVocab：今天有 ${reviewsLeft} 个词到期要复习` + (newLeft > 0 ? `，还有 ${newLeft} 个新词。` : '。'),
        '开始听写',
        '不再提醒',
      );
      if (choice === '开始听写') {
        this.startDictation();
      } else if (choice === '不再提醒') {
        await vscode.workspace
          .getConfiguration('codevocab')
          .update('review.reminder', false, vscode.ConfigurationTarget.Global);
        void vscode.window.showInformationMessage('CodeVocab：已关闭复习提醒。以后想打开，在设置里搜索 codevocab.review.reminder。');
      }
    } finally {
      this.showing = false;
    }
  }
}
