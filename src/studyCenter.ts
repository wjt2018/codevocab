// 学习中心：编辑器标签页里的听写、结果页和今日概览。
// 全局只有一个实例，已打开时切过去。不开 retainContextWhenHidden：听写进度保存在插件端，
// 标签页切走再切回时网页会重建，重新拉取当前状态。见 ADR 0006。

import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { DailyTask, MORE_NEW_WORDS } from './dailyTask';
import { getStudyCenterHtml } from './studyCenterHtml';
import { maskAnswer } from './srs/grading';
import { ReviewLog, QuestionKind } from './srs/reviewLog';
import { DictationItem, DictationSession, SessionSummary, SubmitResult } from './srs/session';
import { Word, isDictationBook } from './wordbook';

/** 学习中心需要播放器提供的能力 */
export interface PlayerHooks {
  /** 听写开始时暂停后台播放 */
  suspend(): void;
  /** 听写结束后，如果之前在播放就恢复 */
  resume(): void;
  /** 状态栏上当前这个词，以及它所在的单词本 id */
  currentWord(): { word: Word; book: string } | undefined;
  /** 当前是否静音：静音时用「看中文写英文」 */
  muted(): boolean;
}

/** 网页 -> 插件 */
type FromPage =
  | { type: 'ready' }
  | { type: 'startDaily' }
  | { type: 'startCurrent' }
  | { type: 'submit'; answer: string; elapsedMs: number }
  | { type: 'hint' }
  | { type: 'skip'; elapsedMs: number }
  | { type: 'next' }
  | { type: 'exit' }
  | { type: 'rebuild' }
  | { type: 'overview' }
  | { type: 'moreNewWords' }
  /** 网页发现系统里没有英文语音，改成看中文写英文 */
  | { type: 'noVoice' }
  /** 用户手动切换题型 */
  | { type: 'setKind'; kind: 'listen' | 'read' };

type Screen = 'overview' | 'dictation' | 'result';

const BATCH_DEFAULT = 10;

