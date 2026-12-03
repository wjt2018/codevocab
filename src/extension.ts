import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { getWebviewHtml } from './webview';
import { builtinProgressKey, fileProgressKey, planProgressMigration } from './progress';
import { DailyTask, MORE_NEW_WORDS } from './dailyTask';
import { WordbookLibrary } from './library';
import { ReviewReminder } from './reminder';
import { StudyCenter } from './studyCenter';
import { ReviewLog } from './srs/reviewLog';
import { exportStudyData, importStudyData } from './backupCommands';
import { DAILY_KEY } from './srs/daily';
import { CARDS_KEY, cardKey } from './srs/store';
import { STATS_KEY } from './srs/stats';
import { achievementName } from './srs/achievements';
import { BUILTIN_BOOKS, DEFAULT_BOOK, Word, customBookId, formatPhonetic, normalizeBuiltinBook } from './wordbook';

/** Webview -> 插件 的消息 */
type FromWebview =
  | { type: 'ready' }
  | { type: 'done'; id: number }
  | { type: 'error'; id: number; error: string }
  | { type: 'unlocked' }
  | { type: 'disposed' }
  /** 面板输入框：序号、百分比或单词 */
  | { type: 'jump'; value: string }
  /** 面板进度条：单词下标（从 0 开始） */
  | { type: 'jumpIndex'; index: number }
  /** 面板「搜索…」按钮 */
  | { type: 'goTo' }
  /** 面板控制按钮 */
  | {
      type: 'control';
      action: 'togglePlay' | 'toggleVisible' | 'toggleMute' | 'toggleAccent' | 'next' | 'previous' | 'dictation' | 'curve';
    }
  /** 面板单词本下拉框：切换内置单词本 */
  | { type: 'selectBook'; book: string }
  /** 面板单词本下拉框：从文件导入 */
  | { type: 'importBook' }
  /** 面板播放范围切换：今日任务 / 整本单词本 */
  | { type: 'playMode'; mode: PlayMode }
  /** 每日任务关闭时，面板上的「开启每日任务」按钮 */
  | { type: 'enableDaily' };

/** 播放范围：今日任务，或整本单词本（0.3.0 的行为） */
type PlayMode = 'daily' | 'book';

/** 播放范围的偏好 */
const PLAY_MODE_KEY = 'codevocab.playMode';
/** 今日任务的播放进度：{ date, index }，换一天从头开始 */
const DAILY_INDEX_KEY = 'codevocab.dailyIndex';
/** 自定义单词本 id → 文件路径。卡片里只记 id，复习时要靠它找回文件 */
const CUSTOM_BOOKS_KEY = 'codevocab.customBooks';
/** 是否已经向老用户介绍过每日任务 */
const DAILY_INTRO_KEY = 'codevocab.dailyIntroShown';
const VIEW_ID = 'codevocab.player';
/** 一个单词如果 30 秒还没读完，就认为卡住了，直接跳到下一个 */
const WATCHDOG_MS = 30_000;

/** 停用时要把还没写回的卡片存好 */
let activeDaily: DailyTask | undefined;

