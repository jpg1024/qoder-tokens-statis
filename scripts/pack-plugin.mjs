#!/usr/bin/env node
// Builds the Qoder CN 应用型插件 (MCP App plugin) package from this repo:
//   dist/qoder-tokens-statis/            plugin source dir
//   dist/qoder-tokens-statis-<ver>.zip   archive (root has .qoder-plugin + .mcp.json)
// Layout follows the official minimal-mcp-app example: stdio MCP server with
// ui:// panel resource + entrypoint tools, plus a skill & slash command for
// chat-driven use in environments without MCP Apps support.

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
fs.mkdirSync(path.join(PKG, "app"), { recursive: true });

for (const f of fs.readdirSync(path.join(ROOT, "core"))) {
  if (f.endsWith(".mjs")) fs.copyFileSync(path.join(ROOT, "core", f), path.join(SKILL, "references", "core", f));
}
// the MCP server resolves ./core/*.mjs and ./vendor/chart.umd.js next to app/
fs.mkdirSync(path.join(PKG, "app", "core"), { recursive: true });
fs.mkdirSync(path.join(PKG, "app", "vendor"), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, "core"))) {
  if (f.endsWith(".mjs")) fs.copyFileSync(path.join(ROOT, "core", f), path.join(PKG, "app", "core", f));
}
fs.copyFileSync(path.join(ROOT, "vendor", "chart.umd.js"), path.join(PKG, "app", "vendor", "chart.umd.js"));
fs.copyFileSync(path.join(ROOT, "vendor", "chart.umd.js"), path.join(SKILL, "references", "vendor", "chart.umd.js"));
fs.copyFileSync(path.join(ROOT, "vendor", "NOTICE.md"), path.join(SKILL, "references", "vendor", "NOTICE.md"));
for (const f of ["server.mjs", "app.html", "app.js"]) {
  fs.copyFileSync(path.join(ROOT, "app", f), path.join(PKG, "app", f));
}
fs.copyFileSync(path.join(ROOT, "app", ".mcp.json"), path.join(PKG, ".mcp.json"));
fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(PKG, "LICENSE"));
fs.writeFileSync(path.join(PKG, "package.json"), JSON.stringify({
  name: NAME,
  version: VERSION,
  private: true,
  type: "module",
  engines: { node: ">=22" },
}, null, 2) + "\n");

fs.writeFileSync(path.join(PKG, ".qoder-plugin", "plugin.json"), JSON.stringify({
  name: NAME,
  displayName: "Qoder Tokens 统计",
  version: VERSION,
  description: "Qoder CN 本机 token/积分消耗工作台：客户端内面板、一键增量刷新、工作区/分支/模型供应商维度，全程本地解析不联网。",
  author: { name: "jpg1024" },
  license: "MIT",
  repository: "https://github.com/jpg1024/qoder-tokens-statis",
  keywords: ["qoder-plugin", "token", "usage", "statistics", "credits"],
  commands: "./commands/",
  skills: "./skills/",
}, null, 2) + "\n");

