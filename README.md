<p align="center">
  <img src="images/icon.png" width="128" height="128" alt="CodeVocab">
</p>

<h1 align="center">CodeVocab · 码上背单词</h1>

<p align="center">
  写代码的时候顺便背单词：后台朗读单词和中文释义，状态栏同步显示词性和意思；每天一组听写，按遗忘曲线安排复习。<br>
  专为程序员准备了编程词汇和易读错词，也内置商务英语和四六级、考研、雅思、托福、GRE 等考试词库。
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=Miaoo.codevocab"><img src="https://vsmarketplacebadges.dev/version-short/Miaoo.codevocab.svg?label=VS%20Code%20%E5%95%86%E5%BA%97" alt="版本"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=Miaoo.codevocab"><img src="https://vsmarketplacebadges.dev/installs-short/Miaoo.codevocab.svg?label=%E5%AE%89%E8%A3%85%E9%87%8F" alt="安装量"></a>
  <a href="https://open-vsx.org/extension/Miaoo/codevocab"><img src="https://img.shields.io/open-vsx/v/Miaoo/codevocab?label=Open%20VSX" alt="Open VSX"></a>
  <a href="https://github.com/wjt2018/codevocab/actions/workflows/ci.yml"><img src="https://github.com/wjt2018/codevocab/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/wjt2018/codevocab/blob/main/LICENSE"><img src="https://img.shields.io/github/license/wjt2018/codevocab" alt="License"></a>
</p>

<p align="center">
  <img src="images/demo.gif" alt="状态栏轮播单词，悬停查看释义，一键隐藏；底部发音面板可切换词库、跳转和播放">
</p>

## ✨ 功能

**听和看**

- 🔊 **边写代码边听**：先读英文单词，再读中文释义。可以选美音或英音，使用系统自带语音，不需要联网，也不需要账号。
- 📌 **状态栏同步显示**：读到哪个词，底部状态栏就显示哪个词的词性和释义；鼠标悬停可以看到英式、美式两种音标、完整释义和英文释义。
- 🔇 **静音模式**：不方便出声的时候，单词照常在状态栏轮播。
- 🙈 **一键隐藏**：开会、共享屏幕时，一个快捷键把状态栏上的单词藏起来。

**学和练**

- 📅 **每日任务**：每天抽一批新词，加上到期要复习的词，后台只在这些词里循环播放。
- ✍️ **听写**：听音写词，写错逐字母标出差异，结果用编译日志的样式显示。全程可以只用键盘。
- 🧠 **按遗忘曲线复习**：用 FSRS 算法根据你的作答安排每个词的下次复习时间。
- 📋 **复习列表**：查看每个词的记忆程度，挑出易错词再听写一遍；学习记录可以导出和导入。

**词库**

- 💻 **程序员词汇**（默认）：近 700 个读技术文档、写代码时最常见的词，释义按编程语境整理（commit 是“提交”，不是“犯罪”）。
- 🗣️ **程序员易读错词**：Linux、Nginx、cache、height、Gemini……一百多个常被读错的词，附正确音标和常见误读说明。
- 💼 **商务英语**：近 500 个职场常用词，覆盖财务、营销、合同、会议、商务邮件等场景。
- 📚 **8 本考试词库**：四级、六级、考研、雅思、托福、GRE、高考、中考，已去掉 in、go、make 这类过于基础的词。
- 📂 **导入自己的单词本**：支持 JSON、CSV、TSV、TXT。

**控制**

- 🎯 **从任意位置开始**：按单词、中文意思、序号或百分比跳转。
- 🖱️ **鼠标或快捷键都能操作**：发音面板里有播放、切换、跳转、换词库的按钮。
- 💾 **记住进度**：每本单词本的进度分开保存，重启 VS Code 后接着上次的位置听。

## 🚀 快速开始

1. 在 VS Code 扩展面板搜索 **CodeVocab** 并安装。
2. 按 `Ctrl+Alt+P`（macOS 上是 `Cmd+Alt+P`）开始播放。
3. 第一次播放时，底部会打开「CodeVocab」发音面板，用来发出声音。开始播放后可以收起这个面板，不影响发音。

默认播放程序员词汇。想换词库，在发音面板顶部的下拉框里选，或者运行命令 `CodeVocab: 选择单词本…`。

## 🎛️ 发音面板

按 `Ctrl+J` 打开底部面板，再点「CodeVocab」标签，就能看到发音面板：

