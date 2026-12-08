# AGENTS.md — 项目与代码指南（供 AI Agent / 开发者使用）

## 项目定位

Qoder CN 桌面客户端（VSCode 内核）的本地用量统计扩展「Qoder Tokens 统计」：
解析本机会话转录 + 应用数据库，产出单文件 HTML 面板（token 估算为主、积分为真实值），
并以 Webview 侧边面板形式嵌入客户端，支持一键增量刷新。

- 运行要求：Node.js ≥ 22.5（`node:sqlite`），Windows/macOS/Linux。
- 隐私红线：**仓库内绝不提交任何真实用户数据**（会话标题、提问、路径、积分值）。
  测试一律用合成 fixture；真实数据只写入 `~/.qoder-cn/qoder_x_tokens_statis/`（不在仓库）。
- 产品概念参考 token-meter（MIT），代码为独立实现；改动时保持 README 中的灵感致谢。

## 架构总览

```
Qoder 客户端 (VSCode ext host, CJS)
  extension.js ──spawn──> node core/cli.mjs <cmd>   (系统 Node, ESM)
       │ payload --json → webview.postMessage        │
       ▼                                             ▼
  Webview 面板 (panel.mjs 生成的单文件 HTML)   core/ 数据层（只读本地）
```

- 扩展壳与数据层解耦：所有解析在 `core/`（纯 ESM、零 npm 依赖、可独立 CLI 使用）；
  `extension.js` 只做进程编排（spawn、超时、消息路由、状态栏）。
- 面板 UI 是**字符串模板内联**（panel.mjs 的 `TEMPLATE`），Chart.js UMD 从 `vendor/` 读入内联，
  产物零外链。改 UI 直接改模板字符串；模板内不能再写反引号模板字面量（用字符串拼接）。

## 模块地图

| 文件 | 职责 | 关键点 |
|---|---|---|
| `core/config.mjs` | 路径解析 | `QTS_QODER_HOME`/`QTS_APP_DB`/`QTS_MODEL_CATALOG` 为测试覆盖变量。**不要**改回读取 `QODER_HOME`（那是国际版 Qoder 的 home，会扫错目录） |
| `core/estimate.mjs` | token 估算 | CJK×1.6、其余÷4；`contentToText` 拼 text/thinking/tool_use |
| `core/transcript.mjs` | JSONL 增量状态机 | 一次模型请求 = assistant 片段链（`parentUuid` 串联）；链在 stop_reason/usage/新链/新用户提问时 flush 成记录；记录含 `turnId`(requestSetId)、`gitBranch`、`cwd`、`directories` |
| `core/appdb.mjs` | sqlite 只读 | 表：`chat_session_messages`(turn_credits)、`chat_sessions`(title/cwd/git_branch/model/workspace_id)、`workspaces`(name/root_paths_json)、`byok_model_capability_metadata`、`byok_model_profiles`；全部 try/catch 降级 |
| `core/cache.mjs` | 索引持久化 | 原子写 + `.refresh.lock`；`INDEX_VERSION` 变更即全量重扫 |
| `core/refresh.mjs` | 编排 | 扫描→按 offset 增量解析→`mergeTurnCredits`（轮积分挂到该轮最后一条链上，无链则建 `fallbackTurn` 记录）→calibration→落盘 |
| `core/modelnames.mjs` | 模型名解析 | 顺序：dynamic-text `model.<key>.label` → `byok:` 前缀/裸 uuid/裸 key 三种 BYOK 形态 → 内置表 → prettify；输出 `{name, provider}`，BYOK 名带 `BYOK · ` 前缀以区分同名供应商 |
| `core/report.mjs` | 聚合 | `projectInfo()` slug→{name,roots,branches}（工作区名按 root 路径匹配）；`buildPanelPayload()` 产出紧凑 payload（短键 s/t/i/o/c/x/m/r） |
| `core/panel.mjs` | HTML 生成 | `mode:"file"` 内联 payload；`mode:"webview"` payload 为 null、由宿主 postMessage 注入，`acquireVsCodeApi` 存在时刷新按钮走消息，否则提示快照模式 |
| `core/cli.mjs` | CLI | refresh/html/payload/summary/projects/models/branches/days/sessions/detail；`--json` 全部支持 |
| `extension.js` | 扩展壳 | `TokensViewProvider`：shell html 缓存到临时文件；消息协议 面板→宿主 `{type:"ready"\|"refresh"}`，宿主→面板 `{type:"payload",data,refresh}`；命令/状态栏 |
| `scripts/install.mjs` | 安装器 | 复制到 `~/.qoder-cn/extensions/<pub.name>-<ver>/` 并登记 `extensions.json`（location.path 用 `/c:/…` URI 风格） |
| `test/*.test.mjs` | 测试 | `node --test test/transcript.test.mjs test/refresh.test.mjs`；合成 jsonl + 临时 sqlite |

## Webview 消息协议（改动需两端同步）

```
panel → host: {type:"ready"}     首次加载完成后请求数据
panel → host: {type:"refresh"}   点击⟳（host 回 payload 后自行解除 busy 态）
host  → panel: {type:"payload", data:<panelPayload>, refresh:<stats|null>}
```

payload 短键：`s`=session 下标、`t`=epoch ms、`i/o`=输入/输出 token、`c`=积分(null=未计费)、
`x`=上下文占用比、`m`=model 下标、`r`=stop reason。sessions: `{id,ws,dir,branch,prompt}`，
models: `{name,provider}`。

## 常见任务

- **加一列/一个排行**：改 `core/panel.mjs` 模板（客户端聚合在 `aggBy`/`renderSessions`），
  如需新字段，先在 `report.mjs#buildPanelPayload` 的 sessions/requests 里加。
- **适配 Qoder 新版本 schema**：改 `transcript.mjs`（新行类型/字段）与 `appdb.mjs`（表结构），
  保持 try/catch 宽容降级；必要时升 `cache.mjs#INDEX_VERSION` 强制重建。
- **验证**：`node core/cli.mjs refresh --json`（看 newRequests/totalRequests）→
  `node core/cli.mjs html --open` → 与 `summary --range today` 对数；
  扩展侧改动需 `node scripts/install.mjs` + 重启 Qoder CN。
- **Edge 无头截图**（Windows UI 验证）：
  `"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless --disable-gpu
  --window-size=1600,2450 --screenshot=<绝对路径.png> --virtual-time-budget=12000 <file:///…>`。

## 代码风格

- core 全部 ESM `.mjs`、零依赖、函数式小模块；extension.js 保持 CJS（VSCode ext host 约束）。
- 注释解释“为什么”（口径、降级原因、平台坑），不复述代码。
- 面板内 JS 用 ES5 风格字符串拼接（模板字面量冲突），中文 UI 文案。
- Git 提交：conventional commits，中英混排均可；一次提交一个逻辑变更。

## 已知坑

- `QODER_HOME` 环境变量在 Qoder 内置终端里指向国际版 `~/.qoder` —— 本项目只认 `~/.qoder-cn`。
- `chat_session_messages.turn_total_tokens` 全空（实测），token 只能估算。
- BYOK profile 可能被删：capability 表和 `chat_sessions.model` 内联键是兜底来源。
- 转录里 `message.model` 可能是 `<synthetic>`/`auto`：真实键在 user 行 `businessModelKey` 与 runtime-config。
- Windows 下 spawn 用 `windowsHide:true`；文件 URL 需 `encodeURI` + cache-buster。
