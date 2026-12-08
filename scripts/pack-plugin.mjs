#!/usr/bin/env node
// Builds the Qoder CN desktop plugin package from this repo:
//   dist/qoder-tokens-statis/            plugin source dir
//   dist/qoder-tokens-statis-<ver>.zip   archive (root = .qoder-plugin/… directly)
// The plugin bundles the zero-dependency core CLI + Chart.js vendor file as a
// skill; the browser panel is generated locally by the same code the repo tests.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const NAME = "qoder-tokens-statis";
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
const DIST = path.join(ROOT, "dist");
const PKG = path.join(DIST, NAME);
const SKILL = path.join(PKG, "skills", "tokens-panel");

fs.rmSync(PKG, { recursive: true, force: true });
fs.mkdirSync(path.join(SKILL, "references", "core"), { recursive: true });
fs.mkdirSync(path.join(SKILL, "references", "vendor"), { recursive: true });
fs.mkdirSync(path.join(PKG, ".qoder-plugin"), { recursive: true });
fs.mkdirSync(path.join(PKG, "commands"), { recursive: true });

for (const f of fs.readdirSync(path.join(ROOT, "core"))) {
  if (f.endsWith(".mjs")) fs.copyFileSync(path.join(ROOT, "core", f), path.join(SKILL, "references", "core", f));
}
fs.copyFileSync(path.join(ROOT, "vendor", "chart.umd.js"), path.join(SKILL, "references", "vendor", "chart.umd.js"));
fs.copyFileSync(path.join(ROOT, "vendor", "NOTICE.md"), path.join(SKILL, "references", "vendor", "NOTICE.md"));
fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(PKG, "LICENSE"));

fs.writeFileSync(path.join(PKG, ".qoder-plugin", "plugin.json"), JSON.stringify({
  name: NAME,
  displayName: "Qoder Tokens 统计",
  version: VERSION,
  description: "查询并可视化 Qoder CN 本机 token 与积分消耗：单文件 HTML 面板、工作区/分支/模型供应商维度，全程本地解析不联网。",
  author: { name: "jpg1024" },
  keywords: ["qoder-plugin", "token", "usage", "statistics", "credits"],
}, null, 2) + "\n");

fs.writeFileSync(path.join(SKILL, "SKILL.md"), `---
name: tokens-panel
description: 查询并可视化 Qoder CN 本机的 token 与积分消耗，生成单文件 HTML 面板并在浏览器打开。当用户提到 token 用量、积分消耗、tokens 面板/面板刷新、最近花了多少 token、统计用量等需求时使用。数据全部来自本机 ~/.qoder-cn 会话记录与应用数据库，不联网、不上传。
---

# Qoder Tokens 统计面板

解析本机 Qoder CN 会话数据并生成可视化面板。全程只读本地文件，毫秒级增量刷新。

## 位置约定

\`$SKILL_DIR\` 为本技能目录（插件安装后的 skills/tokens-panel 路径）。下文命令中的相对路径都以它为准：

- 工具：\`$SKILL_DIR/references/core/cli.mjs\`（零依赖 Node ESM，需 Node >= 22.5）
- 索引缓存：\`~/.qoder-cn/qoder_x_tokens_statis/index.json\`
- 面板输出：\`~/.qoder-cn/qoder_x_tokens_statis/qoder-tokens-panel.html\`（固定路径，每次覆盖）

## 标准流程（打开/刷新面板）

1. 刷新并生成面板，同时打开浏览器：

   \`\`\`bash
   node "$SKILL_DIR/references/core/cli.mjs" html --open
   \`\`\`

   该命令内部先做增量刷新（只解析新追加的转录行），再覆盖生成面板。

2. 打开后向用户汇报关键数字：今日 token（本地估算）、近 30 天 token、最费 token 的会话/工作区。

3. 面板自带交互：顶部时间筛选（今天/昨天/本周/本月/全部/自定义区间，日历口径）、白天/黑夜主题、
   会话行点击展开逐请求明细（模型、供应商、积分、上下文占用）。
   浏览器快照无法自我刷新：面板右上「刷新数据」按钮在浏览器中会提示复制重跑命令；
   用户想刷新时，在本对话里再说一次“刷新 token 面板”即可（重跑同一条命令）。

## 只要数字（不生成面板）

所有子命令均支持 \`--json\`：

- \`cli.mjs refresh --json\` — 增量刷新（输出 newRequests/totalRequests）
- \`cli.mjs summary --range today|yesterday|7d|30d|all\`
- \`cli.mjs projects\` / \`models\` / \`branches\` / \`days --range 30d\`
- \`cli.mjs sessions --sort tokens --limit 10\`
- \`cli.mjs detail --session <sessionId>\`

## 数据口径（汇报时须遵守）

- Token 是**本地估算**（输入按请求前上下文累计、输出按内容估算 ASCII÷4、中文÷1.6，不含系统提示与工具定义）；汇报时带一句“本地估算”。
- 积分 credits 来自应用数据库每轮真实扣减（Qoder 0.5.12+ 转录不再写 usage）；粒度为“轮”。
- 模型名运行时映射真名并区分供应商（BYOK 显示为 “BYOK · 模型名”）。
- 工作区显示完整名称（来自应用数据库 workspaces 表）、目录与 git 分支。

## 验证与故障处理

- refresh 成功标准：JSON 含 newRequests/totalRequests 且退出码 0。
- 面板生成后确认文件 mtime 为刚刚、顶部卡片有数字；筛选“今天”应与 \`summary --range today\` 对得上。
- 数据库读不到时自动退化为仅转录模式（新数据为 0）；Qoder 大版本改版后可能需要适配
  \`references/core/transcript.mjs\`（行结构）或 \`references/core/appdb.mjs\`（表结构）。
- 卸载：删除本插件与 \`~/.qoder-cn/qoder_x_tokens_statis/\` 即可，无残留；本技能不修改任何 Qoder 文件。

## 隐私提醒

生成的面板 HTML 含会话标题与提问摘要（截断展示），提醒用户不要外发。
`);

