/**
 * 发音面板的网页。用浏览器自带的 Web Speech API（speechSynthesis）朗读。
 * 插件发来 speak / stop / show 消息，网页读完一个单词后回复 done。
 * 面板里的跳转控件发送 jump / jumpIndex / goTo 消息给插件，
 * 单词本下拉框发送 selectBook / importBook 消息给插件。
 * 开启每日任务时，播放范围切换发送 playMode 消息给插件。
 */
export function getWebviewHtml(nonce: string): string {
  return /* html */ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 8px 12px; }
  .word { font-size: 1.8em; font-weight: 600; }
  .phonetic { opacity: .7; margin-left: .5em; font-size: .6em; font-weight: normal; }
  .meaning { margin-top: 4px; font-size: 1.1em; white-space: pre-line; line-height: 1.5; }
  .definition { margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35)); white-space: pre-line; line-height: 1.5; opacity: .85; }
  .definition[hidden] { display: none; }
  .muted { opacity: .65; font-size: .9em; }
  .warn { color: var(--vscode-errorForeground); }
  button {
    margin-top: 8px; padding: 4px 12px; border: none; cursor: pointer;
    background: var(--vscode-button-background); color: var(--vscode-button-foreground);
  }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button:disabled { opacity: .5; cursor: default; }
  .controls { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 4px; }
  .controls button { margin-top: 0; min-width: 72px; }
  #play { min-width: 96px; }
  .jump { margin: 4px 0 12px; max-width: 520px; }
  .jump input[type=range] { width: 100%; accent-color: var(--vscode-button-background); }
  .row { display: flex; gap: 6px; align-items: center; margin-top: 6px; }
  .row button { margin-top: 0; white-space: nowrap; }
  .row input[type=text] {
    flex: 1; min-width: 0; padding: 4px 6px;
    background: var(--vscode-input-background); color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, transparent);
  }
  .row input[type=text]:focus { outline: 1px solid var(--vscode-focusBorder); }
  .book { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; font-size: .9em; }
  .book select {
    padding: 3px 4px; max-width: 260px;
    background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border, transparent);
  }
  .book select:focus { outline: 1px solid var(--vscode-focusBorder); }
  .mode { display: inline-flex; margin-left: 8px; }
  .mode[hidden], #enableDaily[hidden] { display: none; }
  #enableDaily { margin: 0 0 0 8px; padding: 3px 10px; }
  .mode button { margin-top: 0; padding: 3px 10px; border-radius: 0; }
  .mode button:first-child { border-radius: 2px 0 0 2px; }
  .mode button:last-child { border-radius: 0 2px 2px 0; }