export class StudyCenter implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private screen: Screen = 'overview';
  private session: DictationSession | undefined;
  private kind: QuestionKind = 'listen';
  /** 为什么是看中文写英文：发音面板静音、系统没有英文语音，或用户自己选的 */
  private kindReason: 'muted' | 'noVoice' | 'chosen' | null = null;
  /** 当前这道题最近一次的反馈，网页重建时要能恢复 */
  private feedback: SubmitResult | undefined;
  private hintText = '';
  /** 上一组的结果和答错的词（「重新编译」用） */
  private result: { summary: SessionSummary; failed: DictationItem[]; practice: boolean } | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly daily: DailyTask,
    private readonly log: ReviewLog,
    private readonly player: PlayerHooks,
  ) {
    // 今日任务变了（比如别的窗口听写了），概览上的数字跟着变
    this.disposables.push(daily.onDidChange(() => this.screen === 'overview' && this.postState()));
  }

  dispose() {
    this.endSession();
    this.panel?.dispose();
    this.disposables.forEach((d) => d.dispose());
  }

  // ---- 入口 ----

  /** 打开学习中心；正在听写时切回听写 */
  open() {
    if (!this.session && this.screen === 'dictation') {
      this.screen = 'overview';
    }
    this.show();
  }

  /** 听写今日任务里还没听写的词 */
  startDaily() {
    const reason = this.daily.unavailableReason();
    if (reason) {
      this.show();
      void vscode.window.showWarningMessage(`CodeVocab：${reason}`);
      return;
    }
    const items = this.daily.dictationItems(this.batchSize());
    if (!items.length) {
      this.screen = this.session ? this.screen : 'overview';
      this.show();
      void vscode.window.showInformationMessage('CodeVocab：今日任务都听写完了。可以在学习中心里再来几个新词。');
      return;
    }
    this.start(items, false);
  }

  /** 只听写状态栏上的这个词 */
  startCurrent() {
    const current = this.player.currentWord();
    if (!current) {
      void vscode.window.showWarningMessage('CodeVocab：当前没有单词。');
      return;
    }
    if (!isDictationBook(current.book)) {
      void vscode.window.showWarningMessage('CodeVocab：「程序员易读错词」只能播放，不能听写。');
      return;
    }
    this.start([this.daily.itemFor(current.word, current.book)], false);
  }

  // ---- 听写流程 ----

  private start(items: DictationItem[], practice: boolean) {
    this.endSession();
    this.player.suspend();
    this.session = new DictationSession(items, { practice });
    this.kind = this.player.muted() ? 'read' : 'listen';
    this.kindReason = this.player.muted() ? 'muted' : null;
    this.feedback = undefined;
    this.hintText = '';
    this.screen = 'dictation';
    this.show();
  }

  /** 结束当前这组（正常结束或中途退出），写回卡片，恢复后台播放。返回这一组有没有作答 */
  private endSession(): boolean {
    if (!this.session) {
      return false;
    }
    const session = this.session;
    this.session = undefined;
    session.stop();
    const summary = session.summary();
    if (summary.total > 0) {
      this.result = { summary, failed: session.failedItems(), practice: session.practice };
    }
    void this.daily.cards.flush().catch((e) => console.error('[CodeVocab] 保存复习卡片失败', e));
    this.player.resume();
    return summary.total > 0;
  }

  /** answer：这次提交的答案，跳过时为空 */
  private async onSubmitResult(r: SubmitResult, answer: string) {
    const item = this.session?.current;
    if (r.outcome === 'empty' || !item) {
      return;
    }
    this.feedback = r;
    const record = r.outcome === 'correct' || r.outcome === 'wrong' ? r.record : undefined;
    if (record) {
      const now = Date.now();
      await this.daily.recordAnswer(item, record.grade, now);
      void this.log
        .append([now, item.word, this.kind, record.grade, Math.round(record.elapsedMs), record.hintLevel, answer.trim()])
        .catch((e) => console.error('[CodeVocab] 写作答日志失败', e));
    }
    this.postState();
  }

  private next() {
    const session = this.session;
    if (!session) {
      return;
    }
    session.next();
    this.feedback = undefined;
    this.hintText = '';
    if (session.finished) {
      this.endSession();
      this.screen = 'result';
    }
    this.postState();
  }

  // ---- 网页 ----

  private show() {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      this.postState();
      return;
    }
    const panel = vscode.window.createWebviewPanel('codevocab.studyCenter', 'CodeVocab 学习中心', vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [],
    });
    panel.iconPath = vscode.Uri.joinPath(this.ctx.extensionUri, 'media', 'icon.svg');
    panel.webview.html = getStudyCenterHtml(randomBytes(16).toString('hex'));
    panel.webview.onDidReceiveMessage((m: FromPage) => this.onMessage(m), undefined, this.disposables);
    panel.onDidDispose(
      () => {
        this.panel = undefined;
        // 关掉标签页就结束这一组，已答的题保留
        this.endSession();
        this.screen = 'overview';
      },
      undefined,
      this.disposables,
    );
    this.panel = panel;
  }

  private onMessage(m: FromPage) {
    const session = this.session;
    switch (m.type) {
      case 'ready':
        this.postState();
        break;
      case 'startDaily':
        this.startDaily();
        break;
      case 'startCurrent':
        this.startCurrent();
        break;
      case 'submit':
        if (session) {
          void this.onSubmitResult(session.submit(m.answer, m.elapsedMs), m.answer);
        }
        break;
      case 'skip':
        if (session) {
          void this.onSubmitResult(session.skip(m.elapsedMs), '');
        }
        break;
      case 'hint':
        if (session && !session.isAnswered) {
          this.hintText = session.hint();
          this.postState();
        }
        break;
      case 'next':
        this.next();
        break;
      case 'exit':
        if (session) {
          // 这一组答过题就显示结果，一题没答就回概览（不显示上一组的结果）
          this.screen = this.endSession() ? 'result' : 'overview';
          this.postState();
        }
        break;
      case 'rebuild':
        if (this.result?.failed.length) {
          this.start(this.result.failed, true);
        }
        break;
      case 'overview':
        this.endSession();
        this.screen = 'overview';
        this.postState();
        break;
      case 'moreNewWords':
        void this.daily.moreNewWords(MORE_NEW_WORDS).then((added) => {
          if (!added) {
            void vscode.window.showInformationMessage('CodeVocab：这本单词本里没有还没学过的新词了。');
          }
          this.postState();
        });
        break;
      case 'noVoice':
        this.kind = 'read';
        this.kindReason = 'noVoice';
        this.postState();
        break;
      case 'setKind':
        this.kind = m.kind;
        this.kindReason = m.kind === 'read' ? 'chosen' : null;
        this.postState();
        break;
    }
  }

  /** 把当前画面需要的全部数据发给网页。网页重建后也靠它恢复 */
  private postState() {
    if (!this.panel) {
      return;
    }
    const cfg = vscode.workspace.getConfiguration('codevocab');
    const session = this.session;
    const item = session?.current;
    const counts = this.daily.counts();
    void this.panel.webview.postMessage({
      type: 'state',
      screen: this.screen,
      overview: {
        enabled: this.daily.enabled,
        reason: this.daily.unavailableReason() ?? null,
        date: this.daily.today()?.date ?? null,
        counts,
        remaining: counts.newTotal + counts.reviewTotal - counts.newDone - counts.reviewDone,
        batchSize: this.batchSize(),
        current: this.player.currentWord()?.word.word ?? null,
      },
      question:
        session && item
          ? {
              id: `${session.progress.retest ? 'r' : 'q'}${session.progress.index}:${item.key}`,
              ...session.progress,
              practice: session.practice,
              kind: this.kind,
              kindReason: this.kindReason,
              meaning: maskAnswer(item.meaning, [item.word, ...(item.variants ?? [])]),
              pos: item.pos ?? '',
              speak: item.speak || item.word,
              word: item.word,
              phonetic: item.phonetic ?? '',
              letters: item.word.length,
              hint: this.hintText,
              answered: session.isAnswered,
              feedback: this.feedback ?? null,
            }
          : null,
      result: this.result
        ? {
            practice: this.result.practice,
            failed: this.result.failed.length,
            ...this.result.summary,
          }
        : null,
      speech: {
        lang: cfg.get<string>('accent', 'en-US') === 'en-GB' ? 'en-GB' : 'en-US',
        rate: cfg.get<number>('rate', 0.9),
      },
    });
  }

  private batchSize(): number {
    const n = Math.floor(vscode.workspace.getConfiguration('codevocab').get<number>('dictation.batchSize', BATCH_DEFAULT));
    return Number.isFinite(n) && n > 0 ? Math.min(n, 50) : BATCH_DEFAULT;
  }
}
