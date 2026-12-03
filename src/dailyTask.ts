// 每日任务控制器：读配置、管理卡片仓库和今日计划、到点切日，给播放器提供今日播放列表。
// 纯逻辑在 srs/daily.ts 里，这里只负责和 VS Code 打交道。

import * as vscode from 'vscode';
import { WordbookLibrary } from './library';
import {
  DEFAULT_DAILY_SETTINGS,
  DailyInput,
  DailySettings,
  DailyV1,
  appendNewWords,
  dayEnd,
  generateDaily,
  dayKey,
  isStale,
  loadDaily,
  markDone,
  regenerateDaily,
  remaining,
  saveDaily,
} from './srs/daily';
import { Grade, Scheduler } from './srs/scheduler';
import { ReviewRow, buildReviewRows } from './srs/reviewList';
import { ForecastDay, dueForecast } from './srs/forecast';
import { buildWordCurve } from './srs/curve';
import { AchievementFacts, achievementName, satisfied, unlock } from './srs/achievements';
import { SharePeriod, ShareSummary, shareSummary } from './srs/share';
import {
  RecordKind,
  StatsStore,
  StatsV1,
  applyAnswer,
  applySession,
  checkIn,
  currentStreak,
  heatmapDays,
  statsFromLogs,
  weekStart,
  weekSummary,
} from './srs/stats';
import type { ReviewLogRow } from './srs/reviewLog';
import { buildChoices, buildPronunciationChoices, flagsAfterAnswer, prefersChoice } from './srs/choice';
import { DictationItem, SessionSummary, itemMode } from './srs/session';
import { CardRecord, CardStore, FLAG_EXCLUDED, cardKey } from './srs/store';
import { BUILTIN_BOOKS, Word, bookDisplayName, formatPhonetic, isChoiceOnlyBook, misreadNote } from './wordbook';

/** “再来 N 个新词”每次追加的数量 */
export const MORE_NEW_WORDS = 10;

/** 一次统计改动的结果：打破了哪些纪录、解锁了哪些成就 */
export interface StatsChange {
  broken: RecordKind[];
  unlocked: string[];
}

export interface DailyCounts {
  newDone: number;
  newTotal: number;
  reviewDone: number;
  reviewTotal: number;
}

/** 学习中心概览里的一行：今天的一个词 */
export interface TodayWord {
  key: string;
  /** 查不到词条时（比如来源词库文件被删了）为卡片 key */
  word: string;
  pos: string;
  meaning: string;
  kind: 'new' | 'review';
  done: boolean;
}

export class DailyTask implements vscode.Disposable {
  readonly cards: CardStore;
  /** 打卡、每天听写词数、个人纪录 */
  readonly stats: StatsStore;
  private scheduler: Scheduler;
  private plan: DailyV1 | undefined;
  /** 今日播放列表的缓存，计划或词库变了就清空 */
  private playlistCache: Word[] | undefined;
  private dayTimer: NodeJS.Timeout | undefined;
  /** “明天生效”的提示正在显示 */
  private offeringRegenerate = false;
  private readonly emitter = new vscode.EventEmitter<void>();
  private readonly unlockEmitter = new vscode.EventEmitter<string[]>();
  /** 解锁了新成就（参数是成就 id） */
  readonly onDidUnlock = this.unlockEmitter.event;
  /** 今日计划、开关或可用状态变了 */
  readonly onDidChange = this.emitter.event;
  private readonly disposables: vscode.Disposable[] = [this.emitter, this.unlockEmitter];

