// 学习中心：编辑器标签页里的听写、结果页和今日概览。
// 全局只有一个实例，已打开时切过去。不开 retainContextWhenHidden：听写进度保存在插件端，
// 标签页切走再切回时网页会重建，重新拉取当前状态。见 ADR 0006。

import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { DailyTask, MORE_NEW_WORDS } from './dailyTask';
import { getStudyCenterHtml } from './studyCenterHtml';
import { maskAnswer } from './srs/grading';
import { ReviewLog, QuestionKind } from './srs/reviewLog';
import { DEFAULT_REVIEW_QUERY, ReviewQuery, countByBook, parseReviewQuery, queryReviewRows } from './srs/reviewList';
import { DictationItem, DictationSession, SessionSummary, SubmitResult, itemMode } from './srs/session';
import { cardKey } from './srs/store';
import { RecordKind } from './srs/stats';
import { ACHIEVEMENTS } from './srs/achievements';
import { SharePeriod, shareMarkdown } from './srs/share';
import * as os from 'os';
import * as path from 'path';
import { Word, bookDisplayName } from './wordbook';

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
  /** 切到今日任务播放范围，从这个词开始播放 */
  playDailyWord(key: string): Promise<void>;
}

/** 网页 -> 插件 */
type FromPage =
  | { type: 'ready' }
  | { type: 'startDaily' }
  | { type: 'startCurrent' }
  | { type: 'submit'; answer: string; elapsedMs: number }
  /** 选择题选了第 index 个选项 */
  | { type: 'choose'; index: number; elapsedMs: number }
  | { type: 'hint' }
  | { type: 'skip'; elapsedMs: number }
  | { type: 'next' }
  | { type: 'exit' }
  | { type: 'rebuild' }
  | { type: 'overview' }
  | { type: 'moreNewWords' }
  /** 概览里点了今天某个词的播放按钮 */
  | { type: 'playWord'; key: string }
  | { type: 'regenerate' }
  | { type: 'dailySettings' }
  | { type: 'enableDaily' }
  /** 网页发现系统里没有英文语音，改成看中文写英文 */
  | { type: 'noVoice' }
  /** 用户手动切换题型 */
  | { type: 'setKind'; kind: 'listen' | 'read' }
  /** 结果页「返回」：回到开始听写前所在的画面 */
  | { type: 'back' }
  | { type: 'openReview' }
  | { type: 'openAchievements' }
  /** 分享卡片：打开、切换本周 / 本月、保存 PNG（网页用 canvas 画好传过来）、复制 Markdown */
  | { type: 'openShare' }
  | { type: 'sharePeriod'; period: SharePeriod }
  | { type: 'savePng'; dataUrl: string }
  | { type: 'copyMarkdown' }
  | { type: 'reviewQuery'; query: unknown }
  | { type: 'reviewMore' }
  /** 勾选或取消勾选几个词 */
  | { type: 'reviewSelect'; keys: string[]; on: boolean }
  /** 勾选或取消勾选当前筛选出来的全部词 */
  | { type: 'reviewSelectAll'; on: boolean }
  | { type: 'reviewDictate' }
  /** 复习列表里点了某个词：打开它的遗忘曲线 */
  | { type: 'openCurve'; key: string }
  | { type: 'closeCurve' }
  /** 曲线抽屉里的「听写这个词」 */
  | { type: 'curveDictate' };

type Screen = 'overview' | 'review' | 'achievements' | 'share' | 'dictation' | 'result';

/** 复习列表一次显示多少行，「显示更多」每次再加这么多 */
const REVIEW_PAGE = 200;

const BATCH_DEFAULT = 10;