export async function activate(context: vscode.ExtensionContext) {
  // 要在写入任何新 key 之前判断
  const oldUser = isOldUser(context);
  await migrateProgressKeys(context);
  // 卡片和今日计划随 Settings Sync 同步；播放进度、自定义单词本路径和设备有关，不同步
  context.globalState.setKeysForSync([CARDS_KEY, DAILY_KEY, STATS_KEY]);

  const library = new WordbookLibrary(
    context.extensionPath,
    (id) => context.globalState.get<Record<string, string>>(CUSTOM_BOOKS_KEY, {})[id],
  );
  const daily = new DailyTask(context, library, () => currentBookId(vscode.workspace.getConfiguration('codevocab')));
  activeDaily = daily;
  const player = new Player(context, library, daily);
  const reviewLog = new ReviewLog(context.globalStorageUri.fsPath);
  // 0.6.0 新增的统计：第一次启动时用作答日志补出以前的
  void daily.backfillStats(() => reviewLog.readAll()).catch((e) => console.error('[CodeVocab] 补统计数据失败', e));
  const studyCenter = new StudyCenter(context, daily, reviewLog, {
    suspend: () => player.suspend(),
    resume: () => player.resume(),
    currentWord: () => player.currentWord(),
    muted: () => player.isMuted,
    playDailyWord: (key) => player.playDailyWord(key, true),
  });
  /** 开始听写：每日任务可用时听写今日任务，否则听写当前单词 */
  const startDictation = () =>
    daily.unavailableReason() ? studyCenter.startCurrent() : studyCenter.startDaily();
  context.subscriptions.push(
    daily,
    player,
    studyCenter,
    new ReviewReminder(context, daily, startDictation),
    daily.onDidUnlock((ids) => {
      if (studyCenter.isDictating) {
        return;
      }
      const names = ids.map(achievementName).join('、');
      void vscode.window.showInformationMessage(`🏆 CodeVocab 解锁成就：${names}`, '查看成就').then((choice) => {
        if (choice) {
          studyCenter.openAchievements();
        }
      });
    }),
    vscode.commands.registerCommand('codevocab.startDictation', startDictation),
    vscode.commands.registerCommand('codevocab.dictateCurrent', () => studyCenter.startCurrent()),
    vscode.commands.registerCommand('codevocab.openStudyCenter', () => studyCenter.open()),
    vscode.commands.registerCommand('codevocab.openReviewList', () => studyCenter.openReview()),
    vscode.commands.registerCommand('codevocab.showCurve', () => studyCenter.showCurve()),
    vscode.commands.registerCommand('codevocab.exportData', () => exportStudyData(context, daily, reviewLog)),
    vscode.commands.registerCommand('codevocab.importData', () => importStudyData(daily, reviewLog)),
    vscode.window.registerWebviewViewProvider(VIEW_ID, player.view, {
      // 面板被收起时保留网页，否则一收起就停止发音
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('codevocab.togglePlay', () => player.togglePlay()),
    vscode.commands.registerCommand('codevocab.toggleVisible', () => player.toggleVisible()),
    vscode.commands.registerCommand('codevocab.next', () => player.move(1)),
    vscode.commands.registerCommand('codevocab.previous', () => player.move(-1)),
    vscode.commands.registerCommand('codevocab.selectWordbook', () => player.selectWordbook()),
    vscode.commands.registerCommand('codevocab.goTo', () => player.goTo()),
    vscode.commands.registerCommand('codevocab.toggleMute', () => player.toggleMute()),
    vscode.commands.registerCommand('codevocab.toggleDaily', () => toggleDaily()),
    vscode.commands.registerCommand('codevocab.enableDaily', () => setDailyEnabled(true)),
    vscode.commands.registerCommand('codevocab.showDaily', () => player.showDaily()),
    vscode.commands.registerCommand('codevocab.togglePlayMode', () => player.togglePlayMode()),
    vscode.commands.registerCommand('codevocab.moreNewWords', () => player.moreNewWords()),
    vscode.commands.registerCommand('codevocab.regenerateDaily', () => player.regenerateDaily()),
  );
  void introduceDaily(context, oldUser, player);
}

export function deactivate() {
  return activeDaily?.cards.flush();
}

// ---------------------------------------------------------------------------
// 发音面板（Webview）：只负责出声，播放进度由 Player 控制
// ---------------------------------------------------------------------------

class PlayerView implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private ready = false;
  private readyWaiters: (() => void)[] = [];

  constructor(private readonly onMessage: (m: FromWebview) => void) {}

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    this.ready = false;
    view.webview.options = { enableScripts: true };
    view.webview.html = getWebviewHtml(randomBytes(16).toString('hex'));
    view.webview.onDidReceiveMessage((m: FromWebview) => {
      if (m.type === 'ready') {
        this.ready = true;
        this.readyWaiters.splice(0).forEach((resolve) => resolve());
      }
      this.onMessage(m);
    });
    view.onDidDispose(() => {
      this.view = undefined;
      this.ready = false;
      this.onMessage({ type: 'disposed' });
    });
  }

  /** 确保发音面板已经加载。第一次使用时需要把面板打开一次，之后可以收起。 */
  async ensureReady(): Promise<boolean> {
    if (this.ready) {
      return true;
    }
    const waiting = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 8000);
      this.readyWaiters.push(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
    if (!this.view) {
      await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
      // 把光标还给编辑器，不打断写代码
      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
    }
    return waiting;
  }

  post(message: unknown) {
    void this.view?.webview.postMessage(message);
  }
}

// ---------------------------------------------------------------------------
// 播放器：单词本、进度、状态栏、快捷键逻辑
// ---------------------------------------------------------------------------