fs.writeFileSync(path.join(PKG, "commands", "tokens-panel.md"), `---
description: 刷新并打开 Qoder CN 本机 token/积分消耗面板
---

按 tokens-panel 技能的标准流程执行：运行
\`node "$SKILL_DIR/references/core/cli.mjs" html --open\`
增量刷新并生成面板到 \`~/.qoder-cn/qoder_x_tokens_statis/qoder-tokens-panel.html\`，
打开浏览器后汇报今日/近30天 token（本地估算）与最费会话。
`);

fs.writeFileSync(path.join(PKG, "README.md"), `# Qoder Tokens 统计（插件）

查询并可视化 Qoder CN 本机的 token 与积分消耗。数据来自 \`~/.qoder-cn\` 会话转录与应用本地数据库，
解析全程在本机完成，**不联网、不上传、零外部资源**（Chart.js 已内联进面板）。

## 使用

- 斜杠命令：\`/tokens-panel\`（刷新并弹出面板）
- 自然语言：「打开 token 面板」「近 7 天花了多少 token」

## 功能

- 时间筛选（今天/昨天/本周/本月/全部/自定义，日历口径），卡片/趋势/排行/会话联动
- 工作区**完整名称 + 目录 + git 分支**维度（应用数据库 workspaces/chat_sessions 表）
- 模型真名 + **供应商区分**（BYOK 同名模型分行显示）
- 白天/黑夜主题、会话逐请求明细、积分真实值（每轮实扣）
- 面板「刷新数据」按钮：浏览器快照会提示重跑命令；对话里说“刷新 token 面板”即可毫秒级重生成

## 要求与卸载

Node.js >= 22.5（内置 node:sqlite）。卸载 = 删除本插件 + 删除 \`~/.qoder-cn/qoder_x_tokens_statis/\`，无残留。

Source: https://github.com/jpg1024/qoder-tokens-statis （MIT；概念参考 CuiCuZn/token-meter，代码独立实现）
`);

const zipPath = path.join(DIST, `${NAME}-${VERSION}.zip`);
fs.rmSync(zipPath, { force: true });
execFileSync("C:\\\\Windows\\\\System32\\\\tar.exe", ["-a", "-c", "-f", zipPath, ".qoder-plugin", "commands", "skills", "README.md", "LICENSE"], { cwd: PKG });
console.log("built:", PKG);
console.log("zip:", zipPath, fs.statSync(zipPath).size, "bytes");