  constructor(
    private readonly ctx: vscode.ExtensionContext,
    private readonly library: WordbookLibrary,
    /** 当前播放的单词本 id，任务单词本设为“跟随”时用它 */
    private readonly currentBook: () => string,
  ) {
    this.cards = new CardStore(ctx.globalState);
    this.stats = new StatsStore(ctx.globalState);
    this.scheduler = this.createScheduler();
    this.plan = loadDaily(ctx.globalState);
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((e) => this.onConfigChange(e)),
      // 其他窗口可能刚听写过或刚生成了今天的计划，切回来时重新读一遍
      vscode.window.onDidChangeWindowState((s) => {
        if (s.focused) {
          this.syncFromStorage();
        }
      }),
    );
  }

  dispose() {
    clearTimeout(this.dayTimer);
    this.disposables.forEach((d) => d.dispose());
  }

  // ---- 状态 ----

  get enabled(): boolean {
    return this.cfg().get<boolean>('daily.enabled', true);
  }

  /** 任务单词本：设置里指定的内置单词本，否则跟随当前播放的单词本 */
  taskBook(): string {
    const configured = this.cfg().get<string>('daily.wordbook', '');
    return configured && configured in BUILTIN_BOOKS ? configured : this.currentBook();
  }

  /** 每日任务不可用的原因；可用时返回 undefined */
  unavailableReason(): string | undefined {
    if (!this.enabled) {
      return '每日任务未开启';
    }
    return undefined;
  }

  /** 今天的计划；未开启或不可用时为 undefined */
  today(): DailyV1 | undefined {
    return this.unavailableReason() ? undefined : this.plan;
  }

  counts(): DailyCounts {
    const plan = this.today();
    if (!plan) {
      return { newDone: 0, newTotal: 0, reviewDone: 0, reviewTotal: 0 };
    }
    const done = new Set(plan.done);
    return {
      newDone: plan.newWords.filter((w) => done.has(w)).length,
      newTotal: plan.newWords.length,
      reviewDone: plan.reviewWords.filter((w) => done.has(w)).length,
      reviewTotal: plan.reviewWords.length,
    };
  }

  /** 今日播放列表：新词在前、复习词在后。查不到释义的词（比如来源词库文件已删除）跳过 */
  playlist(): Word[] {
    const plan = this.today();
    if (!plan) {
      return [];
    }
    if (!this.playlistCache) {
      const current = this.currentBook();
      this.playlistCache = [...plan.newWords, ...plan.reviewWords]
        .map((key) => {
          const source = this.cards.get(key)?.book;
          return this.library.lookup(key, [plan.book, ...(source ? [source] : []), current]);
        })
        .filter((w): w is Word => !!w);
    }
    return this.playlistCache;
  }

  /** 今天的每个词：新词在前、复习词在后，带是否已听写 */
  todayWords(): TodayWord[] {
    const plan = this.today();
    if (!plan) {
      return [];
    }
    const done = new Set(plan.done);
    const current = this.currentBook();
    const row = (key: string, kind: TodayWord['kind']): TodayWord => {
      const source = this.cards.get(key)?.book;
      const w = this.library.lookup(key, [plan.book, ...(source ? [source] : []), current]);
      return { key, word: w?.word ?? key, pos: w?.pos ?? '', meaning: w?.meaning ?? '', kind, done: done.has(key) };
    };
    return [...plan.newWords.map((k) => row(k, 'new')), ...plan.reviewWords.map((k) => row(k, 'review'))];
  }

  // ---- 听写 ----

  /** 今日任务里还没听写过的词，新词在前、复习词在后，最多 limit 个 */
  dictationItems(limit: number): DictationItem[] {
    this.ensureToday();
    const plan = this.today();
    if (!plan) {
      return [];
    }
    const items: DictationItem[] = [];
    for (const key of remaining(plan)) {
      const book = this.cards.get(key)?.book ?? plan.book;
      const found = this.library.lookupEntry(key, [plan.book, book, this.currentBook()]);
      if (found) {
        items.push(this.makeItem(found.word, found.book, book));
      }
      if (items.length >= limit) {
        break;
      }
    }
    return items;
  }

  /** 一个词条做成听写题。fallbackBook：这个词还没有卡片时，记到哪本词库名下 */
  itemFor(word: Word, fallbackBook: string): DictationItem {
    return this.makeItem(word, fallbackBook, this.cards.get(cardKey(word.word))?.book ?? fallbackBook);
  }

  /**
   * 词条做成题目。题型：还没听写过的新词，或者上次听音选义选错了，出听音选义（先认得），
   * 听音选义选对一次后复习出拼写题；词条来自只出选择题的单词本（「程序员易读错词」）时始终出听音选义。
   * 选项从词条所在的单词本里挑，凑不齐四个时改出拼写题。
   * sourceBook：词条是在哪本单词本里找到的；recordBook：结果记到哪本词库名下。
   */
  private makeItem(word: Word, sourceBook: string, recordBook: string): DictationItem {
    const item = toDictationItem(word, recordBook);
    const card = this.cards.get(item.key);
    const choiceOnly = isChoiceOnlyBook(sourceBook);
    if (choiceOnly) {
      item.note = misreadNote(word);
    }
    // 易读错词听音选义选对过一次后，改考选正确读音；词条没有错误读音时仍出听音选义
    const pronounce = choiceOnly && !prefersChoice(card) ? buildPronunciationChoices(word) : undefined;
    if (pronounce) {
      item.choices = pronounce;
    } else if (choiceOnly || prefersChoice(card)) {
      const choices = buildChoices(word, this.library.get(sourceBook) ?? []);
      if (choices) {
        item.choices = choices;
      }
    }
    return item;
  }

  // ---- 复习列表 ----

  /** 所有听写过的词，做成复习列表的行 */
  reviewRows(now = Date.now()): ReviewRow[] {
    const dueBefore = dayEnd(now, this.settings().dayStartHour);
    return buildReviewRows(
      this.cards.entries(),
      dueBefore,
      (c) => this.scheduler.retrievability(c, now),
      (key, card) => {
        const w = this.lookupWord(key, card.book);
        return w && { word: w.word, meaning: w.meaning };
      },
    );
  }

  /** 从今天起每天到期的词数，学习中心画柱状图用 */
  forecast(now = Date.now()): ForecastDay[] {
    return dueForecast(this.cards.entries(), now, this.settings().dayStartHour);
  }

  /** 一个词的遗忘曲线和基本信息；还没听写过时返回 undefined。logs：这个词的作答日志 */
  wordCurve(key: string, logs: readonly ReviewLogRow[], now = Date.now()) {
    const card = this.cards.get(key);
    if (!card) {
      return undefined;
    }
    const curve = buildWordCurve({
      card,
      logs,
      now,
      review: (c, grade, time) => this.scheduler.review(c, grade, time, card.book),
      forgettingCurve: (t, s) => this.scheduler.forgettingCurve(t, s),
    });
    if (!curve) {
      return undefined;
    }
    const w = this.lookupWord(key, card.book);
    return {
      ...curve,
      key,
      word: w?.word ?? key,
      phonetic: w ? formatPhonetic(w) : '',
      pos: w?.pos ?? '',
      meaning: w?.meaning ?? '',
      bookName: bookDisplayName(card.book),
      r: this.scheduler.retrievability(card, now) ?? null,
      reps: card.reps,
      lapses: card.lapses,
      excluded: (card.flags & FLAG_EXCLUDED) !== 0,
      /** 和复习列表的「已到期」同一个界限 */
      isDue: (card.flags & FLAG_EXCLUDED) === 0 && card.due < dayEnd(now, this.settings().dayStartHour),
      target: this.scheduler.targetRetention,
    };
  }

  /** 按卡片 key 查词条：先查来源词库，再查任务单词本和当前单词本 */
  lookupWord(key: string, book = this.cards.get(key)?.book): Word | undefined {
    return this.library.lookup(key, [...(book ? [book] : []), this.taskBook(), this.currentBook()]);
  }

  /** 复习列表里选中的词做成听写题；查不到词条的跳过 */
  itemsForKeys(keys: readonly string[]): DictationItem[] {
    const items: DictationItem[] = [];
    for (const key of keys) {
      const book = this.cards.get(key)?.book;
      const found = book && this.library.lookupEntry(key, [book, this.taskBook(), this.currentBook()]);
      if (found) {
        items.push(this.makeItem(found.word, found.book, book));
      }
    }
    return items;
  }

  /** 记一次听写结果：更新复习卡片；如果是今日任务里的词，标记为已听写 */
  /** 记一次听写结果，返回答题前的卡片（判定 Hotfix 成就用） */
  async recordAnswer(item: DictationItem, grade: Grade, now = Date.now()): Promise<CardRecord | undefined> {
    const prev = this.cards.get(item.key);
    const card = this.scheduler.review(prev, grade, now, item.book);
    this.cards.set(item.key, { ...card, flags: flagsAfterAnswer(card.flags, itemMode(item), grade) });
    const plan = this.today();
    if (plan && (plan.newWords.includes(item.key) || plan.reviewWords.includes(item.key))) {
      this.setPlan(markDone(plan, item.key));
      await this.save();
    }
    return prev;
  }

  // ---- 统计 ----

  /** 今天的学习日 */
  todayKey(now = Date.now()): string {
    return dayKey(now, this.settings().dayStartHour);
  }

  /**
   * 记一次作答的统计，并检查今天有没有打卡：今日任务全部听写完就算打卡；
   * 每日任务没开或今天没有任务时，听写过任意一个词也算（听过也算，见 checkInByListening）。
   * prev：答题前这个词的卡片（recordAnswer 的返回值）。返回打破的纪录和新解锁的成就
   */
  recordStats(item: DictationItem, grade: Grade, elapsedMs: number, prev: CardRecord | undefined, now = Date.now()): Promise<StatsChange> {
    const day = this.todayKey(now);
    const plan = this.today();
    const done = !plan || plan.newWords.length + plan.reviewWords.length === 0 || remaining(plan).length === 0;
    const doneSet = new Set(plan?.done ?? []);
    const facts: AchievementFacts = {
      answer: { grade, time: now, prevLapses: prev?.lapses ?? 0, prevLastReview: prev?.lastReview ?? 0 },
      reviews: plan ? { doneToday: plan.reviewWords.filter((w) => doneSet.has(w)).length, dueLeft: this.dueLeft(now) } : undefined,
      coveredBook: [...new Set([plan?.book, item.book])].some((b) => !!b && this.isBookCovered(b)),
    };
    return this.updateStats(day, now, facts, (st) => {
      const r = applyAnswer(st, { time: now, day, word: item.word, mode: itemMode(item), grade, elapsedMs });
      return { stats: done ? checkIn(r.stats, day) : r.stats, broken: r.broken };
    });
  }

  /**
   * 后台播放读完一个词。每日任务没开、或者今天没有任务时，听过单词就算打卡；
   * 有任务时要把任务听写完才算（见 recordStats）
   */
  async checkInByListening(now = Date.now()): Promise<void> {
    const plan = this.today();
    if (plan && plan.newWords.length + plan.reviewWords.length > 0) {
      return;
    }
    const day = this.todayKey(now);
    // 每读完一个词都会调用，已经打过卡就不再写存储
    if (this.stats.read().days[day]?.[2] === 1) {
      return;
    }
    await this.updateStats(day, now, {}, (st) => ({ stats: checkIn(st, day), broken: [] }));
  }

  /** 一组结束（练习不算）：更新单组最高正确率，判定和这一组有关的成就 */
  recordSession(summary: SessionSummary, now = Date.now()): Promise<StatsChange> {
    const facts: AchievementFacts = { session: { grades: summary.results.map((r) => r.grade), endTime: now } };
    return this.updateStats(this.todayKey(now), now, facts, (st) => {
      const r = applySession(st, now, summary.passed, summary.total);
      return { stats: r.stats, broken: r.broken };
    });
  }

  /** 改统计，顺便判定成就（连续打卡和累计词数按改完后的数据算）。有新成就时发 onDidUnlock */
  private async updateStats(
    day: string,
    now: number,
    facts: AchievementFacts,
    fn: (s: StatsV1) => { stats: StatsV1; broken: RecordKind[] },
  ): Promise<StatsChange> {
    const change = await this.stats.update(day, (s) => {
      const r = fn(s);
      const ids = satisfied({ ...facts, streak: currentStreak(r.stats.days, day), total: r.stats.total });
      const u = unlock(r.stats.ach, ids, now);
      return { stats: { ...r.stats, ach: u.ach }, result: { broken: r.broken, unlocked: u.unlocked } };
    });
    if (change.unlocked.length) {
      this.unlockEmitter.fire(change.unlocked);
    }
    return change;
  }

  /** 今天结束前到期、还没复习的词数（和每日任务挑复习词同一个界限） */
  private dueLeft(now: number): number {
    const before = dayEnd(now, this.settings().dayStartHour);
    let n = 0;
    for (const [, card] of this.cards.entries()) {
      if (card.reps > 0 && !(card.flags & FLAG_EXCLUDED) && card.due < before) {
        n++;
      }
    }
    return n;
  }

  /** 这本单词本里的每个词都听写过 */
  private isBookCovered(book: string): boolean {
    const words = this.library.get(book);
    return !!words?.length && words.every((w) => (this.cards.get(w.word)?.reps ?? 0) > 0);
  }

  /** 第一次用到统计时（新装或刚升级），用本机的作答日志补出以前的统计 */
  async backfillStats(readLogs: () => Promise<ReviewLogRow[]>): Promise<void> {
    if (!this.stats.isEmpty) {
      return;
    }
    const logs = await readLogs();
    // 读日志期间可能已经有统计了（比如刚听写了一个词，或者别的窗口补过了）
    if (!this.stats.isEmpty || !logs.length) {
      return;
    }
    await this.stats.update(this.todayKey(), (s) => ({
      // 排在前面的写入（比如刚听写了一个词）已经有数据了，就不再补
      stats: s.total ? s : statsFromLogs(logs, this.settings().dayStartHour),
      result: null,
    }));
  }

  /** 分享卡片：本周或本月的成绩 */
  shareSummary(period: SharePeriod, now = Date.now()): ShareSummary {
    const s = this.stats.read();
    const today = this.todayKey(now);
    const from = period === 'week' ? weekStart(today) : today.slice(0, 8) + '01';
    const achievements = Object.entries(s.ach)
      .filter(([, time]) => this.todayKey(time) >= from)
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => achievementName(id));
    return shareSummary(s.days, today, period, currentStreak(s.days, today), achievements);
  }

  /** 学习中心显示用的统计：连续打卡、本周小结、个人纪录、热力图 */
  statsView(now = Date.now()) {
    const s = this.stats.read();
    const today = this.todayKey(now);
    return {
      today,
      hasData: Object.keys(s.days).length > 0,
      checkedToday: s.days[today]?.[2] === 1,
      streak: currentStreak(s.days, today),
      total: s.total,
      records: s.records,
      week: weekSummary(s.days, today),
      heatmap: heatmapDays(s.days, today),
      ach: s.ach,
    };
  }

  // ---- 生成与修改 ----

  /** 确保计划是今天的，过期就重新生成。返回计划是否变了 */
  ensureToday(): boolean {
    this.scheduleDayChange();
    if (this.unavailableReason()) {
      return false;
    }
    const s = this.settings();
    const now = Date.now();
    if (!isStale(this.plan, now, s.dayStartHour)) {
      return false;
    }
    // 别的窗口可能已经生成了今天的计划
    const stored = loadDaily(this.ctx.globalState);
    if (!isStale(stored, now, s.dayStartHour)) {
      this.setPlan(stored);
      return true;
    }
    const input = this.input(this.taskBook(), now);
    if (!input) {
      return false;
    }
    this.setPlan(generateDaily(input));
    void this.save();
    return true;
  }

  /** 再来 N 个新词。返回实际追加的数量 */
  async moreNewWords(count = MORE_NEW_WORDS): Promise<number> {
    this.ensureToday();
    const plan = this.today();
    const words = plan && this.library.get(plan.book);
    if (!plan || !words) {
      return 0;
    }
    const next = appendNewWords(
      plan,
      words.map((w) => w.word),
      new Map(this.cards.entries()),
      count,
      this.settings().order,
    );
    const added = next.newWords.length - plan.newWords.length;
    if (added > 0) {
      this.setPlan(next);
      await this.save();
    }
    return added;
  }

  /** 按当前设置重新生成今日任务，已听写的词保留 */
  async regenerate(): Promise<boolean> {
    if (this.unavailableReason()) {
      return false;
    }
    const input = this.input(this.taskBook(), Date.now());
    if (!input) {
      return false;
    }
    this.setPlan(regenerateDaily(this.plan, input));
    await this.save(true);
    return true;
  }

  /** 单词本内容变了（重新加载、切换），丢掉播放列表缓存 */
  refresh() {
    this.playlistCache = undefined;
    this.emitter.fire();
  }

  // ---- 内部 ----

  private cfg() {
    return vscode.workspace.getConfiguration('codevocab');
  }

  private settings(): DailySettings {
    const cfg = this.cfg();
    const num = (key: string, fallback: number, min: number, max = Infinity) => {
      const v = Math.floor(cfg.get<number>(key, fallback));
      return Number.isFinite(v) ? Math.min(Math.max(v, min), max) : fallback;
    };
    return {
      newWords: num('daily.newWords', DEFAULT_DAILY_SETTINGS.newWords, 0),
      maxReviews: num('daily.maxReviews', DEFAULT_DAILY_SETTINGS.maxReviews, 0),
      maxTotal: num('daily.maxTotal', DEFAULT_DAILY_SETTINGS.maxTotal, 1),
      order: cfg.get<string>('daily.order') === 'sequential' ? 'sequential' : 'random',
      dayStartHour: num('daily.dayStartHour', DEFAULT_DAILY_SETTINGS.dayStartHour, 0, 23),
    };
  }

  private createScheduler() {
    return new Scheduler({ requestRetention: this.cfg().get<number>('review.targetRetention', 0.9) });
  }

  private input(book: string, now: number): DailyInput | undefined {
    const bookWords = this.library.get(book);
    if (!bookWords) {
      return undefined;
    }
    return {
      now,
      book,
      bookWords: bookWords.map((w) => w.word),
      cards: this.cards.entries(),
      retrievability: (c) => this.scheduler.retrievability(c, now),
      settings: this.settings(),
    };
  }

  private setPlan(plan: DailyV1 | undefined) {
    if (JSON.stringify(plan) === JSON.stringify(this.plan)) {
      return;
    }
    this.plan = plan;
    this.playlistCache = undefined;
    this.emitter.fire();
  }

  /** 写回存储（和其他窗口合并），合并后的结果如果不同就更新 */
  private async save(replace = false) {
    if (!this.plan) {
      return;
    }
    this.setPlan(await saveDaily(this.ctx.globalState, this.plan, replace));
  }

  private syncFromStorage() {
    this.cards.reload();
    const stored = loadDaily(this.ctx.globalState);
    if (stored && (!this.plan || stored.date >= this.plan.date)) {
      this.setPlan(stored);
    }
    this.ensureToday();
  }

  /** 到下一个切日时刻自动换新的一天 */
  private scheduleDayChange() {
    clearTimeout(this.dayTimer);
    if (!this.enabled) {
      return;
    }
    const delay = dayEnd(Date.now(), this.settings().dayStartHour) - Date.now() + 1000;
    this.dayTimer = setTimeout(() => this.ensureToday(), Math.max(delay, 1000));
  }

  private onConfigChange(e: vscode.ConfigurationChangeEvent) {
    if (e.affectsConfiguration('codevocab.review.targetRetention')) {
      this.scheduler = this.createScheduler();
    }
    if (e.affectsConfiguration('codevocab.daily.enabled') || e.affectsConfiguration('codevocab.daily.dayStartHour')) {
      this.ensureToday();
      this.refresh();
      return;
    }
    const plan = this.today();
    if (!plan) {
      // 比如刚开启每日任务
      if (e.affectsConfiguration('codevocab')) {
        this.ensureToday();
        this.refresh();
      }
      return;
    }
    const bookChanged =
      (e.affectsConfiguration('codevocab.daily.wordbook') ||
        e.affectsConfiguration('codevocab.builtinWordbook') ||
        e.affectsConfiguration('codevocab.wordbookPath')) &&
      this.taskBook() !== plan.book;
    const amountChanged = ['newWords', 'maxReviews', 'maxTotal', 'order'].some((k) =>
      e.affectsConfiguration(`codevocab.daily.${k}`),
    );
    if (bookChanged || amountChanged) {
      void this.offerRegenerate(bookChanged);
    }
  }

  private async offerRegenerate(bookChanged: boolean) {
    // 在设置界面里改数字时每按一个键都会触发一次，只弹一个提示
    if (this.offeringRegenerate) {
      return;
    }
    this.offeringRegenerate = true;
    try {
      const what = bookChanged ? `每日任务的单词本换成了「${this.bookName(this.taskBook())}」` : '每日任务的设置改了';
      const choice = await vscode.window.showInformationMessage(
        `CodeVocab：${what}，从明天开始生效。`,
        '现在重新生成今日任务',
      );
      if (choice) {
        await this.regenerate();
      }
    } finally {
      this.offeringRegenerate = false;
    }
  }

  private bookName(id: string): string {
    return bookDisplayName(id);
  }
}

function toDictationItem(w: Word, book: string): DictationItem {
  return {
    key: cardKey(w.word),
    word: w.word,
    variants: w.variants,
    meaning: w.meaning,
    pos: w.pos,
    phonetic: formatPhonetic(w) || undefined,
    speak: w.speak,
    book,
  };
}