class Player implements vscode.Disposable {
  readonly view: PlayerView;
  private readonly status: vscode.StatusBarItem;
  /** 状态栏任务项：今日任务完成了多少 */
  private readonly taskStatus: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];

  /** 当前播放的单词：今日任务的播放列表，或整本单词本 */
  private words: Word[] = [];
  private index = 0;
  /** 当前实际的播放来源。偏好是今日任务，但今日任务为空时会退回整本单词本 */
  private source: PlayMode = 'book';
  /** 用户选的播放范围 */
  private mode: PlayMode;
  /** 整本单词本及其播放进度 */
  private bookWords: Word[] = [];
  private bookIndex = 0;
  private progressKey = '';
  private playing = false;
  private visible: boolean;
  private muted: boolean;
  /** 听写时暂停了播放，听写结束后要恢复 */
  private suspended = false;
  /** 每次朗读的编号，用来丢弃过期的“读完了”消息 */
  private speakId = 0;
  private nextTimer?: NodeJS.Timeout;
  private watchdog?: NodeJS.Timeout;

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly library: WordbookLibrary,
    private readonly daily: DailyTask,
  ) {
    this.view = new PlayerView((m) => this.onMessage(m));
    this.status = vscode.window.createStatusBarItem('codevocab.status', vscode.StatusBarAlignment.Left, 0);
    this.status.name = 'CodeVocab';
    this.status.command = 'codevocab.togglePlay';
    // 优先级比单词低一点，紧跟在单词右边
    this.taskStatus = vscode.window.createStatusBarItem('codevocab.daily', vscode.StatusBarAlignment.Left, -1);
    this.taskStatus.name = 'CodeVocab 今日任务';
    this.visible = ctx.globalState.get('codevocab.visible', true);
    this.muted = ctx.globalState.get('codevocab.muted', false);
    this.mode = ctx.globalState.get<PlayMode>(PLAY_MODE_KEY, 'daily') === 'book' ? 'book' : 'daily';

    this.disposables.push(
      this.status,
      this.taskStatus,
      daily.onDidChange(() => this.onDailyChange()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('codevocab.wordbookPath') || e.affectsConfiguration('codevocab.builtinWordbook')) {
          this.pause();
          this.load();
        } else if (e.affectsConfiguration('codevocab.accent') && this.playing && !this.muted) {
          // 换了口音：用新口音重读当前单词，马上就能听出区别
          this.speakCurrent();
        } else if (e.affectsConfiguration('codevocab')) {
          this.render();
        }
      }),
    );
    this.load();
  }

  dispose() {
    this.clearTimers();
    this.disposables.forEach((d) => d.dispose());
  }

  // ---- 给学习中心用 ----

  get isMuted(): boolean {
    return this.muted;
  }

  /** 听写开始：正在播放就暂停，并记住要恢复 */
  suspend() {
    if (this.playing) {
      this.suspended = true;
      this.pause();
    }
  }

  /** 听写结束：之前在播放就接着播 */
  resume() {
    if (this.suspended) {
      this.suspended = false;
      void this.play();
    }
  }

  /** 状态栏上当前这个词，以及它所在的单词本 */
  currentWord(): { word: Word; book: string } | undefined {
    const word = this.words[this.index];
    if (!word) {
      return undefined;
    }
    const plan = this.daily.today();
    return { word, book: this.source === 'daily' && plan ? plan.book : this.currentBook().id };
  }

  // ---- 命令 ----

  togglePlay() {
    this.suspended = false;
    if (this.playing) {
      this.pause();
    } else {
      void this.play();
    }
  }

  toggleVisible() {
    this.visible = !this.visible;
    void this.ctx.globalState.update('codevocab.visible', this.visible);
    this.render();
  }

  /** 静音：单词照常在状态栏轮播，只是不发出声音 */
  async toggleMute() {
    this.muted = !this.muted;
    void this.ctx.globalState.update('codevocab.muted', this.muted);
    if (!this.playing) {
      this.render();
      return;
    }
    if (this.muted) {
      // 停掉正在读的声音，当前单词按静音时长重新计时
      this.speakCurrent();
      return;
    }
    // 取消静音：确保发音面板已加载，然后重新读当前单词
    this.render();
    if (!(await this.view.ensureReady())) {
      vscode.window.showErrorMessage('CodeVocab：发音面板没有加载成功，请打开底部面板中的「CodeVocab」后重试。');
      return;
    }
    if (this.playing && !this.muted) {
      this.speakCurrent();
    }
  }

  /**
   * 切换朗读口音（美音 / 英音），写回设置 codevocab.accent。
   * 写到当前生效的那一层（工作区设置优先），否则工作区里的设置会盖住用户设置，点了没反应。
   */
  async toggleAccent() {
    const cfg = this.cfg();
    const next = accent(cfg) === 'en-GB' ? 'en-US' : 'en-GB';
    const info = cfg.inspect<string>('accent');
    const target =
      info?.workspaceFolderValue !== undefined
        ? vscode.ConfigurationTarget.WorkspaceFolder
        : info?.workspaceValue !== undefined
          ? vscode.ConfigurationTarget.Workspace
          : vscode.ConfigurationTarget.Global;
    await cfg.update('accent', next, target);
  }

  move(step: number) {
    // 过了切日时刻就先换成新的一天
    this.daily.ensureToday();
    if (!this.words.length) {
      return;
    }
    const n = this.words.length;
    this.jumpTo((((this.index + step) % n) + n) % n);
  }

  /** 跳到第 index 个单词（从 0 开始）。正在播放就从这个词接着播。 */
  private jumpTo(index: number) {
    if (index < 0 || index >= this.words.length) {
      return;
    }
    this.index = index;
    this.saveIndex();
    if (this.playing) {
      this.speakCurrent();
    } else {
      this.render();
    }
  }

  /**
   * 弹出搜索框选择从哪个单词开始：
   * - 输入单词或中文意思搜索
   * - 输入数字（如 500）跳到第 500 个
   * - 输入百分比（如 50%）跳到单词本的一半
   */
  /**
   * 面板输入框的跳转：序号或百分比直接跳；完全匹配某个单词也直接跳；
   * 否则打开搜索框，把输入的内容带进去让用户挑选。
   */
  private jumpByText(value: string) {
    const text = value.trim();
    if (!text || !this.words.length) {
      return;
    }
    const position = parsePosition(text, this.words.length);
    if (position !== undefined) {
      this.jumpTo(position);
      return;
    }
    const lower = text.toLowerCase();
    const exact = this.words.findIndex((w) => w.word.toLowerCase() === lower);
    if (exact >= 0) {
      this.jumpTo(exact);
    } else {
      this.goTo(text);
    }
  }

  goTo(initialValue = '') {
    const total = this.words.length;
    if (!total) {
      vscode.window.showWarningMessage('CodeVocab：单词本是空的，请先选择单词本。');
      return;
    }
    type Item = vscode.QuickPickItem & { index: number };
    const wordItems: Item[] = this.words.map((w, i) => ({
      label: w.word,
      description: `#${i + 1}  ${[w.pos, w.meaning].filter(Boolean).join(' ')}`,
      index: i,
    }));

    const qp = vscode.window.createQuickPick<Item>();
    qp.title = `跳转到单词（当前第 ${this.index + 1} / ${total} 个）`;
    qp.placeholder = '输入单词或中文意思搜索，或输入序号（如 500）、百分比（如 50%）';
    qp.matchOnDescription = true;
    qp.items = wordItems;
    qp.activeItems = [wordItems[this.index]];

    const onValue = (value: string) => {
      const target = parsePosition(value.trim(), total);
      if (target === undefined) {
        qp.items = wordItems;
        return;
      }
      const w = this.words[target];
      // 输入的是序号时，把“跳到第 N 个”放在最前面，并且保持在搜索结果里
      const jumpItem: Item = {
        label: `$(arrow-right) 跳到第 ${target + 1} 个：${w.word}`,
        description: [w.pos, w.meaning].filter(Boolean).join(' '),
        alwaysShow: true,
        index: target,
      };
      qp.items = [jumpItem, ...wordItems];
      qp.activeItems = [jumpItem];
    };
    qp.onDidChangeValue(onValue);
    if (initialValue) {
      qp.value = initialValue;
      onValue(initialValue);
    }
    qp.onDidAccept(() => {
      const picked = qp.selectedItems[0] ?? qp.activeItems[0];
      qp.hide();
      if (picked) {
        this.jumpTo(picked.index);
      }
    });
    qp.onDidHide(() => qp.dispose());
    qp.show();
  }

  async selectWordbook() {
    const cfg = this.cfg();
    const custom = cfg.get<string>('wordbookPath', '').trim();
    const current = custom ? '' : cfg.get<string>('builtinWordbook', DEFAULT_BOOK);
    type Item = vscode.QuickPickItem & { book?: string; browse?: boolean };
    const items: Item[] = [
      { label: '内置单词本', kind: vscode.QuickPickItemKind.Separator },
      ...Object.entries(BUILTIN_BOOKS).map(([book, label]) => ({
        label: (book === current ? '$(check) ' : '') + label,
        description: book === current ? '当前' : undefined,
        book,
      })),
      { label: '自定义', kind: vscode.QuickPickItemKind.Separator },
      {
        label: '$(folder-opened) 从文件导入…',
        description: custom ? `当前：${path.basename(custom)}` : 'JSON / CSV / TSV / TXT',
        browse: true,
      },
    ];
    const choice = await vscode.window.showQuickPick(items, { title: '选择单词本' });
    if (!choice) {
      return;
    }
    if (choice.book) {
      await this.useBuiltinWordbook(choice.book);
    } else {
      await this.importWordbook();
    }
  }

  /** 切换到内置单词本。修改配置会触发 onDidChangeConfiguration，自动重新加载。 */
  private async useBuiltinWordbook(book: string) {
    if (!(book in BUILTIN_BOOKS)) {
      return;
    }
    const cfg = this.cfg();
    await cfg.update('builtinWordbook', book, vscode.ConfigurationTarget.Global);
    await cfg.update('wordbookPath', '', vscode.ConfigurationTarget.Global);
  }

  /** 从文件导入单词本 */
  private async importWordbook() {
    const picked = await vscode.window.showOpenDialog({
      title: '选择单词本文件',
      canSelectMany: false,
      filters: { 单词本: ['json', 'csv', 'tsv', 'txt'] },
    });
    if (picked?.[0]) {
      await this.cfg().update('wordbookPath', picked[0].fsPath, vscode.ConfigurationTarget.Global);
    }
  }

  /** 当前单词本：内置的返回词库 id，自定义的返回 `custom:<文件名>` */
  private currentBook(): { id: string; name: string } {
    const cfg = this.cfg();
    const id = currentBookId(cfg);
    const custom = cfg.get<string>('wordbookPath', '').trim();
    return { id, name: custom ? path.basename(custom) : BUILTIN_BOOKS[id] };
  }

  // ---- 播放流程 ----

  private async play() {
    this.daily.ensureToday();
    if (!this.words.length) {
      vscode.window.showWarningMessage('CodeVocab：单词本是空的，请先选择单词本。');
      return;
    }
    this.playing = true;
    if (this.muted) {
      // 静音时只轮播状态栏，不需要发音面板
      this.speakCurrent();
      return;
    }
    this.render();
    const ok = await this.view.ensureReady();
    if (!ok) {
      this.playing = false;
      this.render();
      vscode.window.showErrorMessage('CodeVocab：发音面板没有加载成功，请打开底部面板中的「CodeVocab」后重试。');
      return;
    }
    if (this.playing) {
      this.speakCurrent();
    }
  }

  private pause() {
    this.playing = false;
    this.clearTimers();
    this.speakId++;
    this.view.post({ type: 'stop' });
    this.render();
  }

  private speakCurrent() {
    this.clearTimers();
    const w = this.words[this.index];
    const id = ++this.speakId;
    const cfg = this.cfg();
    this.render();
    if (this.muted) {
      // 静音：不发声，每个单词停留一段时间后切到下一个
      this.view.post({ type: 'stop' });
      this.nextTimer = setTimeout(() => this.move(1), cfg.get<number>('mutedDuration', 5000));
      return;
    }
    this.view.post({
      type: 'speak',
      id,
      word: w.speak || w.word,
      meaning: w.meaning,
      lang: accent(cfg),
      speakMeaning: cfg.get<boolean>('speakMeaning', true),
      rate: cfg.get<number>('rate', 0.9),
    });
    this.watchdog = setTimeout(() => this.onSpoken(id), WATCHDOG_MS);
  }

  /** 一个单词读完：等一会儿再播下一个 */
  private onSpoken(id: number) {
    if (id !== this.speakId || !this.playing) {
      return;
    }
    this.clearTimers();
    this.nextTimer = setTimeout(() => this.move(1), this.cfg().get<number>('interval', 2000));
  }

  private onMessage(m: FromWebview) {
    switch (m.type) {
      case 'ready':
        this.render();
        break;
      case 'done':
        // 真正读完了才算听过（看门狗超时不算）
        if (m.id === this.speakId && this.playing) {
          void this.daily.checkInByListening().catch((e) => console.error('[CodeVocab] 保存打卡失败', e));
        }
        this.onSpoken(m.id);
        break;
      case 'error':
        if (m.id !== this.speakId || !this.playing) {
          return;
        }
        this.pause();
        vscode.window.showWarningMessage(
          m.error === 'not-allowed'
            ? 'CodeVocab：发音被拦截了，请在底部面板「CodeVocab」中点击「启用发音并播放」。'
            : `CodeVocab：发音失败（${m.error}）。`,
        );
        break;
      case 'unlocked':
        void this.play();
        break;
      case 'disposed':
        if (this.playing) {
          this.pause();
        }
        break;
      case 'jump':
        this.jumpByText(m.value);
        break;
      case 'jumpIndex':
        this.jumpTo(Math.floor(m.index));
        break;
      case 'goTo':
        this.goTo();
        break;
      case 'selectBook':
        void this.useBuiltinWordbook(m.book);
        break;
      case 'importBook':
        void this.importWordbook();
        break;
      case 'playMode':
        void this.setPlayMode(m.mode);
        break;
      case 'enableDaily':
        void setDailyEnabled(true);
        break;
      case 'control':
        switch (m.action) {
          case 'togglePlay':
            this.togglePlay();
            break;
          case 'toggleVisible':
            this.toggleVisible();
            break;
          case 'toggleMute':
            void this.toggleMute();
            break;
          case 'toggleAccent':
            void this.toggleAccent();
            break;
          case 'next':
            this.move(1);
            break;
          case 'previous':
            this.move(-1);
            break;
          case 'dictation':
            void vscode.commands.executeCommand('codevocab.startDictation');
            break;
          case 'curve':
            void vscode.commands.executeCommand('codevocab.showCurve');
            break;
        }
        break;
    }
  }

  private clearTimers() {
    clearTimeout(this.nextTimer);
    clearTimeout(this.watchdog);
    this.nextTimer = this.watchdog = undefined;
  }

  // ---- 单词本 ----

  private cfg() {
    return vscode.workspace.getConfiguration('codevocab');
  }

  private load() {
    const configured = this.cfg().get<string>('wordbookPath', '').trim();
    const builtin = normalizeBuiltinBook(this.cfg().get<string>('builtinWordbook', DEFAULT_BOOK));
    const file = configured
      ? resolvePath(configured)
      : path.join(this.ctx.extensionPath, 'wordbooks', `${builtin}.json`);
    this.progressKey = configured ? fileProgressKey(file) : builtinProgressKey(builtin);
    const id = currentBookId(this.cfg());
    if (configured) {
      this.rememberCustomBook(id, file);
    }
    try {
      this.bookWords = this.library.load(id, file);
    } catch (e) {
      this.bookWords = [];
      vscode.window.showErrorMessage(`CodeVocab：无法读取单词本 ${file}：${(e as Error).message}`);
    }
    const saved = this.ctx.globalState.get<number>(this.progressKey, 0);
    this.bookIndex = saved >= 0 && saved < this.bookWords.length ? saved : 0;
    // 换了单词本，旧的播放列表作废；refresh 会触发 onDailyChange，重新选播放来源并刷新界面
    this.words = [];
    this.daily.ensureToday();
    this.daily.refresh();
  }

  /** 记下自定义单词本的路径，以后复习这本里的词时能找到文件 */
  private rememberCustomBook(id: string, file: string) {
    const books = this.ctx.globalState.get<Record<string, string>>(CUSTOM_BOOKS_KEY, {});
    if (books[id] !== file) {
      void this.ctx.globalState.update(CUSTOM_BOOKS_KEY, { ...books, [id]: file });
    }
  }

  // ---- 播放来源：今日任务 / 整本单词本 ----

  /**
   * 按用户选的播放范围决定播放哪些词。今日任务为空（未开启、不可用、词都查不到）时退回整本单词本。
   * keepWord：计划变化时尽量停在这个词上。
   */
  private applySource(keepWord?: string) {
    const playlist = this.mode === 'daily' ? this.daily.playlist() : [];
    if (!playlist.length) {
      this.source = 'book';
      this.words = this.bookWords;
      this.index = this.bookIndex < this.bookWords.length ? this.bookIndex : 0;
      return;
    }
    this.source = 'daily';
    this.words = playlist;
    const key = keepWord ? cardKey(keepWord) : undefined;
    let i = key ? playlist.findIndex((w) => cardKey(w.word) === key) : -1;
    if (i < 0) {
      const saved = this.ctx.globalState.get<{ date: string; index: number }>(DAILY_INDEX_KEY);
      const date = this.daily.today()?.date;
      i = saved && saved.date === date && saved.index >= 0 && saved.index < playlist.length ? saved.index : 0;
    }
    this.index = i;
  }

  /** 保存当前来源的播放进度 */
  private saveIndex() {
    if (this.source === 'daily') {
      const date = this.daily.today()?.date;
      if (date) {
        void this.ctx.globalState.update(DAILY_INDEX_KEY, { date, index: this.index });
      }
    } else {
      this.bookIndex = this.index;
      void this.ctx.globalState.update(this.progressKey, this.index);
    }
  }

  /** 今日计划变了（生成、追加、换了一天、开关）：重新选播放来源 */
  private onDailyChange() {
    const before = this.words[this.index];
    this.applySource(this.source === 'daily' ? before?.word : undefined);
    const after = this.words[this.index];
    if (this.playing && after !== before) {
      if (after) {
        this.speakCurrent();
      } else {
        this.pause();
      }
    } else {
      this.render();
    }
  }

  async setPlayMode(mode: PlayMode) {
    if (mode === 'daily') {
      const reason = this.daily.unavailableReason();
      if (reason) {
        const choice = await vscode.window.showWarningMessage(`CodeVocab：${reason}`, '打开设置');
        if (choice) {
          void vscode.commands.executeCommand('workbench.action.openSettings', 'codevocab.daily');
        }
        return;
      }
      this.daily.ensureToday();
      if (!this.daily.playlist().length) {
        vscode.window.showInformationMessage('CodeVocab：今日任务里没有可以播放的词。');
        return;
      }
    }
    this.mode = mode;
    void this.ctx.globalState.update(PLAY_MODE_KEY, mode);
    const before = this.words[this.index];
    this.applySource();
    if (this.playing && this.words[this.index] !== before) {
      this.speakCurrent();
    } else {
      this.render();
    }
  }

  togglePlayMode() {
    return this.setPlayMode(this.source === 'daily' ? 'book' : 'daily');
  }

  // ---- 今日任务命令 ----

  /** 今日任务列表：查看每个词、跳过去播放，以及追加、重新生成、切换播放范围 */
  async showDaily() {
    const reason = this.daily.unavailableReason();
    if (reason) {
      const choice = await vscode.window.showInformationMessage(`CodeVocab：${reason}`, '打开设置');
      if (choice) {
        void vscode.commands.executeCommand('workbench.action.openSettings', 'codevocab.daily');
      }
      return;
    }
    this.daily.ensureToday();
    const plan = this.daily.today();
    if (!plan) {
      vscode.window.showWarningMessage('CodeVocab：无法生成今日任务，请检查单词本是否能正常读取。');
      return;
    }
    type Item = vscode.QuickPickItem & { word?: string; action?: () => unknown };
    const done = new Set(plan.done);
    const c = this.daily.counts();
    const current = this.currentBook().id;
    const wordItem = (key: string): Item => {
      const source = this.daily.cards.get(key)?.book;
      const w = this.library.lookup(key, [plan.book, ...(source ? [source] : []), current]);
      return {
        label: `${done.has(key) ? '$(pass-filled)' : '$(circle-large-outline)'} ${w?.word ?? key}`,
        description: w ? [w.pos, w.meaning].filter(Boolean).join(' ') : '（找不到这个词所在的单词本）',
        word: w ? key : undefined,
      };
    };
    const items: Item[] = [
      { label: '$(edit) 开始听写', description: 'Ctrl+Alt+D', action: () => vscode.commands.executeCommand('codevocab.startDictation') },
      ...(this.daily.cards.size
        ? [
            {
              label: '$(list-ordered) 复习列表',
              description: `学过 ${this.daily.cards.size} 个词，按记忆程度排序，可勾选后听写`,
              action: () => vscode.commands.executeCommand('codevocab.openReviewList'),
            },
          ]
        : []),
      this.source === 'daily'
        ? { label: '$(book) 改为播放整本单词本', action: () => this.setPlayMode('book') }
        : { label: '$(play) 只播放今日任务', action: () => this.setPlayMode('daily') },
      { label: `$(add) 再来 ${MORE_NEW_WORDS} 个新词`, action: () => this.moreNewWords() },
      { label: '$(refresh) 重新生成今日任务', description: '按当前设置重新抽，已听写的保留', action: () => this.regenerateDaily() },
      {
        label: '$(gear) 每日任务设置',
        action: () => vscode.commands.executeCommand('workbench.action.openSettings', 'codevocab.daily'),
      },
      { label: `新词 ${c.newDone} / ${c.newTotal}`, kind: vscode.QuickPickItemKind.Separator },
      ...plan.newWords.map(wordItem),
      { label: `复习 ${c.reviewDone} / ${c.reviewTotal}`, kind: vscode.QuickPickItemKind.Separator },
      ...plan.reviewWords.map(wordItem),
    ];
    const picked = await vscode.window.showQuickPick(items, {
      title: `今日任务 · ${plan.date}`,
      placeHolder: '选一个词从它开始播放，或选择上面的操作',
      matchOnDescription: true,
    });
    if (!picked) {
      return;
    }
    if (picked.action) {
      await picked.action();
      return;
    }
    if (picked.word) {
      await this.playDailyWord(picked.word, false);
    }
  }

  /** 切到今日任务播放范围，跳到这个词。autoplay：没在播放时开始播放 */
  async playDailyWord(key: string, autoplay: boolean) {
    if (this.source !== 'daily') {
      await this.setPlayMode('daily');
    }
    const i = this.words.findIndex((w) => cardKey(w.word) === key);
    if (this.source !== 'daily' || i < 0) {
      return;
    }
    this.jumpTo(i);
    if (autoplay && !this.playing) {
      this.togglePlay();
    }
  }

  async moreNewWords() {
    const reason = this.daily.unavailableReason();
    if (reason) {
      vscode.window.showWarningMessage(`CodeVocab：${reason}`);
      return;
    }
    const added = await this.daily.moreNewWords();
    if (added === 0) {
      vscode.window.showInformationMessage('CodeVocab：这本单词本里没有还没学过的新词了。');
    } else {
      vscode.window.setStatusBarMessage(`CodeVocab：今日任务追加了 ${added} 个新词`, 3000);
    }
  }

  async regenerateDaily() {
    const reason = this.daily.unavailableReason();
    if (reason) {
      vscode.window.showWarningMessage(`CodeVocab：${reason}`);
      return;
    }
    const ok = await vscode.window.showWarningMessage(
      'CodeVocab：按当前设置重新生成今日任务？还没听写的词会换成新抽的，已经听写过的保留。',
      { modal: true },
      '重新生成',
    );
    if (ok && !(await this.daily.regenerate())) {
      vscode.window.showWarningMessage('CodeVocab：无法生成今日任务，请检查单词本是否能正常读取。');
    }
  }

  // ---- 界面 ----

  private render() {
    const w = this.words[this.index];
    if (!w) {
      this.status.text = '$(book) CodeVocab：单词本为空';
      this.status.tooltip = '点击或运行命令「CodeVocab: 选择单词本…」';
      this.status.command = 'codevocab.selectWordbook';
    } else {
      const max = this.cfg().get<number>('maxMeaningLength', 30);
      const icon = (this.playing ? '$(debug-pause)' : '$(play)') + (this.muted ? ' $(mute)' : '');
      const meaning = w.meaning.length > max ? w.meaning.slice(0, max) + '…' : w.meaning;
      const phoneticText = formatPhonetic(w);
      const phonetic = this.cfg().get<boolean>('showPhonetic', false) && phoneticText ? ` ${phoneticText}` : '';
      this.status.text = `${icon} ${w.word}${phonetic}  ${[w.pos, meaning].filter(Boolean).join(' ')}`;
      this.status.command = 'codevocab.togglePlay';

      const tip = new vscode.MarkdownString();
      tip.appendMarkdown('**');
      tip.appendText(w.word);
      tip.appendMarkdown('**');
      if (phoneticText) {
        tip.appendText(`  ${phoneticText}`);
      }
      for (const line of (w.detail ?? [w.pos, w.meaning].filter(Boolean).join(' ')).split('\n')) {
        tip.appendMarkdown('\n\n');
        tip.appendText(line);
      }
      if (w.definition_en) {
        tip.appendMarkdown('\n\n---');
        for (const line of w.definition_en.split('\n')) {
          tip.appendMarkdown('\n\n');
          tip.appendText(line);
        }
      }
      tip.appendMarkdown('\n\n---\n\n');
      const scope = this.source === 'daily' ? '今日任务 ' : '';
      tip.appendText(
        `${scope}第 ${this.index + 1} / ${this.words.length} 个 · 点击播放/暂停 · Ctrl+Alt+G 跳转${this.muted ? ' · 已静音' : ''}`,
      );
      this.status.tooltip = tip;
    }
    if (this.visible) {
      this.status.show();
    } else {
      this.status.hide();
    }
    this.renderTask();
    const reason = this.daily.unavailableReason();
    const counts = this.daily.counts();
    this.view.post({
      type: 'show',
      word: w ? { ...w, phoneticText: formatPhonetic(w) } : null,
      accent: accent(this.cfg()),
      index: this.index,
      total: this.words.length,
      playing: this.playing,
      visible: this.visible,
      muted: this.muted,
      book: this.currentBook(),
      builtinBooks: BUILTIN_BOOKS,
      // 每日任务未开启时为 null，面板不显示播放范围切换
      daily: this.daily.enabled
        ? {
            active: this.source === 'daily',
            reason: reason ?? null,
            done: counts.newDone + counts.reviewDone,
            total: counts.newTotal + counts.reviewTotal,
          }
        : null,
    });
  }

  /** 状态栏任务项：$(checklist) 8/20，全部完成后显示「今日完成」。老板键隐藏时一起隐藏 */
  private renderTask() {
    const item = this.taskStatus;
    if (!this.daily.enabled || !this.visible) {
      item.hide();
      return;
    }
    const reason = this.daily.unavailableReason();
    if (reason) {
      item.text = '$(checklist) 每日任务';
      item.tooltip = reason;
      item.command = 'codevocab.openStudyCenter';
      item.show();
      return;
    }
    const c = this.daily.counts();
    const done = c.newDone + c.reviewDone;
    const total = c.newTotal + c.reviewTotal;
    item.text = total > 0 && done >= total ? '$(pass) 今日完成' : `$(checklist) ${done}/${total}`;
    // 点击打开学习中心（主入口）；直接听写用 Ctrl+Alt+D
    item.command = 'codevocab.openStudyCenter';
    item.tooltip =
      `今日任务：新词 ${c.newDone}/${c.newTotal}，复习 ${c.reviewDone}/${c.reviewTotal}\n` +
      '点击打开学习中心 · Ctrl+Alt+D 开始听写';
    item.show();
  }
}

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------

