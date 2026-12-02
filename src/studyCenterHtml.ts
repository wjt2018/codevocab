/**
 * 学习中心的网页：今日概览、复习列表、听写、编译风格的结果页。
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
  body.wide { max-width: 1040px; }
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

  /* 顶部标签 */
  .tabs { display: flex; gap: 4px; margin-bottom: 20px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3)); }
  .tabs button {
    background: none; color: var(--vscode-foreground); opacity: .7; padding: 6px 12px;
    border-bottom: 2px solid transparent; margin-bottom: -1px;
  }
  .tabs button:hover { background: none; opacity: 1; }
  .tabs button.on { opacity: 1; border-bottom-color: var(--vscode-focusBorder); }

  /* 概览 */
  .links { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .links button { padding: 3px 10px; font-size: .95em; }
  h2.group { font-size: 1em; font-weight: 600; margin: 24px 0 4px; opacity: .8; }
  table.today { width: 100%; border-collapse: collapse; }
  .today td { padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.2)); }
  .today td.mark { width: 1.5em; }
  .today td.word { font-family: var(--vscode-editor-font-family); white-space: nowrap; }
  .today td.meaning { opacity: .8; width: 100%; }
  .today td.play { text-align: right; }
  .today td.play button { padding: 1px 8px; }
  .today tr.done td.word, .today tr.done td.meaning { opacity: .5; }
  .stats { display: flex; gap: 32px; margin: 8px 0 4px; }

  /* 未来待复习量柱状图：颜色取主题的图表色，浅色和深色主题自动适配 */
  .fc svg { display: block; width: 100%; overflow: visible; }
  .fc text { fill: var(--vscode-foreground); font-size: 11px; font-family: var(--vscode-font-family); }
  .fc text.dim { opacity: .6; }
  .fc text.today { font-weight: 600; }
  .fc line { stroke: var(--vscode-panel-border, rgba(128,128,128,.4)); }
  .fc .first, .legend .sw.first { fill: var(--vscode-charts-orange, #d18616); background: var(--vscode-charts-orange, #d18616); }
  .fc .stable, .legend .sw.stable { fill: var(--vscode-charts-blue, #3794ff); background: var(--vscode-charts-blue, #3794ff); }
  /* 打卡热力图 */
  .hm rect.cell { fill: var(--vscode-charts-green, #388a34); }
  .hm rect.l0 { fill: var(--vscode-foreground); fill-opacity: .08; }
  .hm rect.l1 { fill-opacity: .3; }
  .hm rect.l2 { fill-opacity: .5; }
  .hm rect.l3 { fill-opacity: .75; }
  .hm rect.l4 { fill-opacity: 1; }
  .hm rect.today { stroke: var(--vscode-focusBorder); stroke-width: 1.5; }
  .legend .sw.hm0 { background: var(--vscode-foreground); opacity: .12; }
  .legend .sw.hm1, .legend .sw.hm2, .legend .sw.hm3, .legend .sw.hm4 { background: var(--vscode-charts-green, #388a34); margin-left: 0; }
  .legend .sw.hm1 { opacity: .3; } .legend .sw.hm2 { opacity: .5; } .legend .sw.hm3 { opacity: .75; }
  .legend .sw.hm0 { margin-left: 4px; }
  .legend.right { justify-content: flex-end; gap: 3px; }
  #ovWeek { margin: 4px 0 0; }
  .records { display: flex; flex-wrap: wrap; gap: 4px 24px; }
  .records b { font-weight: 600; }
  .log .rec { color: var(--vscode-charts-yellow, #bf8803); }
  .legend { display: flex; align-items: center; gap: 6px; font-size: .9em; margin-top: 4px; }
  .legend .sw { display: inline-block; width: 10px; height: 10px; margin-left: 12px; }
  .legend .sw:first-child { margin-left: 0; }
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
  #choices { display: flex; flex-direction: column; gap: 8px; margin-top: 16px; }
  #choices button {
    text-align: left; font-size: 1.15em; padding: 10px 14px;
    background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
    border: 1px solid transparent;
  }
  #choices button:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground); }
  #choices button:disabled { opacity: 1; cursor: default; }
  #choices button .num { opacity: .6; margin-right: .6em; font-family: var(--vscode-editor-font-family); }
  #choices button.right { border-color: var(--vscode-testing-iconPassed, #3fb950); color: var(--vscode-testing-iconPassed, #3fb950); }
  #choices button.wrong { border-color: var(--vscode-testing-iconFailed, #f85149); color: var(--vscode-testing-iconFailed, #f85149); }
  #choices button.dim { opacity: .5; }
  .word { font-family: var(--vscode-editor-font-family); }

  /* 复习列表 */
  #rvSummary { font-weight: normal; font-size: .75em; }
  .header { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; flex-wrap: wrap; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 12px 0; }
  .seg { display: inline-flex; gap: 2px; }
  .seg button.on { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  select, #rvSearch {
    padding: 5px 8px; font-size: 1em; font-family: inherit;
    background: var(--vscode-input-background); color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, var(--vscode-panel-border, rgba(128,128,128,.4)));
  }
  select { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); }
  #rvSearch { min-width: 180px; flex: 1; max-width: 280px; }
  table.rv { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .rv th, .rv td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,.2)); white-space: nowrap; }
  .rv th { font-weight: 600; position: sticky; top: 0; background: var(--vscode-editor-background); }
  .rv th[data-sort] { cursor: pointer; user-select: none; }
  .rv th[data-sort]:hover { color: var(--vscode-textLink-foreground); }
  .rv td.num, .rv th.num { text-align: right; }
  .rv td.meaning { white-space: normal; opacity: .8; max-width: 320px; }
  .rv td.word { font-family: var(--vscode-editor-font-family); }
  .rv tbody tr { cursor: pointer; }
  .rv tbody tr:hover { background: var(--vscode-list-hoverBackground); }
  .rv tbody tr.sel { background: var(--vscode-list-inactiveSelectionBackground); }
  .rv .chk { width: 1%; }
  .rv .warnc { color: var(--vscode-testing-iconQueued, #d29922); }
  .rv .bad { color: var(--vscode-testing-iconFailed, #f85149); }

  /* 遗忘曲线抽屉：从复习列表右侧滑出 */
  .rv td.curveBtn { width: 1%; }
  .rv td.curveBtn button { padding: 1px 8px; }
  .rv tbody tr.open td { box-shadow: inset 0 -1px var(--vscode-focusBorder), inset 0 1px var(--vscode-focusBorder); }
  .drawer {
    position: fixed; top: 0; right: 0; bottom: 0; width: min(580px, 100vw); box-sizing: border-box; overflow-y: auto; z-index: 10;
    padding: 20px 24px; background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
    border-left: 1px solid var(--vscode-widget-border, var(--vscode-panel-border, rgba(128,128,128,.4)));
    box-shadow: -6px 0 16px var(--vscode-widget-shadow, rgba(0,0,0,.25));
  }
  .drawerHead { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .drawerHead button { padding: 2px 10px; }
  #cvWord { font-size: 1.5em; font-weight: 600; }
  #cvMeaning { margin: 4px 0 12px; line-height: 1.5; }
  .cvStats { display: flex; flex-wrap: wrap; gap: 4px 20px; margin-bottom: 12px; }
  .cvStats b { font-weight: 600; }
  .cv .curve { fill: none; stroke: var(--vscode-foreground); stroke-opacity: .75; stroke-width: 1.75; }
  .cv .curve.future { stroke-dasharray: 4 4; stroke-opacity: .5; }
  .cv .jump { stroke: var(--vscode-foreground); stroke-opacity: .3; stroke-dasharray: 2 2; }
  .cv line.target { stroke: var(--vscode-charts-green, #388a34); stroke-dasharray: 6 3; }
  .cv text.target { fill: var(--vscode-charts-green, #388a34); }
  .cv .nowLine { stroke: var(--vscode-focusBorder); stroke-dasharray: 2 3; }
  .cv text.nowText { fill: var(--vscode-focusBorder); }
  .cv .grid { stroke: var(--vscode-panel-border, rgba(128,128,128,.25)); }
  .cv .duePt { fill: var(--vscode-editorWidget-background, var(--vscode-editor-background)); stroke: var(--vscode-foreground); stroke-width: 1.5; }
  .cv .pt { stroke: var(--vscode-editorWidget-background, var(--vscode-editor-background)); stroke-width: 1.5; }
  .g1 { fill: var(--vscode-charts-red, #e51400); color: var(--vscode-charts-red, #e51400); }
  .g2 { fill: var(--vscode-charts-yellow, #bf8803); color: var(--vscode-charts-yellow, #bf8803); }
  .g3 { fill: var(--vscode-charts-green, #388a34); color: var(--vscode-charts-green, #388a34); }
  .g4 { fill: var(--vscode-charts-blue, #1a85ff); color: var(--vscode-charts-blue, #1a85ff); }
  .legend .sw.g1, .legend .sw.g2, .legend .sw.g3, .legend .sw.g4 { border-radius: 50%; background: currentColor; }
  #cvLog td { white-space: nowrap; font-variant-numeric: tabular-nums; }
  #cvLog td.ans { font-family: var(--vscode-editor-font-family); white-space: normal; width: 100%; }

  /* 成就 */
  .achGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px; margin-top: 12px; }
  .ach {
    padding: 12px 14px; border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3)); border-radius: 4px;
    background: var(--vscode-editorWidget-background, transparent);
  }
  .ach .name { font-family: var(--vscode-editor-font-family); font-weight: 600; font-size: 1.05em; }
  .ach .icon { margin-right: 6px; }
  .ach .desc { opacity: .8; margin-top: 4px; line-height: 1.5; }
  .ach .when { opacity: .6; font-size: .9em; margin-top: 6px; }
  .ach.locked { opacity: .5; border-style: dashed; background: none; }
  .ach.unlocked { border-color: var(--vscode-charts-yellow, #bf8803); }

  /* 分享卡片 */
  #shareCanvas { display: block; max-width: 100%; margin-top: 8px; border-radius: 10px; }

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

<!-- 顶部标签：概览和复习列表时显示 -->
<nav class="tabs" id="tabs" hidden>
  <button data-tab="overview">今日任务</button>
  <button data-tab="review" id="tabReview">复习列表</button>
  <button data-tab="achievements" id="tabAch">成就</button>
</nav>

<!-- 今日概览 -->
<section id="overview" hidden>
  <h1>今日任务 <span class="muted" id="ovDate"></span></h1>
  <p class="warn" id="ovReason" hidden></p>
  <div class="buttons" id="ovEnableBox" hidden><button id="ovEnable">开启每日任务</button></div>
  <div id="ovStats" class="stats">
    <div class="stat"><div class="num" id="ovNew">0/0</div><div class="label">新词</div></div>
    <div class="stat"><div class="num" id="ovReview">0/0</div><div class="label">复习</div></div>
    <div class="stat" id="ovStreakBox" hidden><div class="num" id="ovStreak">0</div><div class="label" id="ovStreakLabel">连续打卡（天）</div></div>
  </div>
  <p class="muted" id="ovWeek" hidden></p>
  <p id="ovDone" class="ok" hidden>✔ 今日任务全部完成</p>
  <div class="buttons">
    <button id="ovStart">开始听写</button>
    <button id="ovMore" class="secondary" hidden>再来 10 个新词</button>
    <button id="ovCurrent" class="secondary">听写当前单词</button>
    <button id="ovLast" class="secondary" hidden>查看上一组结果</button>
  </div>
  <div class="links" id="ovLinks">
    <button id="ovRegenerate" class="secondary" title="按当前设置重新抽，已听写的保留">重新生成今日任务</button>
    <button id="ovSettings" class="secondary">每日任务设置</button>
  </div>
  <div id="ovForecast" hidden>
    <h2 class="group">未来 14 天要复习的词 <span class="muted" id="fcTotal"></span></h2>
    <div id="fcChart" class="fc"></div>
    <div class="legend muted"><span class="sw first"></span>第一次复习<span class="sw stable"></span>复习过的老词</div>
  </div>
  <div id="ovHeat" hidden>
    <h2 class="group">最近一年 <span class="muted" id="hmTotal"></span></h2>
    <div id="hmChart" class="fc hm"></div>
    <div class="buttons" style="margin-top:8px"><button id="ovShare" class="secondary" title="把本周或本月的成绩做成图片或 Markdown">生成分享卡片</button></div>
    <div class="legend muted right">少<span class="sw hm0"></span><span class="sw hm1"></span><span class="sw hm2"></span><span class="sw hm3"></span><span class="sw hm4"></span>多</div>
  </div>
  <div id="ovRecords" hidden>
    <h2 class="group">个人纪录</h2>
    <div class="records" id="recList"></div>
  </div>
  <div id="ovWords"></div>
  <p class="muted" style="margin-top:24px">听写时：<kbd>Enter</kbd> 提交 / 继续 · <kbd>1</kbd>–<kbd>4</kbd> 选择 · <kbd>Ctrl</kbd>+<kbd>Space</kbd> 重播 · <kbd>Ctrl</kbd>+<kbd>H</kbd> 提示 · <kbd>Esc</kbd> 退出</p>
</section>

<!-- 复习列表 -->
<section id="review" hidden>
  <div class="header">
    <h1>复习列表 <span class="muted" id="rvSummary"></span></h1>
  </div>
  <div class="toolbar">
    <span class="seg">
      <button class="secondary" data-filter="all">全部</button>
      <button class="secondary" data-filter="due" id="rvDueBtn">已到期</button>
      <button class="secondary" data-filter="lapsed" title="错过 2 次及以上">易错词</button>
    </span>
    <select id="rvBook"></select>
    <input id="rvSearch" type="search" placeholder="搜索单词或释义" spellcheck="false">
  </div>
  <div class="toolbar">
    <button id="rvDictate" disabled>听写所选</button>
    <button id="rvClear" class="secondary" hidden>取消勾选</button>
    <span class="muted" id="rvNote"></span>
  </div>
  <p class="muted" id="rvEmpty" hidden></p>
  <table class="rv" id="rvTable">
    <thead><tr>
      <th class="chk"><input type="checkbox" id="rvAll" title="全选当前筛选出的词"></th>
      <th data-sort="word" data-label="单词">单词</th>
      <th>释义</th>
      <th data-sort="r" data-label="记忆" class="num" title="现在还记得的概率（FSRS 估计）">记忆</th>
      <th data-sort="due" data-label="下次复习">下次复习</th>
      <th data-sort="reps" data-label="复习" class="num">复习</th>
      <th data-sort="lapses" data-label="错误" class="num">错误</th>
      <th>词库</th>
      <th></th>
    </tr></thead>
    <tbody id="rvBody"></tbody>
  </table>
  <div class="buttons"><button id="rvMore" class="secondary" hidden></button></div>
</section>

<!-- 成就 -->
<section id="achievements" hidden>
  <h1>成就 <span class="muted" id="achSummary"></span></h1>
  <div class="achGrid" id="achGrid"></div>
</section>

<!-- 分享卡片 -->
<section id="share" hidden>
  <h1>分享卡片</h1>
  <div class="toolbar">
    <span class="seg">
      <button class="secondary" data-period="week">本周</button>
      <button class="secondary" data-period="month">本月</button>
    </span>
  </div>
  <canvas id="shareCanvas"></canvas>
  <div class="buttons">
    <button id="shareSave">保存 PNG…</button>
    <button id="shareCopy" class="secondary">复制 Markdown</button>
    <button id="shareBack" class="secondary">返回</button>
  </div>
  <p class="muted">卡片只在本机生成，不会上传。发到哪里由你决定。</p>
</section>

<!-- 单词遗忘曲线：复习列表上的抽屉 -->
<aside id="curve" class="drawer" hidden>
  <div class="drawerHead">
    <div><span id="cvWord" class="word"></span> <span class="muted" id="cvPhon"></span></div>
    <button id="cvClose" class="secondary" title="Esc">✕</button>
  </div>
  <div id="cvMeaning" class="muted"></div>
  <div id="cvStats" class="cvStats"></div>
  <div id="cvChart" class="fc cv"></div>
  <div class="legend muted"><span class="sw g1"></span>忘记<span class="sw g2"></span>困难<span class="sw g3"></span>良好<span class="sw g4"></span>简单</div>
  <p class="muted" id="cvMissing" hidden></p>
  <div class="buttons"><button id="cvDictate">听写这个词</button></div>
  <h2 class="group" id="cvLogTitle">听写记录</h2>
  <table class="today" id="cvLog"></table>
</aside>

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
  <div id="choices" hidden></div>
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
    for (const id of ['overview', 'review', 'achievements', 'share', 'dictation', 'result']) $(id).hidden = id !== name;
    document.body.classList.toggle('wide', name === 'review');
    const tabbed = name === 'overview' || name === 'review' || name === 'achievements';
    $('tabs').hidden = !tabbed;
    for (const b of document.querySelectorAll('[data-tab]')) b.classList.toggle('on', b.dataset.tab === name);
    if (S) $('tabReview').textContent = '复习列表' + (S.overview.cardCount ? '（' + S.overview.cardCount + '）' : '');
    if (S && S.stats) $('tabAch').textContent = '成就（' + Object.keys(S.stats.ach).filter((id) => S.achievements.some((a) => a.id === id)).length + '/' + S.achievements.length + '）';
  }

  function render() {
    if (!S) return;
    showScreen(S.screen);
    if (S.screen === 'overview') renderOverview();
    else if (S.screen === 'review' && S.review) renderReview();
    else if (S.screen === 'achievements' && S.stats) renderAchievements();
    else if (S.screen === 'share' && S.share) renderShare();
    else if (S.screen === 'dictation' && S.question) renderQuestion();
    else if (S.screen === 'result' && S.result) renderResult();
    $('curve').hidden = !(S.screen === 'review' && S.curve);
    if (!$('curve').hidden) renderCurve();
  }

  function renderOverview() {
    const o = S.overview;
    const c = o.counts;
    $('ovDate').textContent = o.date || '';
    $('ovReason').hidden = !o.reason;
    $('ovReason').textContent = o.enabled ? o.reason || '' : '每日任务没有开启：开启后每天从单词本里抽一批新词，加上到期要复习的词。';
    $('ovEnableBox').hidden = o.enabled;
    $('ovLinks').hidden = !!o.reason;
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
    renderForecast();
    renderStats();
    renderTodayWords(o.words || [], c);
  }

  // ---- 打卡、每周小结、个人纪录、热力图 ----
  function renderStats() {
    const st = S.stats;
    const has = !!st && st.hasData;
    $('ovStreakBox').hidden = !has;
    $('ovWeek').hidden = !has;
    $('ovHeat').hidden = !has;
    $('ovRecords').hidden = !has;
    if (!has) return;
    $('ovStreak').textContent = String(st.streak);
    $('ovStreakLabel').textContent = '连续打卡（天）' + (st.checkedToday ? ' · 今天 ✔' : '');
    $('ovStreakLabel').title = '完成当天的今日任务就算打卡（没开每日任务或当天没有任务时，听过单词就算）。每周可以漏 2 天，不断签。';
    $('ovWeek').textContent = weekText(st.week);
    renderRecords(st.records);
    renderHeatmap(st.heatmap, st.today);
  }

  function weekText(w) {
    const t = w.thisWeek, l = w.lastWeek;
    if (!t.answers) return l.answers ? '本周还没听写。上周听写了 ' + l.answers + ' 个词。' : '本周还没听写。';
    const rate = Math.round((t.passed / t.answers) * 100);
    let text = '本周听写 ' + t.answers + ' 个词，正确率 ' + rate + '%';
    if (l.answers) {
      const diff = rate - Math.round((l.passed / l.answers) * 100);
      text += diff > 0 ? '，比上周高 ' + diff + ' 个百分点' : diff < 0 ? '，比上周低 ' + -diff + ' 个百分点' : '，和上周一样';
    }
    return text + '。';
  }

  function renderRecords(r) {
    const box = $('recList');
    box.textContent = '';
    const item = (label, value, title) => {
      const span = document.createElement('span');
      span.append(label + ' ');
      const b = document.createElement('b');
      b.textContent = value;
      span.appendChild(b);
      if (title) span.title = title;
      box.appendChild(span);
    };
    if (r.accuracy) item('单组最高正确率', pct(r.accuracy.passed / r.accuracy.total) + '（' + r.accuracy.passed + '/' + r.accuracy.total + '）', '一组至少 5 个词；' + fullTime(r.accuracy.time));
    if (r.run) item('最长连对', r.run.n + ' 个', '连续没有评「忘记」的词数，可以跨组；' + fullTime(r.run.time));
    if (r.fastest) item('最快写对', r.fastest.word + ' ' + (r.fastest.ms / 1000).toFixed(1) + ' 秒', '拼写题一次写对、没用提示，至少 4 个字母；' + fullTime(r.fastest.time));
    $('ovRecords').hidden = !box.childNodes.length;
  }

  /** 热力图：一列一周（周一在上），颜色深浅表示当天听写的词数 */
  function renderHeatmap(days, today) {
    const box = $('hmChart');
    box.textContent = '';
    const active = days.filter((d) => d.answers > 0).length;
    const checked = days.filter((d) => d.checked).length;
    $('hmTotal').textContent = '听写 ' + active + ' 天，打卡 ' + checked + ' 天';
    const cols = Math.ceil(days.length / 7);
    const left = 22, top = 16;
    const width = Math.max(box.clientWidth, 280);
    const step = Math.max(6, Math.min(15, Math.floor((width - left) / cols)));
    const size = step - 2;
    const height = top + step * 7;
    const svg = svgEl(box, 'svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': '最近一年每天听写的词数' });
    ['一', '三', '五'].forEach((t, i) => svgEl(svg, 'text', { x: 0, y: top + step * (i * 2) + size - 1, class: 'dim' }, t));
    // 只画到最后一列，宽度不够时整体靠右，保证最近的日子能看到
    const x0 = cols * step <= width - left ? left : width - cols * step;
    let lastMonth = -1;
    days.forEach((d, i) => {
      const col = Math.floor(i / 7), row = i % 7;
      const x = x0 + col * step;
      if (x < left) return;
      const month = Number(d.date.slice(5, 7));
      if (row === 0 && month !== lastMonth) {
        if (lastMonth !== -1 || col === 0) svgEl(svg, 'text', { x, y: top - 4, class: 'dim' }, month + '月');
        lastMonth = month;
      }
      const n = d.answers;
      const level = n === 0 ? 0 : n < 10 ? 1 : n < 20 ? 2 : n < 40 ? 3 : 4;
      const g = svgEl(svg, 'g', {});
      svgEl(g, 'title', {}, d.date + '：' + (n ? '听写 ' + n + ' 个词' : '没有听写') + (d.checked ? ' · 已打卡' : ''));
      svgEl(g, 'rect', { class: 'cell l' + level + (d.date === today ? ' today' : ''), x, y: top + row * step, width: size, height: size, rx: 2 });
    });
  }

  // ---- 未来待复习量 ----
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(parent, tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  /** 柱状图：每天一根柱子，下段是第一次复习的词，上段是老词。宽度跟着页面走 */
  function renderForecast() {
    const days = S.overview.forecast || [];
    const box = $('fcChart');
    $('ovForecast').hidden = !S.overview.cardCount || !days.length;
    if ($('ovForecast').hidden) return;
    box.textContent = '';
    const total = days.reduce((n, d) => n + d.first + d.stable, 0);
    $('fcTotal').textContent = total ? '共 ' + total + ' 个' : '没有到期的词';
    const width = Math.max(box.clientWidth, 280);
    const height = 140;
    const top = 16, bottom = 20;
    const plot = height - top - bottom;
    const max = Math.max(1, ...days.map((d) => d.first + d.stable));
    const slot = width / days.length;
    const barW = Math.max(4, Math.min(28, slot * 0.6));
    const svg = svgEl(box, 'svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': '未来 14 天每天要复习的词数' });
    svgEl(svg, 'line', { x1: 0, x2: width, y1: top + plot + 0.5, y2: top + plot + 0.5 });
    days.forEach((d, i) => {
      const x = i * slot + (slot - barW) / 2;
      const n = d.first + d.stable;
      const hFirst = (d.first / max) * plot;
      const hStable = (d.stable / max) * plot;
      const g = svgEl(svg, 'g', {});
      const [, mm, dd] = d.date.split('-').map(Number);
      const label = i === 0 ? '今天' : i === 1 ? '明天' : mm + '/' + dd;
      svgEl(g, 'title', {}, (i === 0 ? '今天（含已过期）' : mm + ' 月 ' + dd + ' 日') + '：' + n + ' 个' +
        (n ? '（第一次复习 ' + d.first + '，老词 ' + d.stable + '）' : ''));
      // 整列都能悬停，柱子很矮时也好指
      svgEl(g, 'rect', { x: i * slot, y: 0, width: slot, height, fill: 'transparent' });
      if (hFirst) svgEl(g, 'rect', { class: 'first', x, y: top + plot - hFirst, width: barW, height: hFirst });
      if (hStable) svgEl(g, 'rect', { class: 'stable', x, y: top + plot - hFirst - hStable, width: barW, height: hStable });
      if (n) svgEl(g, 'text', { x: x + barW / 2, y: top + plot - hFirst - hStable - 4, 'text-anchor': 'middle' }, String(n));
      // 柱子太密时日期隔一个显示
      if (slot >= 34 || i % 2 === 0) {
        svgEl(g, 'text', { x: x + barW / 2, y: height - 4, 'text-anchor': 'middle', class: i === 0 ? 'today' : 'dim' }, label);
      }
    });
  }
  window.addEventListener('resize', () => {
    if (S && S.screen === 'overview') { renderForecast(); renderStats(); }
    if (S && S.screen === 'review' && S.curve) drawCurve(S.curve);
  });

  /** 今天的每个词，分新词和复习两组；点 ▶ 从这个词开始播放 */
  function renderTodayWords(words, c) {
    const box = $('ovWords');
    box.textContent = '';
    const groups = [
      ['new', '新词 ' + c.newDone + ' / ' + c.newTotal],
      ['review', '复习 ' + c.reviewDone + ' / ' + c.reviewTotal],
    ];
    for (const [kind, title] of groups) {
      const list = words.filter((w) => w.kind === kind);
      if (!list.length) continue;
      const h = document.createElement('h2');
      h.className = 'group';
      h.textContent = title;
      box.appendChild(h);
      const table = document.createElement('table');
      table.className = 'today';
      for (const w of list) {
        const tr = document.createElement('tr');
        if (w.done) tr.className = 'done';
        cell(tr, w.done ? '✔' : '○', 'mark ' + (w.done ? 'ok' : 'muted'), w.done ? '已听写' : '还没听写');
        cell(tr, w.word, 'word');
        cell(tr, [w.pos, w.meaning].filter(Boolean).join(' '), 'meaning');
        const td = document.createElement('td');
        td.className = 'play';
        const b = document.createElement('button');
        b.className = 'secondary';
        b.textContent = '▶';
        b.title = '从这个词开始播放今日任务';
        b.dataset.key = w.key;
        td.appendChild(b);
        tr.appendChild(td);
        table.appendChild(tr);
      }
      box.appendChild(table);
    }
  }

  // ---- 复习列表 ----
  const DAY = 86400000;
  function formatDue(row, now) {
    const d = new Date(row.due);
    const pad = (n) => String(n).padStart(2, '0');
    const date = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    if (row.excluded) return { text: '不再复习', cls: 'muted', title: '' };
    if (row.isDue) {
      const late = Math.floor((now - row.due) / DAY);
      return { text: late >= 1 ? '逾期 ' + late + ' 天' : '今天', cls: late >= 1 ? 'bad' : 'warnc', title: date };
    }
    const days = Math.ceil((row.due - now) / DAY);
    return { text: days <= 1 ? '明天' : days <= 30 ? days + ' 天后' : date, cls: '', title: date };
  }
  function formatR(r) {
    if (r === null) return { text: '—', cls: 'muted' };
    return { text: Math.round(r * 100) + '%', cls: r < 0.7 ? 'bad' : r < 0.85 ? 'warnc' : '' };
  }
  function cell(tr, text, cls, title) {
    const td = document.createElement('td');
    td.textContent = text;
    if (cls) td.className = cls;
    if (title) td.title = title;
    tr.appendChild(td);
  }

  function renderReview() {
    const v = S.review;
    const q = v.query;
    $('rvSummary').textContent = '共 ' + v.total + ' 个词 · ' + v.dueCount + ' 个已到期';
    for (const b of document.querySelectorAll('[data-filter]')) b.classList.toggle('on', b.dataset.filter === q.filter);
    $('rvDueBtn').textContent = '已到期（' + v.dueCount + '）';

    const sel = $('rvBook');
    sel.textContent = '';
    const opt = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; sel.appendChild(o); };
    opt('', '全部词库');
    for (const b of v.books) opt(b.book, b.name + '（' + b.count + '）');
    // 筛选的词库已经没有词了，也保留在下拉框里，否则看不出当前在筛选什么
    if (q.book && !v.books.some((b) => b.book === q.book)) opt(q.book, q.book + '（0）');
    sel.value = q.book;
    if (document.activeElement !== $('rvSearch')) $('rvSearch').value = q.search;

    $('rvDictate').disabled = !v.selectedCount;
    $('rvDictate').textContent = '听写所选（' + v.selectedCount + '）';
    $('rvClear').hidden = !v.selectedCount;
    const notes = [];
    if (v.matched !== v.total) notes.push('筛选出 ' + v.matched + ' 个');
    const hiddenSelected = v.selectedCount - v.selectedMatched;
    if (hiddenSelected > 0) notes.push('另有 ' + hiddenSelected + ' 个勾选的词不在当前筛选里');
    $('rvNote').textContent = notes.join(' · ');
    $('rvAll').checked = v.matched > 0 && v.selectedMatched === v.matched;
    $('rvAll').indeterminate = v.selectedMatched > 0 && v.selectedMatched < v.matched;

    for (const th of document.querySelectorAll('.rv th[data-sort]')) {
      th.textContent = th.dataset.label + (th.dataset.sort === q.sort ? (q.desc ? ' ▼' : ' ▲') : '');
    }

    $('rvEmpty').hidden = v.matched > 0;
    $('rvEmpty').textContent = v.total ? '没有符合条件的词。' : '还没有听写过的词。听写过的词会出现在这里，记得最不牢的排在最上面。';
    $('rvTable').hidden = !v.matched;

    const body = $('rvBody');
    body.textContent = '';
    for (const row of v.rows) {
      const tr = document.createElement('tr');
      tr.dataset.key = row.key;
      if (row.selected) tr.className = 'sel';
      const td = document.createElement('td');
      td.className = 'chk';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = row.selected;
      td.appendChild(box);
      tr.appendChild(td);
      cell(tr, row.word, 'word');
      cell(tr, row.meaning, 'meaning');
      const r = formatR(row.r);
      cell(tr, r.text, 'num ' + r.cls);
      const due = formatDue(row, v.now);
      cell(tr, due.text, due.cls, due.title);
      cell(tr, String(row.reps), 'num');
      cell(tr, String(row.lapses), 'num' + (row.lapses >= 2 ? ' bad' : ''));
      cell(tr, row.bookName, 'muted');
      const ctd = document.createElement('td');
      ctd.className = 'curveBtn';
      const cb = document.createElement('button');
      cb.className = 'secondary';
      cb.textContent = '📈';
      cb.title = '遗忘曲线';
      cb.dataset.curve = row.key;
      ctd.appendChild(cb);
      tr.appendChild(ctd);
      if (S.curve && S.curve.key === row.key) tr.classList.add('open');
      body.appendChild(tr);
    }
    const more = v.matched - v.rows.length;
    $('rvMore').hidden = more <= 0;
    $('rvMore').textContent = '显示更多（还有 ' + more + ' 个）';
  }

  // ---- 分享卡片 ----
  // 卡片用固定的深色配色，不跟编辑器主题走：发出去以后在哪里看都一样
  const CARD = {
    bg: '#0d1117', panel: '#161b22', text: '#e6edf3', dim: '#8b949e', green: '#3fb950', yellow: '#d29922',
    cells: ['#21262d', '#0e4429', '#006d32', '#26a641', '#39d353'],
  };
  function renderShare() {
    const sh = S.share[S.share.period];
    for (const b of document.querySelectorAll('[data-period]')) b.classList.toggle('on', b.dataset.period === sh.period);
    drawShareCard(sh);
  }

  function drawShareCard(sh) {
    const canvas = $('shareCanvas');
    const css = getComputedStyle(document.body);
    const sans = css.fontFamily || 'sans-serif';
    const mono = css.getPropertyValue('--vscode-editor-font-family').trim() || 'monospace';
    const W = 640, pad = 32, gap = 6;
    const rows = sh.calendar.length / 7;
    const cellW = (W - pad * 2 - gap * 6) / 7;
    const cellH = sh.period === 'week' ? 56 : 34;
    const H = pad + 22 + 44 + 84 + 22 + rows * (cellH + gap) + (sh.achievements.length ? 34 : 0) + 56 + pad;
    const scale = 2;
    canvas.width = W * scale;
    canvas.height = H * scale;
    canvas.style.width = W + 'px';
    const g = canvas.getContext('2d');
    g.scale(scale, scale);
    const text = (t, x, y, font, color, align) => {
      g.font = font;
      g.fillStyle = color;
      g.textAlign = align || 'left';
      g.fillText(t, x, y);
    };
    const round = (x, y, w, h, r, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.fill();
    };
    round(0, 0, W, H, 16, CARD.bg);

    let y = pad + 14;
    text('> codevocab stats --' + sh.period, pad, y, '14px ' + mono, CARD.dim);
    y += 40;
    const title = sh.period === 'week' ? '本周背单词成绩' : Number(sh.from.slice(5, 7)) + ' 月背单词成绩';
    text(title, pad, y, '600 26px ' + sans, CARD.text);
    text(sh.from.replace(/-/g, '.') + ' – ' + sh.to.replace(/-/g, '.'), W - pad, y, '14px ' + mono, CARD.dim, 'right');

    // 四个数字
    y += 26;
    const rate = sh.answers ? Math.round((sh.passed / sh.answers) * 100) + '%' : '—';
    const stats = [[String(sh.answers), '听写（词）'], [rate, '正确率'], [String(sh.checkedDays), '打卡（天）'], [String(sh.streak), '连续打卡（天）']];
    const boxW = (W - pad * 2 - 12 * 3) / 4;
    stats.forEach(([num, label], i) => {
      const x = pad + i * (boxW + 12);
      round(x, y, boxW, 70, 8, CARD.panel);
      text(num, x + 14, y + 38, '600 28px ' + sans, i === 1 ? CARD.green : CARD.text);
      text(label, x + 14, y + 58, '12px ' + sans, CARD.dim);
    });
    y += 84 + 16;

    // 日历：一行一周
    ['一', '二', '三', '四', '五', '六', '日'].forEach((d, i) => text(d, pad + i * (cellW + gap) + cellW / 2, y, '12px ' + sans, CARD.dim, 'center'));
    y += 8;
    sh.calendar.forEach((d, i) => {
      const x = pad + (i % 7) * (cellW + gap);
      const cy = y + Math.floor(i / 7) * (cellH + gap);
      if (d.outside) {
        g.strokeStyle = CARD.panel;
        g.lineWidth = 1;
        g.beginPath();
        g.roundRect(x + 0.5, cy + 0.5, cellW - 1, cellH - 1, 5);
        g.stroke();
        return;
      }
      const n = d.answers;
      const level = n === 0 ? 0 : n < 10 ? 1 : n < 20 ? 2 : n < 40 ? 3 : 4;
      round(x, cy, cellW, cellH, 5, CARD.cells[level]);
      text(String(Number(d.date.slice(8))), x + 7, cy + 15, '11px ' + mono, level >= 3 ? CARD.bg : CARD.dim);
      if (d.checked) text('✔', x + cellW - 7, cy + cellH - 8, '600 13px ' + sans, level >= 3 ? CARD.bg : CARD.green, 'right');
    });
    y += rows * (cellH + gap) + 6;

    if (sh.achievements.length) {
      y += 20;
      text('🏆 ' + sh.achievements.join(' · '), pad, y, '14px ' + sans, CARD.yellow);
      y += 14;
    }

    // 页脚：一行编译日志
    y += 32;
    const ok = sh.answers > 0;
    text(ok ? '✔ Build succeeded: ' + sh.answers + ' words, ' + rate + ' passed' : '○ Nothing to build yet', pad, y, '14px ' + mono, ok ? CARD.green : CARD.dim);
    text('CodeVocab · 码上背单词', W - pad, y, '13px ' + sans, CARD.dim, 'right');
  }

  // ---- 成就 ----
  function renderAchievements() {
    const ach = S.stats.ach;
    const list = S.achievements;
    const got = list.filter((a) => a.id in ach).length;
    $('achSummary').textContent = '已解锁 ' + got + ' / ' + list.length;
    const grid = $('achGrid');
    grid.textContent = '';
    // 解锁的在前（按解锁时间），没解锁的按清单顺序
    const sorted = [...list.filter((a) => a.id in ach).sort((a, b) => ach[a.id] - ach[b.id]), ...list.filter((a) => !(a.id in ach))];
    for (const a of sorted) {
      const on = a.id in ach;
      const card = document.createElement('div');
      card.className = 'ach ' + (on ? 'unlocked' : 'locked');
      const name = document.createElement('div');
      name.className = 'name';
      const icon = document.createElement('span');
      icon.className = 'icon';
      icon.textContent = on ? '🏆' : '🔒';
      name.append(icon, a.name);
      const desc = document.createElement('div');
      desc.className = 'desc';
      desc.textContent = a.desc;
      card.append(name, desc);
      if (on) {
        const when = document.createElement('div');
        when.className = 'when';
        when.textContent = '解锁于 ' + fullTime(ach[a.id]);
        card.appendChild(when);
      }
      grid.appendChild(card);
    }
  }

  // ---- 单词遗忘曲线 ----
  const GRADE_NAMES = { 1: '忘记', 2: '困难', 3: '良好', 4: '简单' };
  const KIND_NAMES = { listen: '听音写词', read: '看中文写英文', choice: '听音选义', wordChoice: '看英文选中文', pronounce: '选正确读音' };
  const pad2 = (n) => String(n).padStart(2, '0');
  const md = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate(); };
  const fullTime = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const pct = (r) => Math.round(r * 100) + '%';

  function renderCurve() {
    const c = S.curve;
    $('cvWord').textContent = c.word;
    $('cvPhon').textContent = c.phonetic;
    $('cvMeaning').textContent = [c.pos, c.meaning].filter(Boolean).join(' ');
    const stats = $('cvStats');
    stats.textContent = '';
    const stat = (label, value, cls) => {
      const span = document.createElement('span');
      span.append(label + ' ');
      const b = document.createElement('b');
      b.textContent = value;
      if (cls) b.className = cls;
      span.appendChild(b);
      stats.appendChild(span);
    };
    const r = formatR(c.r);
    stat('现在记得', r.text, r.cls);
    const due = formatDue({ due: c.due, excluded: c.excluded, isDue: c.isDue }, c.now);
    stat('下次复习', due.text, due.cls);
    stat('复习', c.reps + ' 次');
    stat('忘记', c.lapses + ' 次', c.lapses >= 2 ? 'bad' : '');
    $('cvMissing').hidden = !c.missing;
    $('cvMissing').textContent = '有 ' + c.missing + ' 次听写不在这台电脑的记录里（比如在别的电脑上听写的：复习卡片会同步，听写记录不会），曲线上没有这几次的点。';
    drawCurve(c);

    $('cvLogTitle').textContent = '听写记录（' + c.points.length + '）';
    const table = $('cvLog');
    table.textContent = '';
    for (const p of [...c.points].reverse()) {
      const tr = document.createElement('tr');
      cell(tr, fullTime(p.time), 'muted');
      cell(tr, KIND_NAMES[p.kind] || p.kind, '');
      cell(tr, GRADE_NAMES[p.grade] + (p.hintLevel ? '（用了提示）' : ''), 'g' + p.grade);
      cell(tr, p.answer || '（跳过）', 'ans' + (p.answer ? '' : ' muted'));
      cell(tr, (p.elapsedMs / 1000).toFixed(1) + ' 秒', 'muted');
      table.appendChild(tr);
    }
  }

  function drawCurve(c) {
    const box = $('cvChart');
    box.textContent = '';
    const width = Math.max(box.clientWidth, 280);
    const height = 220;
    const left = 40, right = 12, top = 18, bottom = 22;
    const pw = width - left - right, ph = height - top - bottom;
    const span = Math.max(1, c.end - c.start);
    // 纵轴下限跟着数据走：曲线一般都在 80% 以上，从 0 画起会挤成一条线
    let minR = c.target;
    for (const seg of [...c.history, c.future]) for (const p of seg) minR = Math.min(minR, p[1]);
    for (const p of c.points) if (p.rBefore !== null) minR = Math.min(minR, p.rBefore);
    const low = Math.max(0, Math.min(0.7, Math.floor((minR - 0.05) * 10) / 10));
    const X = (t) => left + ((t - c.start) / span) * pw;
    const Y = (r) => top + ((1 - r) / (1 - low)) * ph;
    const svg = svgEl(box, 'svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': c.word + ' 的遗忘曲线' });
    for (const g of [1, (1 + low) / 2, low]) {
      svgEl(svg, 'line', { class: 'grid', x1: left, x2: width - right, y1: Y(g), y2: Y(g) });
      svgEl(svg, 'text', { x: left - 6, y: Y(g) + 4, 'text-anchor': 'end', class: 'dim' }, pct(g));
    }
    svgEl(svg, 'line', { class: 'target', x1: left, x2: width - right, y1: Y(c.target), y2: Y(c.target) });
    svgEl(svg, 'text', { x: width - right, y: Y(c.target) - 5, 'text-anchor': 'end', class: 'target' }, '目标 ' + pct(c.target));
    // 横轴日期：首尾和中间均匀取几个
    const ticks = Math.max(2, Math.min(6, Math.floor(pw / 80)));
    for (let i = 0; i <= ticks; i++) {
      const t = c.start + (span * i) / ticks;
      svgEl(svg, 'text', { x: X(t), y: height - 4, 'text-anchor': i === 0 ? 'start' : i === ticks ? 'end' : 'middle', class: 'dim' }, md(t));
    }
    const path = (samples) => samples.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(' ');
    for (const seg of c.history) svgEl(svg, 'path', { class: 'curve', d: path(seg) });
    svgEl(svg, 'path', { class: 'curve future', d: path(c.future) });
    // 现在
    svgEl(svg, 'line', { class: 'nowLine', x1: X(c.now), x2: X(c.now), y1: top - 4, y2: top + ph });
    svgEl(svg, 'text', { x: X(c.now), y: top - 7, 'text-anchor': 'middle', class: 'nowText' }, '现在');
    // 下次复习：未来曲线上的一个空心点
    if (c.due > c.now) {
      const near = c.future.reduce((a, b) => (Math.abs(b[0] - c.due) < Math.abs(a[0] - c.due) ? b : a));
      const g = svgEl(svg, 'g', {});
      svgEl(g, 'title', {}, '下次复习：' + fullTime(c.due) + '，那时大约还记得 ' + pct(near[1]));
      svgEl(g, 'circle', { class: 'duePt', cx: X(c.due), cy: Y(near[1]), r: 4 });
    }
    // 每次听写一个点：画在听写前一刻的保持率上，虚线连到听写后的 100%
    for (const p of c.points) {
      const rb = p.rBefore === null ? 1 : p.rBefore;
      const g = svgEl(svg, 'g', {});
      svgEl(g, 'title', {}, fullTime(p.time) + ' ' + (KIND_NAMES[p.kind] || p.kind) + '：' + GRADE_NAMES[p.grade] +
        (p.rBefore === null ? '（第一次听写）' : '，听写前大约还记得 ' + pct(p.rBefore)));
      if (rb < 1) svgEl(g, 'line', { class: 'jump', x1: X(p.time), x2: X(p.time), y1: Y(rb), y2: Y(1) });
      svgEl(g, 'circle', { class: 'pt g' + p.grade, cx: X(p.time), cy: Y(rb), r: 5 });
    }
  }

  function sendQuery(patch) {
    post({ type: 'reviewQuery', query: Object.assign({}, S.review.query, patch) });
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
    const choice = q.mode === 'choice';
    // 选正确读音：只看文字，答题前不能出声（一读就知道答案了），答完再读正确读音
    const pron = q.mode === 'pronounce';
    const pick = choice || pron;
    const speakFirst = listen && !pron;
    const REASONS = { muted: '（发音面板已静音）', noVoice: '（系统里没有找到英文语音）', chosen: '' };
    const NAMES = choice ? ['听音选义', '看英文选中文'] : ['听音写词', '看中文写英文'];
    $('kindLabel').textContent =
      (q.retest ? '组末重考，不改变评分 · ' : '') +
      (pron ? '选正确读音' : listen ? NAMES[0] : NAMES[1] + (REASONS[q.kindReason] || ''));
    $('switchKind').textContent = listen ? '改为' + NAMES[1] : '🔊 改为' + NAMES[0];
    $('switchKind').hidden = q.answered || pron;
    // 判断为没有英文语音时，列出浏览器实际看到的语音，方便排查
    $('voiceList').hidden = q.kindReason !== 'noVoice';
    if (q.kindReason === 'noVoice') {
      const list = synth.getVoices().map((v) => v.name + '（' + v.lang + '）');
      $('voiceList').textContent = '检测到的语音：' + (list.join('、') || '无');
    }
    // 刚从看中文写英文切到听音写词：重新计时并朗读
    const switchedToListen = !isNew && lastKind === 'read' && speakFirst && !q.answered;
    lastKind = q.kind;
    if (switchedToListen) {
      startAt = null;
      if (unlocked) speakQuestion();
    }
    if (pron) {
      $('pos').textContent = q.pos;
      $('meaning').textContent = q.word + '  ' + q.meaning;
      $('meaning').className = 'word';
    } else if (choice) {
      // 听音选义只听发音；看英文选中文显示单词和音标
      $('pos').textContent = listen ? '' : q.pos;
      $('meaning').textContent = listen ? '听发音，选出它的意思' : q.word + (q.phonetic ? '  ' + q.phonetic : '');
      $('meaning').className = listen ? 'muted' : 'word';
    } else {
      $('pos').textContent = q.pos;
      $('meaning').textContent = q.meaning;
      $('meaning').className = '';
    }
    // 选正确读音答完后可以重播正确读音
    $('audioButtons').hidden = !(speakFirst || (pron && listen && q.answered));
    renderChoices(q);
    $('answer').hidden = pick;
    $('hint').hidden = pick;
    $('hintBtn').hidden = pick;
    $('answer').placeholder = listen ? '写出听到的单词，按 Enter 提交' : '写出这个意思对应的英文单词，按 Enter 提交';
    $('hint').textContent = q.hint || '';
    $('answer').disabled = q.answered;
    $('hintBtn').disabled = q.answered;
    $('skipBtn').disabled = q.answered;
    $('submitBtn').textContent = q.answered ? '下一题' : '提交';
    // 选择题点选项就是提交，没答时不需要「提交」按钮
    $('submitBtn').hidden = pick && !q.answered;
    renderFeedback(q);

    const needGate = speakFirst && !unlocked && !q.answered;
    $('gate').hidden = !needGate;
    if (isNew && !q.answered) {
      if (!speakFirst) startAt = performance.now();
      else if (!needGate) speakQuestion();
    }
    if (!q.answered && !needGate && !pick) $('answer').focus();
    checkVoice();
  }

  function renderChoices(q) {
    const box = $('choices');
    const pick = q.mode === 'choice' || q.mode === 'pronounce';
    box.hidden = !pick;
    if (!pick) return;
    box.textContent = '';
    const f = q.feedback;
    q.options.forEach((text, i) => {
      const b = document.createElement('button');
      b.dataset.index = String(i);
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = String(i + 1);
      b.appendChild(num);
      b.appendChild(document.createTextNode(text));
      if (q.answered) {
        b.disabled = true;
        if (i === q.answerIndex) b.className = 'right';
        else if (f && f.chosen === i) b.className = 'wrong';
        else b.className = 'dim';
      }
      box.appendChild(b);
    });
  }

  function choose(index) {
    const q = S && S.question;
    if (!q || (q.mode !== 'choice' && q.mode !== 'pronounce') || q.answered || !q.options || index >= q.options.length) return;
    post({ type: 'choose', index, elapsedMs: elapsed() });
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
    if (q.mode === 'pronounce') {
      // 答对答错都读一遍正确读音，等用户按 Enter 再继续
      const answer = q.options[q.answerIndex] || '';
      line(box, f.outcome === 'correct' ? 'ok' : 'bad', (f.outcome === 'correct' ? '✔ ' : '✖ ') + q.word + '  ' + answer);
      if (q.note) line(box, 'muted', '⚠ ' + q.note);
      line(box, 'muted', '按 Enter 继续');
      if (spokenReveal !== q.id && q.kind === 'listen' && unlocked) {
        spokenReveal = q.id;
        say(q.speak, false);
      }
      return;
    }
    if (q.mode === 'choice') {
      const answer = q.options[q.answerIndex] || '';
      const text = q.word + (q.phonetic ? '  ' + q.phonetic : '') + '  ' + answer;
      if (f.outcome === 'correct') {
        line(box, 'ok', '✔ ' + text);
        // 有误读说明时多留点时间看，不自动进入下一题
        if (q.note) line(box, 'muted', '⚠ ' + q.note);
        if (q.note) line(box, 'muted', '按 Enter 继续');
        else if (!autoNext) autoNext = setTimeout(() => post({ type: 'next' }), 1200);
      } else if (f.outcome === 'wrong') {
        line(box, 'bad', '✖ ' + text);
        if (q.note) line(box, 'muted', '⚠ ' + q.note);
        line(box, 'muted', '按 Enter 继续');
        if (spokenReveal !== q.id && q.kind === 'listen' && unlocked) {
          spokenReveal = q.id;
          say(q.speak, false);
        }
      }
      return;
    }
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
        add('err', x.skipped && !x.wrongAnswer ? 'error: skipped'
          : x.mode === 'choice' ? "error: wrong meaning '" + (x.wrongAnswer || '') + "'"
          : x.mode === 'pronounce' ? "error: wrong pronunciation " + (x.wrongAnswer || '')
          : "error: expected '" + x.word + "', found '" + (x.wrongAnswer || '') + "'");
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
    // 破纪录和连续打卡
    const st = S.stats;
    const rec = st && st.records;
    for (const k of r.records || []) {
      if (k === 'accuracy' && rec.accuracy) add('rec', '\\n★ New record: best accuracy ' + pct(rec.accuracy.passed / rec.accuracy.total) + ' (' + rec.accuracy.passed + '/' + rec.accuracy.total + ')');
      if (k === 'run' && rec.run) add('rec', '\\n★ New record: ' + rec.run.n + ' passed in a row');
      if (k === 'fastest' && rec.fastest) add('rec', "\\n★ New record: fastest answer '" + rec.fastest.word + "' in " + (rec.fastest.ms / 1000).toFixed(1) + 's');
    }
    for (const id of r.unlocked || []) {
      const a = S.achievements.find((x) => x.id === id);
      if (a) add('rec', '\\n🏆 Achievement unlocked: ' + a.name + ' — ' + a.desc);
    }
    if (st && st.checkedToday && !r.practice) add('dim', '\\nstreak: ' + st.streak + ' day' + (st.streak === 1 ? '' : 's'));
    $('practiceNote').hidden = !r.practice;
    $('rebuild').hidden = !r.failed;
    $('rebuild').textContent = '重新编译（练 ' + r.failed + ' 个错词）';
    const remaining = S.overview.remaining;
    $('continue').hidden = !remaining || !!S.overview.reason || S.returnTo === 'review';
    $('back').textContent = S.returnTo === 'review' ? '返回复习列表' : '返回概览';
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
  $('choices').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) { unlock(); choose(Number(b.dataset.index)); }
  });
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
  $('back').addEventListener('click', () => post({ type: 'back' }));
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.addEventListener('click', () => {
      if (S && S.screen === b.dataset.tab) return;
      post({ type: b.dataset.tab === 'review' ? 'openReview' : b.dataset.tab === 'achievements' ? 'openAchievements' : 'overview' });
    });
  }
  $('ovEnable').addEventListener('click', () => post({ type: 'enableDaily' }));
  $('ovRegenerate').addEventListener('click', () => post({ type: 'regenerate' }));
  $('ovSettings').addEventListener('click', () => post({ type: 'dailySettings' }));
  $('ovWords').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-key]');
    if (b) post({ type: 'playWord', key: b.dataset.key });
  });
  $('rvDictate').addEventListener('click', () => { unlock(); post({ type: 'reviewDictate' }); });
  $('rvClear').addEventListener('click', () => post({ type: 'reviewSelectAll', on: false }));
  $('rvMore').addEventListener('click', () => post({ type: 'reviewMore' }));
  $('rvAll').addEventListener('change', (e) => post({ type: 'reviewSelectAll', on: e.target.checked }));
  $('rvBook').addEventListener('change', (e) => sendQuery({ book: e.target.value }));
  for (const b of document.querySelectorAll('[data-filter]')) {
    b.addEventListener('click', () => sendQuery({ filter: b.dataset.filter }));
  }
  for (const th of document.querySelectorAll('.rv th[data-sort]')) {
    th.addEventListener('click', () => {
      const q = S.review.query;
      const sort = th.dataset.sort;
      sendQuery({ sort, desc: q.sort === sort ? !q.desc : false });
    });
  }
  let searchTimer = null;
  $('rvSearch').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => sendQuery({ search: e.target.value }), 200);
  });
  // 点整行（包括复选框本身）切换勾选
  $('cvClose').addEventListener('click', () => post({ type: 'closeCurve' }));
  $('ovShare').addEventListener('click', () => post({ type: 'openShare' }));
  $('shareBack').addEventListener('click', () => post({ type: 'overview' }));
  $('shareCopy').addEventListener('click', () => post({ type: 'copyMarkdown' }));
  $('shareSave').addEventListener('click', () => post({ type: 'savePng', dataUrl: $('shareCanvas').toDataURL('image/png') }));
  for (const b of document.querySelectorAll('[data-period]')) {
    b.addEventListener('click', () => {
      // 两份数据都在手上，直接重画；扩展那边只记一下，保存、复制时用
      if (!S || !S.share || S.share.period === b.dataset.period) return;
      S.share.period = b.dataset.period;
      renderShare();
      post({ type: 'sharePeriod', period: b.dataset.period });
    });
  }
  $('cvDictate').addEventListener('click', () => post({ type: 'curveDictate' }));
  $('rvBody').addEventListener('click', (e) => {
    const cb = e.target.closest('[data-curve]');
    if (cb) {
      post({ type: S.curve && S.curve.key === cb.dataset.curve ? 'closeCurve' : 'openCurve', key: cb.dataset.curve });
      return;
    }
    const tr = e.target.closest('tr');
    if (!tr) return;
    const row = S.review.rows.find((x) => x.key === tr.dataset.key);
    if (row) post({ type: 'reviewSelect', keys: [row.key], on: !row.selected });
  });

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
      } else if (S.question && (S.question.mode === 'choice' || S.question.mode === 'pronounce') && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (!$('gate').hidden) return;
        unlock();
        choose(Number(e.key) - 1);
      } else if (e.ctrlKey && (e.code === 'Space' || e.key === ' ')) {
        e.preventDefault();
        unlock();
        // 选正确读音答题前不能出声
        const sq = S.question;
        if (sq && sq.kind === 'listen' && !(sq.mode === 'pronounce' && !sq.answered)) say(sq.speak, false);
      } else if (e.ctrlKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        post({ type: 'hint' });
      }
    } else if (S.screen === 'review' && S.curve && e.key === 'Escape') {
      e.preventDefault();
      post({ type: 'closeCurve' });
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
