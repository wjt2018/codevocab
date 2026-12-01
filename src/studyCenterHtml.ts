/**
 * 学习中心的网页：今日概览、听写、编译风格的结果页。
 * 所有状态都在插件端，网页只负责显示、朗读、计时和收集输入。插件发来 state 消息，网页按它重画。
 * 用浏览器自带的 speechSynthesis 朗读；网页每次重建后都要用户先点一下才能出声。
 */
export function getStudyCenterHtml(nonce: string): string {
  return /* html */ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 24px 32px; max-width: 760px; margin: 0 auto; }
  h1 { font-size: 1.4em; font-weight: 600; margin: 0 0 16px; }
  .muted { opacity: .7; }
  .warn { color: var(--vscode-errorForeground); }
  [hidden] { display: none !important; }
  button {
    padding: 6px 14px; border: none; cursor: pointer; font-size: 1em;
    background: var(--vscode-button-background); color: var(--vscode-button-foreground);
  }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button:disabled { opacity: .5; cursor: default; }
  .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  kbd {
    font-family: var(--vscode-editor-font-family); font-size: .85em; padding: 0 4px; border-radius: 3px;
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.4)); opacity: .8;
  }

  /* 概览 */
  .stats { display: flex; gap: 32px; margin: 8px 0 4px; }
  .stat .num { font-size: 2em; font-weight: 600; }
  .stat .label { opacity: .7; }

  /* 听写 */
  .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
  .bar { flex: 1; height: 4px; margin-right: 16px; background: var(--vscode-panel-border, rgba(128,128,128,.3)); }
  .bar > div { height: 100%; background: var(--vscode-progressBar-background, var(--vscode-button-background)); }
  .prompt { font-size: 1.5em; line-height: 1.5; margin-bottom: 4px; }
  .pos { opacity: .7; margin-right: .4em; }
  .kindLabel { font-size: .9em; opacity: .7; margin-bottom: 8px; }
  #answer {
    width: 100%; box-sizing: border-box; margin-top: 16px; padding: 8px 10px; font-size: 1.6em;
    font-family: var(--vscode-editor-font-family);
    background: var(--vscode-input-background); color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent);
  }
  #answer:focus { outline: 1px solid var(--vscode-focusBorder); }
  #hint { font-family: var(--vscode-editor-font-family); font-size: 1.3em; letter-spacing: .3em; margin-top: 8px; min-height: 1.4em; }
  #feedback { margin-top: 16px; min-height: 3em; font-size: 1.1em; line-height: 1.6; }
  .ok { color: var(--vscode-testing-iconPassed, #3fb950); }
  .bad { color: var(--vscode-testing-iconFailed, #f85149); }
  .diff { font-family: var(--vscode-editor-font-family); font-size: 1.4em; }
  .diff .extra { text-decoration: line-through; color: var(--vscode-testing-iconFailed, #f85149); }
  .diff .missing { background: var(--vscode-diffEditor-insertedTextBackground, rgba(63,185,80,.3)); text-decoration: underline; }
  #gate { margin-top: 24px; }

  /* 结果页 */
  pre.log {
    font-family: var(--vscode-editor-font-family); font-size: var(--vscode-editor-font-size);
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,.1)); padding: 12px 16px; line-height: 1.6;
    white-space: pre-wrap; overflow-x: auto;
  }
  .log .ok { color: var(--vscode-testing-iconPassed, #3fb950); }
  .log .err { color: var(--vscode-testing-iconFailed, #f85149); }
  .log .warnc { color: var(--vscode-testing-iconQueued, #d29922); }
  .log .dim { opacity: .6; }
</style>
</head>
<body>

<!-- 今日概览 -->
<section id="overview" hidden>
  <h1>今日任务 <span class="muted" id="ovDate"></span></h1>
  <p class="warn" id="ovReason" hidden></p>
  <div id="ovStats" class="stats">
    <div class="stat"><div class="num" id="ovNew">0/0</div><div class="label">新词</div></div>
    <div class="stat"><div class="num" id="ovReview">0/0</div><div class="label">复习</div></div>
  </div>
  <p id="ovDone" class="ok" hidden>✔ 今日任务全部完成</p>
  <div class="buttons">
    <button id="ovStart">开始听写</button>
    <button id="ovMore" class="secondary" hidden>再来 10 个新词</button>
    <button id="ovCurrent" class="secondary">听写当前单词</button>
    <button id="ovLast" class="secondary" hidden>查看上一组结果</button>
  </div>
  <p class="muted" style="margin-top:24px">听写时：<kbd>Enter</kbd> 提交 / 继续 · <kbd>Ctrl</kbd>+<kbd>Space</kbd> 重播 · <kbd>Ctrl</kbd>+<kbd>H</kbd> 提示 · <kbd>Esc</kbd> 退出</p>
</section>

<!-- 听写 -->
<section id="dictation" hidden>
  <div class="top">
    <div class="bar"><div id="barFill" style="width:0"></div></div>
    <span id="progress" class="muted"></span>
    <button id="exit" class="secondary" style="margin-left:12px" title="Esc">退出</button>
  </div>
  <div class="kindLabel"><span id="kindLabel"></span> <button id="switchKind" class="secondary" style="margin-left:8px;padding:2px 8px;font-size:.95em"></button></div>
  <div class="kindLabel" id="voiceList" hidden></div>
  <div class="prompt"><span class="pos" id="pos"></span><span id="meaning"></span></div>
  <div class="buttons" id="audioButtons" style="margin-top:8px">
    <button id="replay" class="secondary" title="Ctrl+Space">🔊 重播</button>
    <button id="slow" class="secondary">🐢 慢速</button>
  </div>
  <div id="gate" hidden>
    <button id="gateBtn">▶ 开始</button>
    <span class="muted">（系统要求先点一下，才能播放声音）</span>
  </div>
  <input id="answer" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="写出听到的单词，按 Enter 提交">
  <div id="hint" class="muted"></div>
  <div class="buttons">
    <button id="hintBtn" class="secondary" title="Ctrl+H">提示</button>
    <button id="skipBtn" class="secondary">我不会</button>
    <button id="submitBtn" title="Enter">提交</button>
  </div>
  <div id="feedback"></div>
</section>

<!-- 结果页 -->
<section id="result" hidden>
  <pre class="log" id="log"></pre>
  <p class="muted" id="practiceNote" hidden>这是练习：结果不会改变复习安排。</p>
  <div class="buttons">
    <button id="rebuild">重新编译</button>
    <button id="continue" class="secondary">继续听写</button>
    <button id="back" class="secondary">返回概览</button>
  </div>
</section>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const synth = window.speechSynthesis;
  const $ = (id) => document.getElementById(id);
  const post = (m) => vscode.postMessage(m);

  let S = null;              // 插件发来的最新状态
  let unlocked = false;      // 用户点过 / 按过键，可以出声了
  let qid = null;            // 当前题目的 id，变了就是新题
  let startAt = null;        // 计时起点：发音结束（看中文写英文时是出题）
  let autoNext = null;       // 答对后自动进入下一题的定时器
  let spokenReveal = null;   // 已经为哪道题朗读过答案
  let noVoiceSent = false;
  let lastKind = null;       // 上次渲染时的题型，切换到听音写词时要重新朗读
  const alive = new Set();   // 保留 utterance 引用，避免被回收后 onend 不触发

  // ---- 朗读 ----
  const normLang = (v) => v.lang.toLowerCase().replace('_', '-');
  function pickVoice(lang) {
    const voices = synth.getVoices();
    const prefix = lang.toLowerCase().split('-')[0];
    return voices.find((v) => normLang(v) === lang.toLowerCase()) || voices.find((v) => normLang(v).startsWith(prefix));
  }
  function say(text, slow) {
    return new Promise((resolve) => {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const lang = (S && S.speech.lang) || 'en-US';
      u.lang = lang;
      const v = pickVoice(lang);
      if (v) u.voice = v;
      const rate = (S && S.speech.rate) || 0.9;
      u.rate = slow ? Math.max(0.5, rate * 0.6) : rate;
      alive.add(u);
      const done = () => { alive.delete(u); resolve(); };
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
    });
  }
  // 语音列表是异步加载的，刚打开页面时可能只有一部分。
  // 收到 voiceschanged 或者页面打开满 3 秒后，才认为列表加载完了，再判断有没有英文语音。
  let voicesSettled = false;
  const hasEnglish = () => synth.getVoices().some((v) => normLang(v).startsWith('en'));
  function checkVoice() {
    if (!voicesSettled || !S || !S.question || S.question.answered) return;
    const q = S.question;
    if (q.kind === 'listen' && !noVoiceSent && synth.getVoices().length && !hasEnglish()) {
      noVoiceSent = true;
      post({ type: 'noVoice' });
    } else if (q.kind === 'read' && q.kindReason === 'noVoice' && hasEnglish()) {
      // 之前误判了：英文语音后来加载出来了，自动切回听音写词
      post({ type: 'setKind', kind: 'listen' });
    }
  }
  function settleVoices() {
    voicesSettled = true;
    checkVoice();
    if (S && S.screen === 'dictation') render();
  }
  synth.onvoiceschanged = settleVoices;
  setTimeout(settleVoices, 3000);

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    synth.speak(new SpeechSynthesisUtterance(''));
  }
  document.addEventListener('mousedown', unlock, true);

  // ---- 画面 ----
  function showScreen(name) {
    for (const id of ['overview', 'dictation', 'result']) $(id).hidden = id !== name;
  }

  function render() {
    if (!S) return;
    showScreen(S.screen);
    if (S.screen === 'overview') renderOverview();
    else if (S.screen === 'dictation' && S.question) renderQuestion();
    else if (S.screen === 'result' && S.result) renderResult();
  }

  function renderOverview() {
    const o = S.overview;
    const c = o.counts;
    $('ovDate').textContent = o.date || '';
    $('ovReason').hidden = !o.reason;
    $('ovReason').textContent = o.reason || '';
    $('ovStats').hidden = !!o.reason;
    $('ovNew').textContent = c.newDone + '/' + c.newTotal;
    $('ovReview').textContent = c.reviewDone + '/' + c.reviewTotal;
    const total = c.newTotal + c.reviewTotal;
    const allDone = !o.reason && total > 0 && o.remaining === 0;
    $('ovDone').hidden = !allDone;
    $('ovStart').hidden = !!o.reason || allDone;
    $('ovStart').disabled = o.remaining === 0;
    $('ovStart').textContent = '开始听写（还有 ' + o.remaining + ' 个，每组 ' + Math.min(o.batchSize, Math.max(o.remaining, 1)) + ' 个）';
    $('ovMore').hidden = !!o.reason || !allDone;
    $('ovCurrent').hidden = !o.current;
    $('ovCurrent').textContent = '听写当前单词：' + (o.current || '');
    $('ovLast').hidden = !S.result;
  }

  function renderQuestion() {
    const q = S.question;
    const isNew = q.id !== qid;
    if (isNew) {
      qid = q.id;
      clearTimeout(autoNext);
      autoNext = null;
      startAt = null;
      $('answer').value = '';
    }
    $('barFill').style.width = Math.round(((q.index - (q.answered ? 0 : 1)) / q.total) * 100) + '%';
    $('progress').textContent = (q.retest ? '组末重考 ' : '') + q.index + ' / ' + q.total + (q.practice ? ' · 练习' : '');
    const listen = q.kind === 'listen';
    const REASONS = { muted: '（发音面板已静音）', noVoice: '（系统里没有找到英文语音）', chosen: '' };
    $('kindLabel').textContent =
      (q.retest ? '组末重考，不改变评分 · ' : '') + (listen ? '听音写词' : '看中文写英文' + (REASONS[q.kindReason] || ''));
    $('switchKind').textContent = listen ? '改为看中文写英文' : '🔊 改为听音写词';
    $('switchKind').hidden = q.answered;
    // 判断为没有英文语音时，列出浏览器实际看到的语音，方便排查
    $('voiceList').hidden = q.kindReason !== 'noVoice';
    if (q.kindReason === 'noVoice') {
      const list = synth.getVoices().map((v) => v.name + '（' + v.lang + '）');
      $('voiceList').textContent = '检测到的语音：' + (list.join('、') || '无');
    }
    // 刚从看中文写英文切到听音写词：重新计时并朗读
    const switchedToListen = !isNew && lastKind === 'read' && listen && !q.answered;
    lastKind = q.kind;
    if (switchedToListen) {
      startAt = null;
      if (unlocked) speakQuestion();
    }
    $('pos').textContent = q.pos;
    $('meaning').textContent = q.meaning;
    $('audioButtons').hidden = !listen;
    $('hint').textContent = q.hint || '';
    $('answer').disabled = q.answered;
    $('hintBtn').disabled = q.answered;
    $('skipBtn').disabled = q.answered;
    $('submitBtn').textContent = q.answered ? '下一题' : '提交';
    renderFeedback(q);

    const needGate = listen && !unlocked && !q.answered;
    $('gate').hidden = !needGate;
    if (isNew && !q.answered) {
      if (!listen) startAt = performance.now();
      else if (!needGate) speakQuestion();
    }
    if (!q.answered && !needGate) $('answer').focus();
    checkVoice();
  }

  async function speakQuestion() {
    const q = S && S.question;
    if (!q) return;
    const id = q.id;
    await say(q.speak, false);
    if (qid === id && startAt === null) startAt = performance.now();
  }

  function elapsed() {
    return startAt === null ? 0 : Math.round(performance.now() - startAt);
  }

  function renderFeedback(q) {
    const box = $('feedback');
    box.textContent = '';
    const f = q.feedback;
    if (!f) return;
    if (f.outcome === 'correct') {
      line(box, 'ok', '✔ ' + q.word + (q.phonetic ? '  ' + q.phonetic : ''));
      if (!autoNext) autoNext = setTimeout(() => post({ type: 'next' }), 800);
    } else if (f.outcome === 'retry') {
      line(box, 'bad', '✖ 不对，再试一次' + (f.related ? '（你写的' + f.related + '）' : ''));
      $('answer').select();
    } else if (f.outcome === 'wrong') {
      const d = document.createElement('div');
      d.className = 'diff';
      for (const p of f.diff) {
        const span = document.createElement('span');
        if (p.op !== 'same') span.className = p.op;
        span.textContent = p.text;
        d.appendChild(span);
      }
      if (f.diff.length) box.appendChild(d);
      line(box, '', '正确答案：' + q.word + (q.phonetic ? '  ' + q.phonetic : ''));
      if (f.related) line(box, 'muted', '你写的' + f.related);
      line(box, 'muted', '按 Enter 继续');
      if (spokenReveal !== q.id && q.kind === 'listen' && unlocked) {
        spokenReveal = q.id;
        say(q.speak, false);
      }
    }
  }

  function line(parent, cls, text) {
    const el = document.createElement('div');
    if (cls) el.className = cls;
    el.textContent = text;
    parent.appendChild(el);
  }

  function formatDuration(ms) {
    const s = Math.round(ms / 1000);
    return s >= 60 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : s + 's';
  }

  function renderResult() {
    const r = S.result;
    const log = $('log');
    log.textContent = '';
    const add = (cls, text) => {
      const span = document.createElement('span');
      if (cls) span.className = cls;
      span.textContent = text;
      log.appendChild(span);
    };
    add('dim', '> codevocab build ' + (r.practice ? '--retry' : '--today') + '\\n');
    const width = Math.max(8, ...r.results.map((x) => x.word.length)) + 2;
    for (const x of r.results) {
      const name = x.word.padEnd(width);
      if (x.grade === 1) {
        add('err', '  ✖ ');
        add('', name);
        add('err', x.skipped && !x.wrongAnswer ? 'error: skipped' : "error: expected '" + x.word + "', found '" + (x.wrongAnswer || '') + "'");
      } else if (x.grade === 2) {
        add('warnc', '  ⚠ ');
        add('', name);
        add('warnc', x.hintLevel ? 'warning: hint used' : 'warning: fixed after ' + x.wrongTries + ' retry');
      } else {
        add('ok', '  ✔ ');
        add('', name);
        if (x.grade === 4) add('dim', '(fast)');
      }
      add('', '\\n');
    }
    add('', '\\n');
    const time = ' in ' + formatDuration(r.durationMs);
    const warnText = r.warnings + ' warning' + (r.warnings === 1 ? '' : 's');
    if (r.errors) {
      add('err', 'Build failed: ' + r.errors + ' error' + (r.errors === 1 ? '' : 's') + ', ' + warnText + ' (' + r.passed + '/' + r.total + ' passed)' + time);
    } else {
      add('ok', '✔ Build succeeded, 0 errors, ' + warnText + ' (' + r.passed + '/' + r.total + ' passed)' + time);
    }
    $('practiceNote').hidden = !r.practice;
    $('rebuild').hidden = !r.failed;
    $('rebuild').textContent = '重新编译（练 ' + r.failed + ' 个错词）';
    const remaining = S.overview.remaining;
    $('continue').hidden = !remaining || !!S.overview.reason;
    $('continue').textContent = '继续听写（还有 ' + remaining + ' 个）';
  }

  // ---- 操作 ----
  function submitOrNext() {
    const q = S && S.question;
    if (!q) return;
    if (q.answered) {
      clearTimeout(autoNext);
      post({ type: 'next' });
      return;
    }
    const answer = $('answer').value;
    if (!answer.trim()) return;
    post({ type: 'submit', answer, elapsedMs: elapsed() });
  }

  $('submitBtn').addEventListener('click', submitOrNext);
  $('hintBtn').addEventListener('click', () => post({ type: 'hint' }));
  $('switchKind').addEventListener('click', () => {
    unlock();
    post({ type: 'setKind', kind: S.question.kind === 'listen' ? 'read' : 'listen' });
  });
  $('skipBtn').addEventListener('click', () => post({ type: 'skip', elapsedMs: elapsed() }));
  $('exit').addEventListener('click', () => post({ type: 'exit' }));
  $('replay').addEventListener('click', () => { unlock(); say(S.question.speak, false); $('answer').focus(); });
  $('slow').addEventListener('click', () => { unlock(); say(S.question.speak, true); $('answer').focus(); });
  $('gateBtn').addEventListener('click', () => {
    unlock();
    $('gate').hidden = true;
    speakQuestion();
    $('answer').focus();
  });
  $('ovStart').addEventListener('click', () => { unlock(); post({ type: 'startDaily' }); });
  $('ovCurrent').addEventListener('click', () => { unlock(); post({ type: 'startCurrent' }); });
  $('ovMore').addEventListener('click', () => post({ type: 'moreNewWords' }));
  $('ovLast').addEventListener('click', () => { S.screen = 'result'; render(); });
  $('rebuild').addEventListener('click', () => { unlock(); post({ type: 'rebuild' }); });
  $('continue').addEventListener('click', () => { unlock(); post({ type: 'startDaily' }); });
  $('back').addEventListener('click', () => post({ type: 'overview' }));

  document.addEventListener('keydown', (e) => {
    if (!S) return;
    if (S.screen === 'dictation') {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!$('gate').hidden) { $('gateBtn').click(); return; }
        unlock();
        submitOrNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        post({ type: 'exit' });
      } else if (e.ctrlKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        unlock();
        if (S.question && S.question.kind === 'listen') say(S.question.speak, false);
      } else if (e.ctrlKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        post({ type: 'hint' });
      }
    } else if (S.screen === 'result' && e.key === 'Enter') {
      e.preventDefault();
      if (!$('continue').hidden) $('continue').click();
      else $('back').click();
    }
  });

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'state') {
      S = e.data;
      render();
    }
  });

  post({ type: 'ready' });
</script>
</body>
</html>`;
}