/** 朗读口音：codevocab.accent，只接受 en-US / en-GB */
function accent(cfg: vscode.WorkspaceConfiguration): 'en-US' | 'en-GB' {
  return cfg.get<string>('accent', 'en-US') === 'en-GB' ? 'en-GB' : 'en-US';
}

/** 把 "500"、"#500"、"50%" 解析成单词下标（从 0 开始），不是位置就返回 undefined */
function parsePosition(value: string, total: number): number | undefined {
  const percent = /^(\d+(?:\.\d+)?)\s*%$/.exec(value);
  if (percent) {
    const p = Math.min(Number(percent[1]), 100);
    return Math.min(Math.floor((p / 100) * total), total - 1);
  }
  const num = /^#?(\d+)$/.exec(value);
  if (num) {
    const n = Number(num[1]);
    return n >= 1 && n <= total ? n - 1 : undefined;
  }
  return undefined;
}

/** 当前播放的单词本 id：内置的返回词库 id，自定义的返回 `custom:<文件名>` */
function currentBookId(cfg: vscode.WorkspaceConfiguration): string {
  const custom = cfg.get<string>('wordbookPath', '').trim();
  return custom ? customBookId(custom) : normalizeBuiltinBook(cfg.get<string>('builtinWordbook', DEFAULT_BOOK));
}

