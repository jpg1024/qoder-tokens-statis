# Qoder Tokens 统计（qoder-tokens-statis）

查询并可视化 **Qoder CN** 本机的 token 与积分消耗，做成一个 Qoder(VSCode) 扩展：
侧边栏 Webview 面板 + **一键手动刷新**，数据全程在本机只读解析，**不联网、不上传、零外部资源**。

> 产品概念参考了 [CuiCuZn/token-meter](https://github.com/CuiCuZn/token-meter)（token-panel 技能），
> 但本项目为独立实现：自研解析层、工作区/分支/供应商维度、Chart.js（本地内联）图表与扩展壳。

## 功能

- **时间筛选**：今天 / 昨天 / 本周 / 本月 / 全部 / 自定义日期区间（日历口径），卡片、趋势、排行、会话列表即时联动。
- **手动刷新**：面板右上「⟳ 刷新数据」→ 扩展宿主增量重扫（毫秒级）→ 原地更新，保留筛选与主题状态。
- **工作区维度**：显示 Qoder 工作区**完整名称**（来自应用数据库 `workspaces` 表）、目录路径、**git 分支**。
- **模型与供应商**：官方模型映射真名（`dfmodel → DeepSeek-V4-Flash`）；BYOK 自定义模型显示
  `BYOK · 模型名`，同名不同供应商分行统计；档案已删除的 BYOK 也尽量从 capability 表/会话内联键恢复。
- **积分 credits**：应用数据库每轮实扣真实值（Qoder 0.5.12+ 转录不再写 usage）。
- **主题**：白天 / 黑夜，首次跟随系统，选择后记忆。
- **会话明细**：点击任意行展开逐请求明细（模型、供应商、输入/输出 token、积分、上下文占用）。
- **导出**：`导出面板 HTML 并在浏览器打开` 命令生成单文件快照（自包含，可离线打开）。

## 数据口径

- Token 为**本地估算**：输入按请求前上下文累计、输出按回复内容（ASCII÷4、中文÷1.6），不含系统提示与工具定义。
- 一次模型请求 = 一段 assistant 片段链（`parentUuid` 串联 thinking/text/tool_use）。
- 数据源（全部只读）：
  - `~/.qoder-cn/projects/**/*.jsonl`（会话转录）
  - `%APPDATA%\com.qodercn.app.stable\main.sqlite`（轮次积分、会话标题/cwd/分支/模型、工作区、BYOK 映射）
  - `%APPDATA%\com.qodercn.app.stable\dynamic-text\qoder.v1.json`（模型目录标签）
- 缓存目录：`~/.qoder-cn/qoder_x_tokens_statis/`（`index.json` 增量索引 + `qoder-tokens-panel.html`）。
  卸载 = 删除扩展目录 + 删除缓存目录，无残留。

## 使用

1. 安装（见下）并重启 Qoder CN。
2. 点活动栏「Tokens 统计」图标 → 侧边面板自动加载。
3. 需要新数据时点「⟳ 刷新数据」（或状态栏项、命令面板 `Qoder Tokens: 刷新数据`）。

命令行（与扩展共用同一 core）：

```bash
node core/cli.mjs refresh --json
node core/cli.mjs html --open                 # 生成浏览器快照并打开
node core/cli.mjs summary --range today       # 今日摘要
node core/cli.mjs projects|models|branches|sessions|days|detail --session <id>
```

## 安装到 Qoder CN

要求：Node.js ≥ 22.5（`node:sqlite`）。

```bash
node scripts/install.mjs        # 或 scripts/install.ps1 / install.sh
```

脚本把扩展复制到 `~/.qoder-cn/extensions/jpg1024.qoder-tokens-statis-<version>/`
并登记到 `extensions.json`，重启 Qoder CN 生效。若 PATH 中没有 node，可在设置
`qoderTokens.nodePath` 指定完整路径。

## 开发

```bash
node --test test/transcript.test.mjs test/refresh.test.mjs
```

测试全部使用**合成假数据**（临时目录 + 内存 sqlite），不读取真实会话。
详见 [AGENTS.md](AGENTS.md)。

## 注意

- 面板 HTML 是静态快照，「更新于」之后的数据需重新生成/刷新。
- 导出 HTML 含会话标题与提问摘要，**请勿外发**。
- Qoder 大版本可能调整转录/数据库结构，解析层已宽容降级（缺库→仅转录；缺字段→估算/未知）。

## License

MIT，见 [LICENSE](LICENSE)。`vendor/chart.umd.js` 为 Chart.js v4.5.0（MIT，© Chart.js Contributors）。