</style>
</head>
<body>
  <div class="book">
    <label for="book" class="muted">单词本</label>
    <select id="book" title="切换单词本"></select>
    <span class="mode" id="mode" hidden>
      <button id="modeDaily" class="secondary" title="只在今日任务的词里循环播放">今日任务</button>
      <button id="modeBook" class="secondary" title="按顺序播放整本单词本">整本单词本</button>
    </span>
    <button id="enableDaily" class="secondary" hidden title="每天抽一批新词，加上到期要复习的词，只在这些词里循环播放">📅 开启每日任务</button>
  </div>
  <div class="word"><span id="word">—</span><span class="phonetic" id="phonetic"></span></div>
  <div class="meaning" id="meaning"></div>
  <div class="definition" id="definition" lang="en" hidden></div>
  <p class="muted" id="progress"></p>
  <div class="controls">
    <button id="prev" class="secondary" title="上一个（Ctrl+Alt+[）">⏮ 上一个</button>
    <button id="play" title="播放 / 暂停（Ctrl+Alt+P）">▶ 播放</button>
    <button id="next" class="secondary" title="下一个（Ctrl+Alt+]）">下一个 ⏭</button>
    <button id="mute" class="secondary" title="静音时单词照常轮播，只是不发声（Ctrl+Alt+M）">🔇 静音</button>
    <button id="visible" class="secondary" title="显示 / 隐藏状态栏单词（Ctrl+Alt+H）">隐藏状态栏</button>
    <button id="accent" class="secondary" title="切换朗读口音（美音 / 英音）">口音：美音</button>
    <button id="dictation" title="在学习中心听写今日任务（Ctrl+Alt+D）">✍ 听写</button>
    <button id="curve" class="secondary" title="当前这个词的遗忘曲线（听写过才有）">📈 曲线</button>
  </div>
  <div class="jump">
    <input type="range" id="slider" min="1" max="1" value="1" title="拖动选择从第几个单词开始">
    <div class="row">
      <input type="text" id="target" placeholder="从哪里开始？输入序号、百分比或单词，如 500、50%、abandon">
      <button id="go">跳转</button>
      <button id="search" class="secondary" title="按单词或中文意思搜索">搜索…</button>
    </div>
  </div>
  <button id="unlock" hidden>启用发音并播放</button>
  <p class="muted" id="voices">正在检测系统语音…</p>
  <p class="muted">快捷键：Ctrl+Alt+P 播放/暂停 · Ctrl+Alt+M 静音 · Ctrl+Alt+H 显示/隐藏 · Ctrl+Alt+[ / ] 上一个/下一个 · Ctrl+Alt+G 跳转<br>播放开始后可以收起这个面板，不影响发音。</p>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const synth = window.speechSynthesis;
  const $ = (id) => document.getElementById(id);

  let voices = [];
  let accent = 'en-US';   // 朗读口音，由插件在 show 消息里发来（设置项 codevocab.accent）
  let token = 0;          // 每次 speak/stop 自增，用来作废旧的朗读
  const alive = new Set(); // 保留 utterance 引用，避免被回收后 onend 不触发（Chromium 的老问题）
  const ACCENT_NAMES = { 'en-US': '美式', 'en-GB': '英式' };

  const normLang = (v) => v.lang.toLowerCase().replace('_', '-');
  function exact(lang) {
    return voices.find(v => normLang(v) === lang.toLowerCase());
  }
  function pick(lang) {
    const prefix = lang.toLowerCase().split('-')[0];
    return exact(lang) || voices.find(v => normLang(v).startsWith(prefix));
  }
  function escapeHtml(s) {
    return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  function loadVoices() {
    voices = synth.getVoices();
    const en = pick(accent), zh = pick('zh-CN');
    const name = (v) => v ? escapeHtml(v.name) : '<span class="warn">未找到</span>';
    let enText = name(en);
    if (en && !exact(accent)) {
      enText += ' <span class="warn">（系统里没有' + ACCENT_NAMES[accent] + '英语语音，用这个代替）</span>';
    }
    $('voices').innerHTML = '英文语音（' + ACCENT_NAMES[accent] + '）：' + enText + '<br>中文语音：' + name(zh);
  }
  synth.onvoiceschanged = loadVoices;
  loadVoices();

  function say(text, lang, rate) {
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      const v = pick(lang);
      if (v) u.voice = v;
      u.rate = rate;
      alive.add(u);
      u.onend = () => { alive.delete(u); resolve(); };
      u.onerror = (e) => { alive.delete(u); reject(e.error || 'unknown'); };
      synth.speak(u);
    });
  }

  const wait = (ms) => new Promise(r => setTimeout(r, ms));

  async function speak(m) {
    const t = ++token;
    synth.cancel();
    try {
      await say(m.word, m.lang || 'en-US', m.rate);
      if (t !== token) return;
      if (m.speakMeaning && m.meaning) {
        await wait(300);
        if (t !== token) return;
        await say(m.meaning, 'zh-CN', m.rate);
        if (t !== token) return;
      }
      vscode.postMessage({ type: 'done', id: m.id });
    } catch (err) {
      if (t !== token || err === 'interrupted' || err === 'canceled') return;
      if (err === 'not-allowed') $('unlock').hidden = false;
      vscode.postMessage({ type: 'error', id: m.id, error: String(err) });
    }
  }

  // ---- 单词本下拉框 ----
  let bookSignature = '';
  let currentBookId = '';

  function renderBooks(book, builtinBooks) {
    if (!book || !builtinBooks) return;
    currentBookId = book.id;
    const signature = JSON.stringify([book, builtinBooks]);
    if (signature === bookSignature) return;  // 没变化就不重建，避免打断正在操作的下拉框
    bookSignature = signature;

    const select = $('book');
    select.textContent = '';
    const builtin = document.createElement('optgroup');
    builtin.label = '内置单词本';
    for (const [id, name] of Object.entries(builtinBooks)) {
      builtin.appendChild(new Option(name, id));
    }
    select.appendChild(builtin);

    const custom = document.createElement('optgroup');
    custom.label = '自定义';
    if (book.id.startsWith('custom:')) custom.appendChild(new Option('📄 ' + book.name, book.id));
    custom.appendChild(new Option('📂 从文件导入…', 'import'));
    select.appendChild(custom);

    select.value = book.id;
  }

  $('book').addEventListener('change', () => {
    const value = $('book').value;
    // 先恢复成当前单词本：切换成功后插件会发来新的状态；用户取消导入时也能保持原样
    $('book').value = currentBookId;
    if (value === currentBookId) return;
    if (value === 'import') vscode.postMessage({ type: 'importBook' });
    else vscode.postMessage({ type: 'selectBook', book: value });
  });

  let dragging = false;  // 拖动进度条时不要被插件发来的进度覆盖
  let lastShow = null;

  function show(m) {
    lastShow = m;
    if (m.accent && m.accent !== accent) {
      accent = m.accent;
      loadVoices();
    }
    const other = accent === 'en-GB' ? '美音' : '英音';
    $('accent').textContent = '口音：' + (accent === 'en-GB' ? '英音' : '美音');
    $('accent').title = '点击切换为' + other + '朗读';
    renderBooks(m.book, m.builtinBooks);
    const w = m.word;
    const slider = $('slider');
    slider.max = String(Math.max(m.total, 1));
    if (!dragging) slider.value = String(m.index + 1);
    for (const id of ['slider', 'target', 'go', 'search', 'prev', 'play', 'next']) $(id).disabled = !m.total;
    $('play').textContent = m.playing ? '⏸ 暂停' : '▶ 播放';
    $('visible').textContent = m.visible ? '隐藏状态栏' : '显示状态栏';
    $('mute').textContent = m.muted ? '🔊 取消静音' : '🔇 静音';
    $('word').textContent = w ? w.word : '单词本为空';
    $('phonetic').textContent = w && w.phoneticText ? w.phoneticText : '';
    $('meaning').textContent = w ? (w.detail || [w.pos, w.meaning].filter(Boolean).join(' ')) : '';
    $('definition').textContent = w && w.definition_en ? w.definition_en : '';
    $('definition').hidden = !(w && w.definition_en);
    const scope = m.daily && m.daily.active ? '今日任务 ' : '';
    $('progress').textContent = w ? (m.playing ? '▶ 播放中' : '⏸ 已暂停') + (m.muted ? ' · 🔇 静音' : '') + ' · ' + scope + '第 ' + (m.index + 1) + ' / ' + m.total + ' 个' : '';
    renderMode(m.daily);
  }

  // ---- 播放范围：今日任务 / 整本单词本（每日任务未开启时不显示） ----
  function renderMode(daily) {
    $('mode').hidden = !daily;
    $('enableDaily').hidden = !!daily;
    if (!daily) return;
    const active = daily.active;
    $('modeDaily').className = active ? '' : 'secondary';
    $('modeBook').className = active ? 'secondary' : '';
    $('modeDaily').textContent = daily.reason ? '今日任务' : '今日任务 ' + daily.done + '/' + daily.total;
    $('modeDaily').title = daily.reason || '只在今日任务的词里循环播放（已听写 ' + daily.done + ' / ' + daily.total + '）';
  }
  $('modeDaily').addEventListener('click', () => {
    if (lastShow && lastShow.daily && !lastShow.daily.active) vscode.postMessage({ type: 'playMode', mode: 'daily' });
  });
  $('enableDaily').addEventListener('click', () => vscode.postMessage({ type: 'enableDaily' }));
  $('modeBook').addEventListener('click', () => {
    if (lastShow && lastShow.daily && lastShow.daily.active) vscode.postMessage({ type: 'playMode', mode: 'book' });
  });

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type === 'speak') speak(m);
    else if (m.type === 'stop') { token++; synth.cancel(); }
    else if (m.type === 'show') show(m);
  });

  // ---- 控制按钮 ----
  const control = (action) => vscode.postMessage({ type: 'control', action });
  $('play').addEventListener('click', () => {
    // 点击本身就是用户手势，顺便解锁发音，避免被浏览器拦截
    if (lastShow && !lastShow.playing) synth.speak(new SpeechSynthesisUtterance(''));
    $('unlock').hidden = true;
    control('togglePlay');
  });
  $('prev').addEventListener('click', () => control('previous'));
  $('next').addEventListener('click', () => control('next'));
  $('visible').addEventListener('click', () => control('toggleVisible'));
  $('accent').addEventListener('click', () => control('toggleAccent'));
  $('dictation').addEventListener('click', () => control('dictation'));
  $('curve').addEventListener('click', () => control('curve'));
  $('mute').addEventListener('click', () => {
    if (lastShow && lastShow.muted) synth.speak(new SpeechSynthesisUtterance(''));  // 取消静音时顺便解锁发音
    control('toggleMute');
  });

  // ---- 跳转控件 ----
  $('slider').addEventListener('input', () => {
    dragging = true;
    if (lastShow) $('progress').textContent = '⇢ 松开后跳到第 ' + $('slider').value + ' / ' + lastShow.total + ' 个';
  });
  $('slider').addEventListener('change', () => {
    dragging = false;
    vscode.postMessage({ type: 'jumpIndex', index: Number($('slider').value) - 1 });
  });

  function jump() {
    const value = $('target').value.trim();
    if (!value) return;
    vscode.postMessage({ type: 'jump', value });
    $('target').value = '';
  }
  $('go').addEventListener('click', jump);
  $('target').addEventListener('keydown', (e) => { if (e.key === 'Enter') jump(); });
  $('search').addEventListener('click', () => vscode.postMessage({ type: 'goTo' }));

  // 如果发音被拦截（需要用户手势），点一下这个按钮就能解锁
  $('unlock').addEventListener('click', () => {
    synth.speak(new SpeechSynthesisUtterance(''));
    $('unlock').hidden = true;
    vscode.postMessage({ type: 'unlocked' });
  });

  vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
}