| 区域 | 作用 |
|---|---|
| 单词本下拉框 | 切换内置词库，或从文件导入 |
| 当前单词 | 单词、英式和美式音标、完整释义、英文释义 |
| 控制按钮 | 上一个、播放/暂停、下一个、静音、显示/隐藏状态栏、切换口音（美音/英音） |
| 进度条 | 拖动选择从第几个词开始 |
| 跳转输入框 | 输入序号、百分比或单词后按回车；「搜索…」按钮可以按单词或中文意思查找 |
| 语音检测 | 显示系统里找到的英文（当前口音）和中文语音，没有声音时先看这里 |

面板收起后，朗读和状态栏轮播会照常进行。

## 📝 每日任务和听写

**每日任务**默认开启：每天从当前单词本里抽 10 个新词，加上到期要复习的词，后台播放时只在这些词里循环。状态栏上的 `已听写 / 总数` 就是今天的进度，点它打开「CodeVocab 学习中心」：今天的每个词、开始听写、复习列表、重新生成和每日任务设置都在这里。点单词旁边的 ▶ 可以从这个词开始播放。下面的柱状图显示未来 14 天每天要复习多少个词，哪天会堆积一眼就能看出来。习惯用键盘的话，命令 `CodeVocab: 今日任务…` 会弹出一个列表，能做同样的事。同一天重启 VS Code 抽到的还是同一批，凌晨 4 点换新的一天。

发音面板上可以在「今日任务」和「整本单词本」之间切换，两种范围各自记住播放进度。不想要每日任务，运行命令 `CodeVocab: 开启 / 关闭每日任务` 即可，插件会回到只播放整本单词本的方式。

**听写**：按 `Ctrl+Alt+D` 开始，会在编辑器里打开「CodeVocab 学习中心」，每组 10 个词，大约 3–5 分钟：

- 第一次学的新词先做听音选义：听发音，从四个中文释义里选一个，按 `1`–`4` 或点选项作答。先认得，以后复习时再考拼写；选错的词下次复习还出听音选义，选对一次后才考拼写。
- 复习的词听发音写出单词，按 `Enter` 提交。写错一次可以再改；`Ctrl+H` 给提示，`Ctrl+Space` 重播，`Esc` 退出（已答的题照样记录）。
- 写错时逐字母标出多写和漏写的部分，答错的词在这一组结尾再考一次。
- 系统里没有英文语音或者开着静音时，改为看中文写英文（选择题改为看英文选中文），页面上会说明原因。
- 听写期间后台播放自动暂停，结束后恢复。

每组结束后，结果用编译日志的样式显示：写错是 error，用了提示或改过一次是 warning。点「重新编译」可以把错词再练一遍。

**复习安排**：每个词答完后会自动评分（忘记 / 困难 / 良好 / 简单），再用 [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) 算法算出下次复习的日期。到期的词会自动进入之后的今日任务。每天第一次打开 VS Code 时，如果有到期的词，会弹一个通知提醒，点「开始听写」直接开始；不想要可以点「不再提醒」。

**复习列表**：学习中心（`Ctrl+Alt+L`）顶部的「复习列表」标签。可以看到每个听写过的词的记忆程度、下次复习时间、复习次数和遗忘次数，能排序、筛选（已到期 / 易错词 / 单词本）和搜索。勾选几个词就能直接听写，结果和平时一样计入复习安排，没到期的词也可以提前复习。

**遗忘曲线**：在复习列表里点某个词右边的 📈，或者在发音面板上点「📈 曲线」看状态栏上这个词。曲线显示记忆程度怎么随时间下降、每次听写后又怎么回到 100%，每个点是一次听写，颜色表示评分；虚线是往后的预测，空心点是下次复习的日期。答对一次，曲线就变得更平缓。下面列出这个词的每一次听写记录。

**打卡和纪录**：完成当天的今日任务就算打卡（没开每日任务时，听过单词就算），「今日任务」页显示连续打卡天数（每周可以漏 2 天不断签）、本周小结、最近一年的打卡热力图和个人纪录（单组最高正确率、最长连对、最快写对）。破纪录时结果页会标出来。学习中心的「成就」标签里有 10 个成就，比如连续打卡 7 天的「Ship it」、一组全部一次写对的「0 warnings」。想晒一下，点「生成分享卡片」，把本周或本月的成绩存成图片或复制成 Markdown。