fs.writeFileSync(path.join(SKILL, "SKILL.md"), `---
name: tokens-panel
description: 查询并可视化 Qoder CN 本机的 token 与积分消耗。当用户提到 token 用量、积分消耗、打开/刷新 token 面板、最近花了多少 token、统计用量等需求时使用。优先调用 qoder-tokens MCP 工具在客户端内打开面板；数据全部来自本机，不联网、不上传。
---

# Qoder Tokens 统计

在 Qoder CN 客户端里查看本机 token 与积分消耗面板。

## 首选路径：客户端内面板（应用型插件）

若当前会话可用 MCP 工具 \`open_tokens_panel\`（服务器 qoder-tokens），直接调用它，
Qoder 会在对话中渲染可交互面板：顶部「⟳ 刷新数据」按钮会增量重扫本机数据并原地更新，
支持时间筛选、主题切换、工作区/目录/分支/模型供应商维度与逐请求明细。
用户说“刷新 token 面板”时再次调用 \`open_tokens_panel\`（或让用户点页面内按钮）。

## 备选路径：浏览器快照（无 MCP Apps 的环境 / CLI）

用本技能自带工具生成单文件 HTML（零依赖 Node >= 22.5）：

\`\`\`bash
node "$SKILL_DIR/references/core/cli.mjs" html --open
\`\`\`

输出固定在 \`~/.qoder-cn/qoder_x_tokens_statis/qoder-tokens-panel.html\`，每次覆盖。
浏览器快照无法自我刷新；用户要求刷新时重跑同一条命令。

只要数字时用（均支持 --json）：
\`summary --range today|yesterday|7d|30d|all\`、\`projects\`、\`models\`、\`branches\`、
\`days --range 30d\`、\`sessions --sort tokens --limit 10\`、\`detail --session <id>\`。

## 数据口径（汇报时须遵守）

- Token 为**本地估算**（输入按请求前上下文累计、输出按内容估算 ASCII÷4、中文÷1.6，不含系统提示与工具定义），汇报时带一句“本地估算”。
- 积分 credits 为应用数据库每轮真实扣减值（Qoder 0.5.12+ 转录不再写 usage）。
- 模型名运行时映射真名并区分供应商；BYOK 显示 “BYOK · 模型名”，同名不同供应商分行统计。
- 工作区显示完整名称、目录与 git 分支。

## 隐私与卸载

面板含会话标题与提问摘要（截断），提醒用户不要外发。全程只读，不修改任何 Qoder 文件；
卸载 = 移除本插件 + 删除 \`~/.qoder-cn/qoder_x_tokens_statis/\`，无残留。
`);

fs.writeFileSync(path.join(PKG, "commands", "tokens-panel.md"), `---
description: 打开/刷新 Qoder CN 本机 token 与积分消耗面板
---

调用 qoder-tokens MCP 服务器的 \`open_tokens_panel\` 工具，在客户端内渲染面板
（面板内「⟳ 刷新数据」按钮可直接增量刷新）。若该 MCP 服务器不可用，
改为运行本插件技能 tokens-panel 的浏览器快照流程：
\`node "$SKILL_DIR/references/core/cli.mjs" html --open\`，并汇报今日与近 30 天 token（本地估算）。
`);

fs.writeFileSync(path.join(PKG, "README.md"), `# Qoder Tokens 统计（应用型插件）

Qoder CN 本机 token/积分消耗工作台：客户端内可交互面板 + 一键增量刷新。
数据来自 \`~/.qoder-cn\` 会话转录与客户端本地数据库，解析全程本机完成，**不联网、不上传、零外部资源**（Chart.js 内联）。

## 使用

- 对话输入 \`/tokens-panel\`，或直接说「打开 token 面板」「近 7 天花了多少 token」
- 面板右上「⟳ 刷新数据」：增量重扫（毫秒级）并原地更新，筛选/主题状态保留
- 维度：时间筛选（今天/昨天/本周/本月/全部/自定义）、工作区完整名称+目录+git 分支、模型真名+供应商（BYOK 同名分行）、积分每轮实扣、逐请求明细
- 无 MCP Apps 的环境自动降级为浏览器快照（技能 references/core/cli.mjs）

## 要求与卸载

面板数据服务需要 Node.js >= 22.5（node:sqlite）；不满足时自动降级为浏览器快照流程。
卸载 = 移除本插件 + 删除 \`~/.qoder-cn/qoder_x_tokens_statis/\`，无残留。

Source: https://github.com/jpg1024/qoder-tokens-statis （MIT；概念参考 CuiCuZn/token-meter，代码独立实现）
`);

const zipPath = path.join(DIST, `${NAME}-${VERSION}.zip`);
fs.rmSync(zipPath, { force: true });
execFileSync("C:\\Windows\\System32\\tar.exe", ["-a", "-c", "-f", zipPath,
  ".qoder-plugin", ".mcp.json", "package.json", "app", "commands", "skills", "README.md", "LICENSE"], { cwd: PKG });
console.log("built:", PKG);
console.log("zip:", zipPath, fs.statSync(zipPath).size, "bytes");