export class StudyCenter implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private screen: Screen = 'overview';
  private session: DictationSession | undefined;
  /**
   * listen：听发音作答（听音写词、听音选义）；read：不出声，看文字作答（看中文写英文、看英文选中文）。
   * 一组里拼写题和选择题都跟着这个走
   */
  private kind: 'listen' | 'read' = 'listen';
  /** 为什么不出声：发音面板静音、系统没有英文语音，或用户自己选的 */
  private kindReason: 'muted' | 'noVoice' | 'chosen' | null = null;
  /** 当前这道题最近一次的反馈，网页重建时要能恢复 */
  private feedback: SubmitResult | undefined;
  private hintText = '';
  /** 上一组的结果和答错的词（「重新编译」用） */
  private result:
    | { summary: SessionSummary; failed: DictationItem[]; practice: boolean; records: RecordKind[]; unlocked: string[] }
    | undefined;
  /** 这一组里已经打破的纪录（每答一题都可能打破连对和最快纪录） */
  private sessionRecords = new Set<RecordKind>();
  /** 这一组里新解锁的成就 */
  private sessionUnlocked = new Set<string>();
  /** 听写结束后「返回」回到哪个画面 */
  private returnTo: 'overview' | 'review' = 'overview';
  private reviewQuery: ReviewQuery = DEFAULT_REVIEW_QUERY;
  private reviewLimit = REVIEW_PAGE;
  private readonly selected = new Set<string>();
  /** 复习列表上打开了哪个词的遗忘曲线 */
  private sharePeriod: SharePeriod = 'week';
  private curveKey: string | undefined;
  private curveData: ReturnType<DailyTask['wordCurve']> | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly daily: DailyTask,
    private readonly log: ReviewLog,
    private readonly player: PlayerHooks,
  ) {
    // 今日任务变了（比如别的窗口听写了），概览上的数字跟着变
    this.disposables.push(
      daily.onDidChange(() => (this.screen === 'overview' || this.screen === 'review') && this.postState()),
      // 听过单词打卡也可能解锁成就，成就页开着时刷新
      daily.onDidUnlock(() => this.screen === 'achievements' && this.postState()),
    );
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
      this.screen = this.returnTo;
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
    this.start(items, false, 'overview');
  }

  /** 只听写状态栏上的这个词 */
  startCurrent() {
    const current = this.player.currentWord();
    if (!current) {
      void vscode.window.showWarningMessage('CodeVocab：当前没有单词。');
      return;
    }
    this.start([this.daily.itemFor(current.word, current.book)], false, this.screen === 'review' ? 'review' : 'overview');
  }

  // ---- 听写流程 ----

  /** 打开复习列表 */
  openReview() {
    this.endSession();
    this.screen = 'review';
    this.show();
  }

  /** 正在听写：这时解锁的成就在结果页里显示，不另外弹通知 */
  get isDictating(): boolean {
    return !!this.session;
  }

  /** 打开成就页 */
  openAchievements() {
    this.endSession();
    this.screen = 'achievements';
    this.show();
  }

  /** 在复习列表上打开一个词的遗忘曲线；不传时用状态栏上的当前单词 */
  showCurve(key?: string) {
    if (key === undefined) {
      const current = this.player.currentWord();
      if (!current) {
        void vscode.window.showWarningMessage('CodeVocab：当前没有单词。');
        return;
      }
      key = cardKey(current.word.word);
    }
    if (!this.daily.cards.get(key)?.reps) {
      void vscode.window.showInformationMessage(`CodeVocab：还没听写过 ${key}，听写一次后才有遗忘曲线。`);
      return;
    }
    this.curveKey = key;
    this.openReview();
    void this.refreshCurve();
  }

  /** 重新算当前打开的遗忘曲线（听写过这个词后曲线会变） */
  private async refreshCurve() {
    const key = this.curveKey;
    let data: StudyCenter['curveData'];
    if (key) {
      try {
        const logs = (await this.log.readAll()).filter((row) => cardKey(row[1]) === key);
        data = this.daily.wordCurve(key, logs);
      } catch (e) {
        console.error('[CodeVocab] 读作答日志失败', e);
        data = this.daily.wordCurve(key, []);
      }
    }
    // 读日志期间又换了词，以后来的为准
    if (key !== this.curveKey) {
      return;
    }
    this.curveData = data;
    if (!data) {
      this.curveKey = undefined;
    }
    this.postState();
  }

  /** 听写复习列表里勾选的词，按列表当前的排序出题 */
  private dictateSelected() {
    const order = queryReviewRows(this.daily.reviewRows(), this.reviewQuery)
      .map((row) => row.key)
      .filter((key) => this.selected.has(key));
    // 勾选后又改了筛选条件，有些勾选的词不在当前列表里：排在后面
    const inOrder = new Set(order);
    const keys = [...order, ...[...this.selected].filter((key) => !inOrder.has(key))];
    const items = this.daily.itemsForKeys(keys);
    if (!items.length) {
      void vscode.window.showWarningMessage('CodeVocab：选中的词在单词本里都找不到了（可能是自定义单词本文件被移动或删除）。');
      return;
    }
    if (items.length < keys.length) {
      void vscode.window.showWarningMessage(
        `CodeVocab：有 ${keys.length - items.length} 个词在单词本里找不到了（可能是自定义单词本文件被移动或删除），已跳过。`,
      );
    }
    this.selected.clear();
    this.start(items, false, 'review');
  }

  private start(items: DictationItem[], practice: boolean, returnTo = this.returnTo) {
    this.endSession();
    this.returnTo = returnTo;
    this.player.suspend();
    this.session = new DictationSession(items, { practice });
    this.sessionRecords = new Set();
    this.sessionUnlocked = new Set();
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
      const result = {
        summary,
        failed: session.failedItems(),
        practice: session.practice,
        records: [...this.sessionRecords],
        unlocked: [...this.sessionUnlocked],
      };
      this.result = result;
      if (!session.practice) {
        // 单组正确率纪录和一组相关的成就要等一组结束才知道，算完再刷新结果页
        void this.daily
          .recordSession(summary)
          .then((change) => {
            result.records.push(...change.broken.filter((k) => !result.records.includes(k)));
            result.unlocked.push(...change.unlocked.filter((k) => !result.unlocked.includes(k)));
            this.postState();
          })
          .catch((e) => console.error('[CodeVocab] 保存统计失败', e));
      }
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
      const prev = await this.daily.recordAnswer(item, record.grade, now);
      try {
        const records = this.sessionRecords;
        const unlocked = this.sessionUnlocked;
        const change = await this.daily.recordStats(item, record.grade, record.elapsedMs, prev, now);
        change.broken.forEach((k) => records.add(k));
        change.unlocked.forEach((k) => unlocked.add(k));
      } catch (e) {
        console.error('[CodeVocab] 保存统计失败', e);
      }
      void this.log
        .append([now, item.word, this.logKind(item), record.grade, Math.round(record.elapsedMs), record.hintLevel, answer.trim()])
        .catch((e) => console.error('[CodeVocab] 写作答日志失败', e));
    }
    this.postState();
  }

  /** 作答日志里的题型 */
  private logKind(item: DictationItem): QuestionKind {
    if (itemMode(item) === 'pronounce') {
      return 'pronounce';
    }
    if (itemMode(item) === 'choice') {
      return this.kind === 'listen' ? 'choice' : 'wordChoice';
    }
    return this.kind;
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
      case 'choose':
        if (session) {
          const option = session.current?.choices?.options[m.index] ?? '';
          void this.onSubmitResult(session.choose(m.index, m.elapsedMs), option);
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
          // 这一组答过题就显示结果，一题没答就回到开始前的画面（不显示上一组的结果）
          this.screen = this.endSession() ? 'result' : this.returnTo;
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
        this.curveKey = undefined;
        this.screen = 'overview';
        this.postState();
        break;
      case 'back':
        this.endSession();
        this.screen = this.returnTo;
        this.postState();
        if (this.screen === 'review' && this.curveKey) {
          void this.refreshCurve();
        }
        break;
      case 'openAchievements':
        this.openAchievements();
        break;
      case 'openShare':
        this.endSession();
        this.screen = 'share';
        this.postState();
        break;
      case 'sharePeriod':
        // 网页已经自己切过去了（两份数据都发过去了），这里只记下来给保存、复制用，不用重发
        this.sharePeriod = m.period === 'month' ? 'month' : 'week';
        break;
      case 'savePng':
        void this.savePng(m.dataUrl);
        break;
      case 'copyMarkdown':
        void vscode.env.clipboard.writeText(shareMarkdown(this.daily.shareSummary(this.sharePeriod))).then(() =>
          vscode.window.showInformationMessage('CodeVocab：成绩卡的 Markdown 已复制，可以直接粘贴到聊天、issue 或周报里。'),
        );
        break;
      case 'openReview':
        this.openReview();
        break;
      case 'reviewQuery':
        this.reviewQuery = parseReviewQuery(m.query);
        this.reviewLimit = REVIEW_PAGE;
        this.postState();
        break;
      case 'reviewMore':
        this.reviewLimit += REVIEW_PAGE;
        this.postState();
        break;
      case 'reviewSelect':
        for (const key of Array.isArray(m.keys) ? m.keys.filter((k) => typeof k === 'string') : []) {
          if (m.on) {
            this.selected.add(key);
          } else {
            this.selected.delete(key);
          }
        }
        this.postState();
        break;
      case 'reviewSelectAll':
        if (m.on) {
          queryReviewRows(this.daily.reviewRows(), this.reviewQuery).forEach((row) => this.selected.add(row.key));
        } else {
          this.selected.clear();
        }
        this.postState();
        break;
      case 'reviewDictate':
        this.dictateSelected();
        break;
      case 'openCurve':
        if (typeof m.key === 'string') {
          this.showCurve(m.key);
        }
        break;
      case 'closeCurve':
        this.curveKey = undefined;
        this.curveData = undefined;
        this.postState();
        break;
      case 'curveDictate':
        if (this.curveKey) {
          const items = this.daily.itemsForKeys([this.curveKey]);
          if (items.length) {
            this.start(items, false, 'review');
          } else {
            void vscode.window.showWarningMessage('CodeVocab：这个词在单词本里找不到了（可能是自定义单词本文件被移动或删除）。');
          }
        }
        break;
      case 'playWord':
        if (typeof m.key === 'string') {
          void this.player.playDailyWord(m.key);
        }
        break;
      case 'regenerate':
        // 命令里有确认对话框；重新生成后今日任务会通知概览刷新
        void vscode.commands.executeCommand('codevocab.regenerateDaily');
        break;
      case 'dailySettings':
        void vscode.commands.executeCommand('workbench.action.openSettings', 'codevocab.daily');
        break;
      case 'enableDaily':
        void vscode.commands.executeCommand('codevocab.enableDaily');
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
        cardCount: this.daily.cards.size,
        words: this.screen === 'overview' ? this.daily.todayWords() : [],
        forecast: this.screen === 'overview' ? this.daily.forecast() : [],
      },
      review: this.screen === 'review' ? this.reviewState() : null,
      stats: ['overview', 'result', 'achievements', 'share'].includes(this.screen) ? this.daily.statsView() : null,
      achievements: ACHIEVEMENTS,
      // 本周、本月一起发，网页里切换不用等扩展进程
      share:
        this.screen === 'share'
          ? { period: this.sharePeriod, week: this.daily.shareSummary('week'), month: this.daily.shareSummary('month') }
          : null,
      curve: this.screen === 'review' && this.curveKey && this.curveData?.key === this.curveKey ? this.curveData : null,
      returnTo: this.returnTo,
      question:
        session && item
          ? {
              id: `${session.progress.retest ? 'r' : 'q'}${session.progress.index}:${item.key}`,
              ...session.progress,
              practice: session.practice,
              kind: this.kind,
              kindReason: this.kindReason,
              mode: itemMode(item),
              // 听音选义的释义就是答案，放在选项里，题干不显示；选正确读音的题干显示单词和释义
              meaning: itemMode(item) === 'choice' ? '' : maskAnswer(item.meaning, itemMode(item) === 'pronounce' ? [] : [item.word, ...(item.variants ?? [])]),
              options:
                itemMode(item) === 'pronounce'
                  ? item.choices?.options ?? null
                  : item.choices?.options.map((o) => maskAnswer(o, [item.word, ...(item.variants ?? [])])) ?? null,
              answerIndex: item.choices && session.isAnswered ? item.choices.answer : null,
              note: session.isAnswered ? item.note ?? '' : '',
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
            records: this.result.records,
            unlocked: this.result.unlocked,
            ...this.result.summary,
          }
        : null,
      speech: {
        lang: cfg.get<string>('accent', 'en-US') === 'en-GB' ? 'en-GB' : 'en-US',
        rate: cfg.get<number>('rate', 0.9),
      },
    });
  }

  /** 把网页画好的成绩卡存成 PNG */
  private async savePng(dataUrl: unknown) {
    const m = typeof dataUrl === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
    if (!m) {
      return;
    }
    const today = this.daily.todayKey();
    const target = await vscode.window.showSaveDialog({
      title: '保存成绩卡',
      defaultUri: vscode.Uri.file(path.join(os.homedir(), `codevocab-${this.sharePeriod}-${today}.png`)),
      filters: { 图片: ['png'] },
      saveLabel: '保存',
    });
    if (!target) {
      return;
    }
    try {
      await vscode.workspace.fs.writeFile(target, Buffer.from(m[1], 'base64'));
    } catch (e) {
      void vscode.window.showErrorMessage(`CodeVocab：保存失败：${(e as Error).message}`);
      return;
    }
    const choice = await vscode.window.showInformationMessage('CodeVocab：成绩卡已保存。', '打开所在文件夹');
    if (choice) {
      void vscode.commands.executeCommand('revealFileInOS', target);
    }
  }

  /** 复习列表画面的数据：筛选后的前 reviewLimit 行，以及筛选用的统计 */
  private reviewState() {
    const now = Date.now();
    const all = this.daily.reviewRows(now);
    // 已经没有卡片的词（比如别的窗口导入覆盖了）不再算作勾选
    const existing = new Set(all.map((row) => row.key));
    [...this.selected].filter((key) => !existing.has(key)).forEach((key) => this.selected.delete(key));
    const rows = queryReviewRows(all, this.reviewQuery);
    return {
      now,
      query: this.reviewQuery,
      total: all.length,
      dueCount: all.filter((row) => row.isDue).length,
      matched: rows.length,
      selectedCount: this.selected.size,
      selectedMatched: rows.filter((row) => this.selected.has(row.key)).length,
      books: countByBook(all).map((b) => ({ ...b, name: bookDisplayName(b.book) })),
      rows: rows.slice(0, this.reviewLimit).map((row) => ({
        ...row,
        bookName: bookDisplayName(row.book),
        selected: this.selected.has(row.key),
      })),
    };
  }

  private batchSize(): number {
    const n = Math.floor(vscode.workspace.getConfiguration('codevocab').get<number>('dictation.batchSize', BATCH_DEFAULT));
    return Number.isFinite(n) && n > 0 ? Math.min(n, 50) : BATCH_DEFAULT;
  }
}