**导出和导入**：命令 `CodeVocab: 导出学习记录…` 把复习记录、作答记录、打卡、个人纪录和成就存成一个 JSON 文件，换电脑后用 `CodeVocab: 导入学习记录…` 导入。同一个词两边都有记录时，保留较新的那条。

## ⌨️ 快捷键

| 功能 | Windows / Linux | macOS |
|---|---|---|
| 播放 / 暂停 | `Ctrl+Alt+P` | `Cmd+Alt+P` |
| 静音 / 取消静音 | `Ctrl+Alt+M` | `Cmd+Alt+M` |
| 显示 / 隐藏状态栏单词 | `Ctrl+Alt+H` | `Cmd+Alt+H` |
| 上一个单词 | `Ctrl+Alt+[` | `Cmd+Alt+[` |
| 下一个单词 | `Ctrl+Alt+]` | `Cmd+Alt+]` |
| 跳转到单词 | `Ctrl+Alt+G` | `Cmd+Alt+G` |
| 开始听写 | `Ctrl+Alt+D` | `Cmd+Alt+D` |
| 打开学习中心 | `Ctrl+Alt+L` | `Cmd+Alt+L` |

点击状态栏上的单词也可以播放或暂停。所有快捷键都可以在「键盘快捷方式」（`Ctrl+K Ctrl+S`）中搜索 `codevocab` 修改。

## 🎯 从指定位置开始听

按 `Ctrl+Alt+G`，或在发音面板的输入框里输入：

| 输入 | 效果 |
|---|---|
| `abandon` 或 `放弃` | 按单词或中文意思搜索 |
| `500` | 跳到第 500 个单词 |
| `50%` | 跳到单词本的一半 |

也可以直接拖动发音面板里的进度条。正在播放时，跳过去就从那个词接着读。

## 📚 内置词库

| 词库 | 词数 | 排序 | 特点 |
|---|---|---|---|
| 💻 程序员词汇（默认） | 687 | 词频 | 中英文释义按编程语境整理，悬停可对照通用释义 |
| 🗣️ 程序员易读错词 | 109 | 主题 | 人工标注音标，附常见误读说明（没有英文释义） |
| 💼 商务英语 | 495 | 词频 | 中英文释义按商务语境整理 |
| 大学英语四级 | 3620 | 词频 | |
| 大学英语六级 | 5223 | 词频 | |
| 考研 | 4595 | 词频 | |
| 雅思 IELTS | 4689 | 词频 | |
| 托福 TOEFL | 6861 | 词频 | |
| GRE | 7455 | 词频 | |
| 高考 | 2884 | 词频 | |
| 中考 | 848 | 词频 | |

