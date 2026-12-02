# 参与贡献

感谢你愿意改进 CodeVocab！这份文档介绍开发环境、项目结构、词库的生成方法和发布流程。

- 只想修正某个词的释义或音标？直接看[修改人工整理的词库](#修改人工整理的词库)。
- 想改插件功能？从[开发环境](#开发环境)开始。
- 要发布新版本？看[发布流程](#发布流程维护者)。

## 开发环境

需要：

- [Node.js](https://nodejs.org/) 18 或更高版本
- [VS Code](https://code.visualstudio.com/) 1.85 或更高版本
- Python 3.10 或更高版本（只有重新生成词库或图标时才需要）

```bash
git clone https://github.com/wjt2018/codevocab.git
cd codevocab
npm install
```

用 VS Code 打开项目，按 **F5** 会启动一个「扩展开发宿主」窗口，插件在这个窗口里运行。修改代码后会自动重新编译，在扩展开发宿主窗口里按 **Ctrl+R** 重新加载即可看到效果。

常用命令：

| 命令 | 作用 |
|---|---|
| `npm run compile` | 类型检查（`tsc --noEmit`），再用 esbuild 把源码和依赖打包成 `out/extension.js` |
| `npm run typecheck` | 只做类型检查 |
| `npm test` | 运行单元测试（`test/*.test.ts`，用 Node 自带的 `node:test`） |
| `npm run watch:tsc` / `npm run watch:esbuild` | 监听文件变化，持续做类型检查 / 持续打包（F5 会同时运行这两个） |
| `npm run package` | 打包成 `.vsix`，可以在本地安装测试。插件商店显示的 README 会去掉 `<!-- github-only:start -->` 和 `<!-- github-only:end -->` 之间的内容（见 `scripts/marketplace-readme.js`），所以要用这个命令打包，不要直接运行 `npx vsce package` |

## 项目结构

```
codevocab/
├── src/
│   ├── extension.ts              # 插件主体：播放流程、状态栏、命令
│   ├── wordbook.ts               # 单词本：词条类型、内置词库列表、文件解析（不依赖 vscode）
│   ├── progress.ts               # 播放进度的 key 和旧 key 迁移（不依赖 vscode）
│   └── webview.ts                # 发音面板：用 Web Speech API 朗读，提供按钮、跳转和词库切换
├── test/                         # 单元测试，只测不依赖 vscode 的模块
├── wordbooks/                    # 内置词库（由脚本生成，不要手动修改）
│   ├── programmer.json ...
│   ├── ECDICT-LICENSE.txt
│   ├── CMUDICT-LICENSE.txt
│   └── WORDNET-LICENSE.txt
├── scripts/
│   ├── build_wordbooks.py        # 生成全部内置词库
│   ├── programmer_words.tsv      # 程序员词汇词表（人工整理）
│   ├── mispronounced_words.tsv   # 程序员易读错词词表（人工整理）
│   ├── business_words.tsv        # 商务英语词表（人工整理）
│   ├── programmer_definitions_en.tsv # 程序员词汇的编程语境英文释义
│   ├── business_definitions_en.tsv   # 商务英语的商务语境英文释义
│   ├── phonetic_overrides.tsv    # 人工补充的英式音标
│   ├── phonetic_us_overrides.tsv # 人工补充、修正的美式音标
│   └── make_icon.py              # 生成商店图标 images/icon.png
├── images/                       # 商店图标和 README 演示动图（demo.gif）
├── media/icon.svg                # 底部面板标签的图标
└── package.json                  # 插件清单：命令、快捷键、设置项、商店信息
```

### 插件工作原理

VS Code 插件运行在 Node.js 环境里，没有发声能力，所以朗读交给一个 Webview（嵌在底部面板里的网页）完成：

```
extension.ts（播放进度、状态栏）  ── speak / stop / show ──▶  webview.ts（speechSynthesis 朗读）
                                 ◀── done / error / 按钮操作 ──
```

- 插件决定“现在读哪个词”，发送 `speak` 消息；网页读完后回复 `done`，插件等待 `codevocab.interval` 毫秒后切换到下一个词。
- 每次朗读都有一个递增的 `id`，用来丢弃过期的 `done` 消息（比如用户在读到一半时切换了单词）。
- 单词有 `speak` 字段时，英文语音朗读 `speak` 而不是 `word`。
- Webview 注册时开启了 `retainContextWhenHidden`，所以收起面板也不会中断发音。
- 静音模式下不发送 `speak`，改用 `codevocab.mutedDuration` 定时切换。
- 面板里的按钮、进度条、下拉框通过 `control`、`jump`、`selectBook` 等消息调用插件里的同一套逻辑，所以和快捷键、命令面板的状态始终同步。

## 词库是怎么生成的

所有内置词库都由 `scripts/build_wordbooks.py` 生成，分两类：

| 类型 | 词库 | 词条来源 | 释义来源 |
|---|---|---|---|
| 考试词库 | 四级、六级、考研、雅思、托福、GRE、高考、中考 | ECDICT 的考试标签 | ECDICT |
| 人工词库 | 程序员词汇、程序员易读错词、商务英语 | `scripts/*_words.tsv` | 词表本身（附 ECDICT 通用释义对照）；英文释义来自 `scripts/*_definitions_en.tsv` |

### 生成流程

1. **读取 ECDICT**：按 `tag` 字段（`cet4`、`ky`、`gre`……）把词分到各考试词库。
2. **清理数据**（考试词库）：
   - 去掉基础词：中考词汇中词频排名在 `BASIC_RANK`（默认 1000）以内的词，以及首字母大写的词。规则见 `is_basic()`。
   - 修正拼写错误（`WORD_FIXES`），排除误收录的词条（`EXCLUDED_WORDS`）。
3. **整理释义**：取第一个词性的前 3 个义项作为简短释义（`meaning`），全部释义放进 `detail`；`[计]`、`[医]` 等专业领域释义排在最后。
4. **查找音标**，按以下顺序：
   1. 人工词表的第 4 列
   2. ECDICT 的音标（转换为标准 IPA 字符；多个读音只取第一个）
   3. `scripts/phonetic_overrides.tsv` 人工补充表
   4. 自动推导：根据 ECDICT 的词形变化找到原形并加上后缀读音（miles ← mile + /z/），或者处理英美拼写差异、合成词和 -ly、-ness、-ment 等常见后缀
5. **查找美式音标**（`phonetic_us`），按以下顺序：
   1. 易读错词词表的第 7 列
   2. `scripts/phonetic_us_overrides.tsv` 人工补充表（也用来修正 CMUdict 读音不合适的词，比如 lead 取 /liːd/ 而不是 /led/）
   3. [CMUdict](https://github.com/cmusphinx/cmudict) 的读音（多个读音只取第一个），由 `arpabet_to_ipa()` 转成 IPA：按“最大首音”原则切分音节来确定重音符号的位置，主重音之后和紧挨主重音前面的次重音不标
   4. 自动推导：英式拼写转美式（colour → color、analyse → analyze），以及 -ly、-ness、-less、-ment、-er、-ed、-ing、复数等词尾变化；人工词库里的词还会尝试拆成合成词（toolkit = tool + kit）。考试词库不拆合成词，因为容易拆错（compaction 会被拆成 comp + action）
6. **整理英文释义**（`definition_en`，只显示在悬停提示和发音面板）：
   - 考试词库：取 ECDICT 的 `definition` 列（来自 WordNet），由 `parse_definition()` 统一词性写法（`a`/`s` → `adj.`，`r` → `adv.`），把和词条主要词性相同的释义排在前面，最多 3 条，过长的在分号处截断。
   - 程序员词汇、商务英语：第一条取 `scripts/*_definitions_en.tsv` 里的语境释义（标为 `[programming]` / `[business]`），再附 2 条 WordNet 通用释义。
   - 程序员易读错词没有英文释义。
7. **排序并写出**：默认按词频排序（加 `--alpha` 改为字母顺序）；易读错词保持词表中的顺序。

脚本最后会提示没有音标的词、人工词库里没有美式音标的词、重复的词和 ECDICT 中查不到的词，提交前请确认这些提示都已处理。考试词库里查不到美式音标的词（主要是 GRE 生僻词）只显示英式音标。

### 重新生成

1. 下载两份数据（都不要提交到本仓库）：
   - [ECDICT](https://github.com/skywind3000/ECDICT) 仓库的 `ecdict.csv`（约 66 MB）
   - [CMUdict](https://github.com/cmusphinx/cmudict) 仓库的 `cmudict.dict`（约 3.5 MB）
2. 运行：

   ```bash
   python scripts/build_wordbooks.py path/to/ecdict.csv path/to/cmudict.dict
   ```

3. 用 `git diff wordbooks/` 检查变化是否符合预期。

## 修改人工整理的词库

| 词库 | 词表 |
|---|---|
| 程序员词汇 | [scripts/programmer_words.tsv](scripts/programmer_words.tsv) |
| 程序员易读错词 | [scripts/mispronounced_words.tsv](scripts/mispronounced_words.tsv) |
| 商务英语 | [scripts/business_words.tsv](scripts/business_words.tsv) |

每行一个词，**用 Tab 分隔**（不是空格）：

```
单词  词性  释义  [音标]  [常见误读]  [朗读文本]  [美式音标]
```

| 列 | 必填 | 说明 |
|---|---|---|
| 单词 | ✅ | |
| 词性 | ✅ | 如 `n.`、`v.`、`adj.` |
| 释义 | ✅ | 会被中文语音朗读，**不要在里面写英文**（中文语音读英文容易读错） |
| 音标 | | 英式音标。留空时自动从 ECDICT 查找；易读错词必须填写 |
| 常见误读 | | 显示在悬停提示和面板里，主要用于易读错词 |
| 朗读文本 | | 系统语音读错单词时填写，例如 Nginx 填 `engine x` |
| 美式音标 | | 易读错词必须填写（前面的列为空时也要保留 Tab）；其他词库留空，美式音标从 CMUdict 查找，查不到或不准时写进 `scripts/phonetic_us_overrides.tsv` |

写释义时请注意：

- 写这个词在对应领域里最常用的意思，比如程序员词汇里 commit 写“提交”。
- 多个意思用中文分号 `；` 分隔，一般不超过三个。
- 有多种公认读法的词，在“常见误读”里说明，不要把常见的另一种读法说成错误。

修改后重新运行 `build_wordbooks.py`，把词表和生成的 `wordbooks/*.json` 一起提交。

### 英文释义

程序员词汇和商务英语的语境英文释义分别在 [scripts/programmer_definitions_en.tsv](scripts/programmer_definitions_en.tsv) 和 [scripts/business_definitions_en.tsv](scripts/business_definitions_en.tsv)，格式是 `单词<Tab>英文释义`，单词写法要和词表一致。新增词时请同时补上英文释义，脚本会提示缺少释义的词。

写英文释义时请注意：

- 用简单的英文（参考学习词典的写法），一般 5～15 个词，开头小写，末尾不加句号。
- 动词用 `to ...` 开头，不要重复词条本身；缩写先写全称，再用冒号接解释，如 `Application Programming Interface: ...`。
- 不用写词性和 `[programming]` 标签，脚本会自动加上。

### 补充音标

如果脚本提示某些词没有音标，把它们加进 [scripts/phonetic_overrides.tsv](scripts/phonetic_overrides.tsv)（`单词<Tab>音标`，按字母顺序），这个文件对所有词库都生效。

## 新增一本内置词库

**人工整理的词库**（比如“前端词汇”）：

1. 在 `scripts/` 下新建 `xxx_words.tsv`，格式同上。
2. 在 `build_wordbooks.py` 的 `CURATED_BOOKS` 中加一项，设置显示名称、释义标签、排序方式，以及是否附加 ECDICT 通用释义。
3. 在 `src/extension.ts` 的 `BUILTIN_BOOKS` 中加一项。
4. 在 `package.json` 的 `codevocab.builtinWordbook` 中，把它加进 `enum` 和 `enumItemLabels`。
5. 在 README 的词库表格里补充说明，并在 CHANGELOG 中记录。

**来自外部数据的词库**：只接受授权允许再分发的数据（例如 MIT、CC BY、CC BY-SA）。请在 Pull Request 中注明数据来源和授权，并在 `wordbooks/` 中附上对应的许可证文件。

## 提交代码

- 一个 Pull Request 只做一件事，方便审查。
- 提交前确认 `npm run compile` 和 `npm test` 没有错误，并在扩展开发宿主里实际试过改动。
- 用户能感受到的变化，请记录在 [CHANGELOG.md](CHANGELOG.md) 的 `## [Unreleased]` 下面。
- **不要修改 `package.json` 里的版本号**，版本号在发布时统一修改。
- 不要提交 `out/`、`node_modules/`、`.vsix` 文件和 `ecdict.csv`。

## 持续集成

每个 Pull Request 和每次推送到 main 都会运行 [CI 工作流](.github/workflows/ci.yml)：编译、校验内置词库（每个词条都有单词和释义、`package.json` 里列出的词库文件都存在）、打包。打好的 `.vsix` 会作为构建产物保存 14 天，可以在 Actions 页面下载后安装测试。

## 发布流程（维护者）

发布由 [Release 工作流](.github/workflows/release.yml) 自动完成：推送 `v*` 版本标签后，它会检查版本号、打包，并发布到 VS Code 插件商店、Open VSX 和 GitHub Release。

### 一次性配置

**VS Code 插件商店：Trusted Publishing（推荐，不需要令牌）**

插件商店信任来自本仓库 Release 工作流的发布请求，不需要保存任何令牌：

1. 打开 [插件管理页面](https://marketplace.visualstudio.com/manage)，进入发布者 **Miaoo**，选择 **Trusted Publishing**，展开 **Create**。
2. 填写策略：

   | 字段 | 值 |
   |---|---|
   | Policy name | 任意，例如 `github-release` |
   | Repository owner | `wjt2018` |
   | Repository | `codevocab` |
   | Workflow | `release.yml` |
   | Environment | 留空 |

3. 点 **Create**。

> 旧的做法是在 Azure DevOps 生成“All accessible organizations”范围的令牌，保存为仓库密钥 `VSCE_PAT`。这种全局令牌正在被微软淘汰，不建议再用。工作流仍然兼容：配置了 `VSCE_PAT` 时会优先用它。

**Open VSX：仓库密钥 `OVSX_PAT`**

1. 注册 [Eclipse 账号](https://accounts.eclipse.org/user/register)（填写 GitHub 用户名），用 GitHub 登录 [open-vsx.org](https://open-vsx.org)，在 [个人设置](https://open-vsx.org/user-settings/profile) 里点 **Log in with Eclipse** 并签署 Publisher Agreement。
2. 创建命名空间（只需一次）：`npx ovsx create-namespace Miaoo -p <令牌>`。
3. 在 [Access Tokens](https://open-vsx.org/user-settings/tokens) 生成令牌，添加到 GitHub 仓库的 **Settings → Secrets and variables → Actions**，名称为 `OVSX_PAT`。

没有配置 `OVSX_PAT` 时会跳过 Open VSX，并给出提示。

### 每次发版

1. **准备发版 PR**：从 main 拉一个分支，完成下面两件事后提交 PR：
   - 把 `CHANGELOG.md` 中 `[Unreleased]` 下的内容移到新版本号下面，例如 `## [0.3.0] - 2026-12-01`，并更新文件底部的版本对比链接。
   - 修改版本号，不打标签：

     ```bash
     npm version minor --no-git-tag-version   # 新增功能：0.2.0 → 0.3.0
     npm version patch --no-git-tag-version   # 修复问题：0.2.0 → 0.2.1
     ```

2. **合并 PR**，等 main 上的 CI 通过。
3. **打标签并推送**，触发自动发布：

   ```bash
   git checkout main && git pull
   git tag -a v0.3.0 -m "CodeVocab 0.3.0"
   git push origin v0.3.0
   ```

4. 在仓库的 **Actions** 页面查看 Release 工作流的运行结果，然后确认插件商店、Open VSX 和 GitHub Release 都已更新。

工作流会在这些情况下中止发布：标签和 `package.json` 的版本号不一致，或者 CHANGELOG 里找不到这个版本的说明。

### 测试发布流程

在 Actions 页面选择 **Release** 工作流 → **Run workflow**，保持勾选“只打包、不发布”。工作流会走一遍检查和打包流程，但不会发布到任何平台，打好的 `.vsix` 可以在运行结果里下载。

### 手动发布（备用）

如果工作流出了问题，也可以在本地手动发布：

```bash
npm run package
# VS Code 插件商店：到插件管理页面网页上传 .vsix
npx ovsx publish codevocab-x.y.z.vsix --pat <OVSX_PAT>
gh release create vx.y.z codevocab-x.y.z.vsix --notes-file <发布说明>
```