/** 升级上来的老用户：globalState 里已经有 0.3.0 及之前写入的 key */
function isOldUser(ctx: vscode.ExtensionContext): boolean {
  return ctx.globalState
    .keys()
    .some((k) => k.startsWith('codevocab.progress:') || k === 'codevocab.visible' || k === 'codevocab.muted');
}

/** 开启 / 关闭每日任务。关闭后相关命令和面板切换都会隐藏，所以这个命令始终显示在命令面板里 */
function toggleDaily() {
  return setDailyEnabled(!vscode.workspace.getConfiguration('codevocab').get<boolean>('daily.enabled', true));
}

async function setDailyEnabled(enable: boolean) {
  const cfg = vscode.workspace.getConfiguration('codevocab');
  await cfg.update('daily.enabled', enable, vscode.ConfigurationTarget.Global);
  vscode.window.setStatusBarMessage(
    enable ? 'CodeVocab：已开启每日任务' : 'CodeVocab：已关闭每日任务，可以用同一个命令重新开启',
    4000,
  );
}

/** 老用户升级后第一次启动时，介绍每日任务，可以一键关闭。每个用户只提示一次 */
async function introduceDaily(ctx: vscode.ExtensionContext, oldUser: boolean, player: Player) {
  if (ctx.globalState.get(DAILY_INTRO_KEY)) {
    return;
  }
  await ctx.globalState.update(DAILY_INTRO_KEY, true);
  const cfg = vscode.workspace.getConfiguration('codevocab');
  if (!oldUser || !cfg.get<boolean>('daily.enabled', true)) {
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    'CodeVocab 新增「每日任务」：每天从单词本里抽一批新词，加上到期要复习的词，播放时只在这些词里循环。' +
      '可以随时在发音面板里切回整本单词本。',
    '查看今日任务',
    '关闭每日任务',
  );
  if (choice === '查看今日任务') {
    await player.showDaily();
  } else if (choice === '关闭每日任务') {
    await cfg.update('daily.enabled', false, vscode.ConfigurationTarget.Global);
    vscode.window.showInformationMessage(
      'CodeVocab：已关闭每日任务。以后想用，点发音面板里的「开启每日任务」，或运行命令「CodeVocab: 开启 / 关闭每日任务」。',
    );
  }
}

/** 把 0.3.0 及之前按词库文件路径存的进度，迁移到按内置词库 id 存的新 key */
async function migrateProgressKeys(ctx: vscode.ExtensionContext) {
  const state = ctx.globalState;
  const plan = planProgressMigration(state.keys(), (k) => state.get(k), Object.keys(BUILTIN_BOOKS), ctx.extensionPath);
  for (const [key, value] of Object.entries(plan.set)) {
    await state.update(key, value);
  }
  for (const key of plan.remove) {
    await state.update(key, undefined);
  }
}

function resolvePath(p: string): string {
  if (p.startsWith('~')) {
    p = path.join(os.homedir(), p.slice(1));
  }
  if (!path.isAbsolute(p)) {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (root) {
      p = path.join(root, p);
    }
  }
  return p;
}