按词频排序的词库，常用词排在前面。状态栏显示简短释义，完整释义和英文释义在悬停提示和发音面板里。英文释义来自 ECDICT 收录的 [WordNet](https://wordnet.princeton.edu/)，每个词最多 3 条；程序员词汇和商务英语的第一条是按语境人工编写的。

### 💻 程序员词汇

覆盖 16 个主题：基础概念、数据类型、语句与表达式、函数与面向对象、数据结构与算法、错误与调试、测试与质量、版本控制、构建部署、系统与并发、网络与 Web、数据库、安全、界面与交互、性能与架构，以及读文档时常见的词（optional、explicit、deprecated、caveat……）。

状态栏显示编程语境下的意思，悬停时可以对照通用释义和英文释义：

```
thread  /θred/
【编程】n. 线程
n. 线；丝；纤维；线索
──────
[programming] n. a single path of work running inside a process
n. a fine cord of twisted fibers (of cotton or silk or wool or nylon etc.) used in sewing and weaving
v. pass a thread through
```

### 🗣️ 程序员易读错词

收录产品名（Gemini、Nginx、Kubernetes、Vue、Django）、缩写（SQL、JSON、YAML、GUI）和常被读错的普通单词（cache、height、width、suite、schema）：

```
Linux  /ˈlɪnəks/
【读音】n. 开源操作系统
⚠ 常见误读：不读“来纳克斯” /ˈlaɪnəks/；创始人 Linus 本人读 /ˈlɪnəks/
```

- 有多种公认读法的词（如 SQL、GIF、sudo）会注明几种都可以。
- 系统语音直接读 Nginx、C#、Qt 这类词容易读错，所以这些词会改为朗读 `engine x`、`C sharp`、`cute`。
- 每个词都人工标注了英式和美式两种音标，router（英 /ˈruːtə/，美 /ˈraʊtɚ/）这类英美读法不同的词可以对照着看。
- 建议打开设置 `codevocab.showPhonetic`，在状态栏直接显示音标。
- 可以用作每日任务单词本。这本词库的重点是读对，不是拼写，所以听写时不考拼写：第一次出听音选义，听正确的发音，选出它的意思；选对过一次以后改出「选正确读音」，看单词从几个音标里选出正确读音（答题前不出声）。答完都会读一遍正确读音，并显示常见误读。

### 💼 商务英语

覆盖公司与组织、人力资源、财务会计、银行投资、经济、市场营销、销售与客户、贸易物流、合同法务、会议谈判、项目管理和商务邮件，释义按商务语境整理（比如 turnover 是“营业额；人员流动率”，breach 是“违约”）。

### 📚 考试词库

根据 ECDICT 的考试标签生成，并做了这些处理：

- **去掉过于基础的词**：中考词汇中词频最高的约 700 个词（the、in、go、make、good……），以及月份、星期、国名等首字母大写的词。
- **补全音标**：ECDICT 缺音标的词，从词根推导（如 planning 由 plan 推出），推导不出的人工补充。现在所有词都有英式音标。
- **美式音标**：从 [CMUdict](https://github.com/cmusphinx/cmudict)（卡内基梅隆大学发音词典）转换成国际音标；CMUdict 没有的词，尝试按英美拼写差异（colour → color）和词尾变化推导。约 97% 的词有美式音标，没有的只显示英式音标。
- **修正数据错误**：如拼写错误的 reservior 改为 reservoir，排除人名等误收录的词条。

## 📂 导入自己的单词本

在发音面板的下拉框里选「从文件导入…」，或者运行 `CodeVocab: 选择单词本…` → 「从文件导入…」。

**JSON**（只有 `word` 和 `meaning` 是必填的）

```json
[
  {
    "word": "abandon",
    "phonetic": "/əˈbændən/",
    "phonetic_us": "/əˈbændən/",
    "pos": "v.",
    "meaning": "放弃；抛弃",
    "detail": "vt. 放弃；抛弃；遗弃\nn. 放任；无拘束",
    "definition_en": "v. forsake, leave behind\nv. give up with the intent of never claiming again"
  },
  {
    "word": "Nginx",
    "phonetic": "/ˌendʒɪnˈeks/",
    "meaning": "高性能网页服务器",
    "speak": "engine x"
  }
]
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `word` | ✅ | 单词 |
| `meaning` | ✅ | 简短释义，显示在状态栏并朗读 |
| `phonetic` | | 英式音标；不区分英美时也写在这里 |
| `phonetic_us` | | 美式音标。两个都填时，显示为「英 /…/ 美 /…/」 |
| `pos` | | 词性 |
| `detail` | | 完整释义，可以用 `\n` 换行，显示在悬停提示和发音面板 |
| `definition_en` | | 英文释义，可以用 `\n` 换行，显示在悬停提示和发音面板（不显示在状态栏） |
| `speak` | | 朗读文本：系统语音读错单词时，用这段文本代替单词朗读 |

**CSV / TSV / TXT**（每行一个词，`#` 开头的行是注释；只支持单词、词性、释义三列）

```
# 单词,词性,释义
abandon,v.,放弃；抛弃
ability,n.,能力
# 也可以省略词性
hello,你好
```

## ⚙️ 设置

| 设置项 | 默认值 | 说明 |
|---|---|---|
| `codevocab.builtinWordbook` | `programmer` | 内置词库 |
| `codevocab.wordbookPath` | 空 | 自定义单词本路径，填写后优先于内置词库 |
| `codevocab.interval` | `2000` | 读完一个词后，间隔多少毫秒播下一个 |
| `codevocab.mutedDuration` | `5000` | 静音时每个词停留多少毫秒 |
| `codevocab.speakMeaning` | `true` | 是否朗读中文释义 |
| `codevocab.accent` | `en-US` | 朗读口音：`en-US` 美音，`en-GB` 英音 |
| `codevocab.rate` | `0.9` | 朗读语速，1 为正常速度 |
| `codevocab.maxMeaningLength` | `30` | 状态栏里释义最多显示多少个字符 |
| `codevocab.showPhonetic` | `false` | 在状态栏中显示音标（英式和美式） |
| `codevocab.daily.enabled` | `true` | 开启每日任务 |
| `codevocab.daily.wordbook` | 空 | 每日新词从哪本单词本里抽，空表示跟随当前播放的单词本 |
| `codevocab.daily.newWords` | `10` | 每天的新词数，0 表示只复习 |
| `codevocab.daily.maxReviews` | `30` | 每天最多复习多少个词，超出的顺延到第二天 |
| `codevocab.daily.maxTotal` | `40` | 每天新词和复习词的总数上限 |
| `codevocab.daily.order` | `random` | 新词的抽取方式：`random` 随机，`sequential` 按顺序 |
| `codevocab.daily.dayStartHour` | `4` | 每天几点换新的一天（本地时间） |
| `codevocab.review.targetRetention` | `0.9` | 希望记住的比例（0.8–0.95），越高复习越频繁 |
| `codevocab.review.reminder` | `true` | 每天第一次打开 VS Code 时，如果有到期要复习的词，弹通知提醒（一天一次） |
| `codevocab.dictation.batchSize` | `10` | 每组听写多少个词 |

每日任务的设置当天修改，第二天生效；也可以运行 `CodeVocab: 重新生成今日任务` 立即生效。

## ❓ 常见问题

**没有声音，或者中文读不出来？**
打开底部「CodeVocab」发音面板，看看检测到的英文语音和中文语音。如果显示“未找到”，需要在系统里安装对应的语音包：

- **Windows**：设置 → 时间和语言 → 语音 → 添加语音
- **macOS**：系统设置 → 辅助功能 → 朗读内容 → 系统声音 → 管理声音
- **Linux**：取决于发行版和桌面环境，部分系统没有可用的语音

**英文单词读起来带中文口音，或者听写时显示“系统里没有找到英文语音”？**
中文版 Windows 往往只装了中文语音，这时英文单词会被中文语音代读。发音面板里的英文语音会显示“未找到”，学习中心的听写会改成「看中文写英文」。安装英文语音的步骤：

1. 打开 Windows 设置 → 时间和语言 → 语音。
2. 在「管理语音」里点「添加语音」，搜索 English，勾选「英语（美国）」后安装。想用英音的话再装「英语（英国）」。
3. 安装完成后，**完全关闭 VS Code 再重新打开**。只重新加载窗口不行，语音列表要在 VS Code 启动时才会重新读取。

注意：Windows 里还有一组旧式的“桌面”语音（比如 Microsoft Zira Desktop），只能被一部分老程序使用，VS Code 读不到。所以即使系统里装着它们，也要按上面的步骤再装一次。

**提示“发音被拦截”？**
点击发音面板里的「播放」按钮即可。

**音标是英式还是美式？朗读是什么口音？**
音标两种都显示：「英 /…/」来自 ECDICT，「美 /…/」来自 CMUdict。朗读默认用美音，点发音面板里的「口音」按钮可以在美音和英音之间切换（对应设置 `codevocab.accent`）。改成英音需要系统里装有英式英语语音（英文版 Windows 一般自带，中文版需要按上面的方法添加“英语（英国）”语音）；找不到时会用其他英语语音代替，发音面板里会提示。

**声音听起来比较机械？**
CodeVocab 使用的是操作系统自带的语音，音质取决于系统。Windows 11 和 macOS 上的“自然”或“增强”语音效果会好很多，可以在系统设置里下载。

**某个词读得不对？**
系统语音偶尔会读错专有名词。自己的单词本可以用 `speak` 字段指定朗读文本；内置词库的问题欢迎[提 Issue](https://github.com/wjt2018/codevocab/issues)。

**状态栏太挤？**
调小 `codevocab.maxMeaningLength`，或者用 `Ctrl+Alt+H` 暂时隐藏。

**想只看不听？**
按 `Ctrl+Alt+M` 打开静音，单词照常在状态栏轮播。如果只想听英文不听中文，关掉 `codevocab.speakMeaning`。

**装了插件后，某些字母或符号打不出来？**
Windows 把 AltGr 键当作 `Ctrl+Alt`。如果你用波兰语、德语、捷克语、克罗地亚语、美式国际等需要 AltGr 打字的键盘布局，CodeVocab 的 `Ctrl+Alt+字母` 快捷键可能会拦住这些字符，比如波兰语的 ł（`AltGr+L`）、德语的 µ（`AltGr+M`）。打开「键盘快捷方式」（`Ctrl+K Ctrl+S`），搜索 `codevocab`，把冲突的快捷键删掉或改成别的组合即可。中文、美式英语键盘不受影响。

**会上传我的数据吗？**
不会。CodeVocab 不联网，不收集任何数据。播放进度和作答记录只保存在本机。复习记录保存在 VS Code 里，如果你开了 VS Code 自带的「设置同步」（Settings Sync），它会随你的账号同步到其他电脑；没开的话可以用「导出学习记录」手动迁移。

**今日任务的词太多或太少？**
调整 `codevocab.daily.newWords`（每天的新词数）和 `codevocab.daily.maxTotal`（每天总数上限），然后运行 `CodeVocab: 重新生成今日任务`。也可以直接点学习中心里的「重新生成今日任务」「每日任务设置」。今天的任务都听写完了还想学，点学习中心里的「再来 10 个新词」。

## 🤝 参与贡献

欢迎提交 Issue 和 Pull Request！开发环境、词库生成方法和发布流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

- 🐛 [反馈问题](https://github.com/wjt2018/codevocab/issues)
- 📝 发现释义、音标不准，或者想补充程序员词汇、易读错词，可以直接修改 `scripts/` 下对应的词表并提交 Pull Request
- 💡 有想要的功能或词库，也欢迎在 Issue 里提出

## 🙏 致谢

考试词库的数据，以及程序员词汇、商务英语的部分音标和通用释义，来自 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT License，许可证见 [wordbooks/ECDICT-LICENSE.txt](wordbooks/ECDICT-LICENSE.txt)），由 [scripts/build_wordbooks.py](scripts/build_wordbooks.py) 转换生成。感谢 ECDICT 的作者和贡献者。

美式音标由 [CMUdict](https://github.com/cmusphinx/cmudict)（卡内基梅隆大学发音词典，BSD 风格许可证，许可证见 [wordbooks/CMUDICT-LICENSE.txt](wordbooks/CMUDICT-LICENSE.txt)）转换生成。感谢 CMUdict 的作者和贡献者。

英文释义来自 ECDICT 收录的 [WordNet 3.0](https://wordnet.princeton.edu/)（普林斯顿大学，WordNet License，许可证见 [wordbooks/WORDNET-LICENSE.txt](wordbooks/WORDNET-LICENSE.txt)）。

程序员词汇、商务英语和程序员易读错词的词条、中英文释义和读音说明由本项目人工整理，与项目代码一样采用 MIT 协议。

<!-- github-only:start（打包时由 scripts/marketplace-readme.js 去掉，不出现在插件商店） -->
感谢 [LINUX DO](https://linux.do) 社区。
<!-- github-only:end -->

## 📄 License

[MIT](LICENSE)

---

## English

**CodeVocab** reads vocabulary words and their Chinese meanings aloud while you code, and shows the current word, part of speech and meaning in the status bar.

- **Built for developers**: a curated programmer vocabulary (~700 words, with meanings in a programming context), plus a list of ~100 tech words Chinese developers commonly mispronounce (Linux, Nginx, cache, Gemini…) with IPA and notes.
- **More word lists**: business English (~500 words) and exam lists for CET-4, CET-6, Kaoyan, IELTS, TOEFL, GRE, Gaokao and Zhongkao, generated from [ECDICT](https://github.com/skywind3000/ECDICT). Custom JSON / CSV word lists are supported too.
- **British and American**: every word shows both British (ECDICT) and American ([CMUdict](https://github.com/cmusphinx/cmudict)) IPA; choose a US or UK voice with `codevocab.accent`.
- **Stays out of your way**: mute mode, one-key hide, jump to any word, and a panel with mouse controls.
- **Daily task and dictation**: each day picks a batch of new words plus the words due for review. Short dictation rounds (listen and type) are graded automatically and scheduled with [FSRS](https://github.com/open-spaced-repetition/ts-fsrs). A review list shows how well you know each word, and your study records can be exported and imported.
- **Private and offline**: speech uses your operating system's built-in voices; no network access and no data collection.

Shortcuts: `Ctrl+Alt+P` play/pause · `Ctrl+Alt+M` mute · `Ctrl+Alt+H` show/hide · `Ctrl+Alt+[` / `]` previous/next · `Ctrl+Alt+G` jump to word · `Ctrl+Alt+D` start dictation · `Ctrl+Alt+L` study center. On Windows, AltGr acts as `Ctrl+Alt`; if a shortcut blocks a character on your keyboard layout (e.g. Polish ł), remove or rebind it in Keyboard Shortcuts.
