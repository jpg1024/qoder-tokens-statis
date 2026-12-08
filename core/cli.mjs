#!/usr/bin/env node
// Qoder Tokens 统计 CLI (local, read-only).
//
//   node cli.mjs refresh   [--full] [--json]
//   node cli.mjs html      [--out <file>] [--open] [--json]
//   node cli.mjs payload   [--json]            # refresh + panel payload (for the extension host)
//   node cli.mjs summary   [--range today|yesterday|7d|30d|all] [--json]
//   node cli.mjs projects  [--range all] [--json]
//   node cli.mjs models    [--range all] [--json]
//   node cli.mjs branches  [--range all] [--json]
//   node cli.mjs days      [--range 30d] [--json]
//   node cli.mjs sessions  [--sort tokens|recent|credits|requests] [--limit 20] [--json]
//   node cli.mjs detail    --session <id> [--json]

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { panelPath, cacheDir } from "./config.mjs";
import { refresh, loadIndexSafe } from "./refresh.mjs";
import {
  buildPanelPayload,
  filterRequests,
  groupBy,
  groupByDay,
  listSessions,
  parseRange,
  sessionDetail,
  totals,
} from "./report.mjs";
import { renderPanelHtml } from "./panel.mjs";
import { formatTokens } from "./estimate.mjs";

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--full") args.full = true;
    else if (a === "--json") args.json = true;
    else if (a === "--open") args.open = true;
    else if (a === "--mode") args.mode = argv[++i];
    else if (a === "--range") args.range = argv[++i];
    else if (a === "--project") args.project = argv[++i];
    else if (a === "--sort") args.sort = argv[++i];
    else if (a === "--limit") args.limit = Number(argv[++i]);
    else if (a === "--session") args.session = argv[++i];
    else if (a === "--out") args.out = argv[++i];
    else args._.push(a);
  }
  return args;
}

function emit(args, payload, lines) {
  if (args.json) process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
  else for (const l of lines) process.stdout.write(l + "\n");
}

function credits(n) {
  const v = Number(n) || 0;
  return v >= 1 ? v.toFixed(2) : v.toFixed(4);
}

function openInBrowser(fileUrl) {
  const [cmd, cmdArgs] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", fileUrl]]
      : process.platform === "darwin"
        ? ["open", [fileUrl]]
        : ["xdg-open", [fileUrl]];
  try {
    spawn(cmd, cmdArgs, { detached: true, stdio: "ignore" }).unref();
  } catch {
    // best effort
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0] ?? "summary";

  if (command === "refresh") {
    const result = await refresh({ full: args.full });
    emit(args, result, [
      `扫描 ${result.scannedFiles} 个会话文件（解析 ${result.parsedFiles}，跳过 ${result.skippedFiles}）`,
      `新增请求 ${result.newRequests} 条，索引共 ${result.totalRequests} 条`,
      `数据库轮次 ${result.dbTurns} 条（挂载积分 ${result.creditUpdated}，补录 ${result.creditFallbackAdded}）`,
      `读取 ${(result.bytesRead / 1024).toFixed(1)} KB，耗时 ${result.durationMs} ms`,
    ]);
    return;
  }

  if (command === "html") {
    await refresh({ full: false });
    const index = await loadIndexSafe();
    const mode = args.mode === "webview" ? "webview" : "file";
    const payload = buildPanelPayload(index);
    const html = renderPanelHtml(payload, {
      mode,
      commandHint: `node "${path.join(path.dirname(fileURLToPath(import.meta.url)), "cli.mjs")} html --open"`,
    });
    const out = path.resolve(args.out ?? panelPath());
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, html, "utf8");
    const sizeKb = Math.round(Buffer.byteLength(html, "utf8") / 1024);
    if (args.open && mode === "file") openInBrowser(`file:///${encodeURI(out.replace(/\\/g, "/"))}?t=${Date.now()}`);
    emit(args, { out, sizeKb, generatedAt: payload.generatedAt, cacheDir: cacheDir() }, [
      `面板已生成：${out}（${sizeKb} KB）`,
      args.open ? "已尝试用默认浏览器打开。" : "用浏览器打开即可查看。",
    ]);
    return;
  }

  if (command === "payload") {
    const stats = await refresh({ full: false });
    const index = await loadIndexSafe();
    const payload = buildPanelPayload(index);
    if (args.json) {
      process.stdout.write(JSON.stringify({ refresh: stats, payload }) + "\n");
    } else {
      emit(args, payload, [`请求 ${payload.totals.requests} · 会话 ${payload.totals.sessions} · 模型 ${payload.totals.models}`]);
    }
    return;
  }

  const index = await loadIndexSafe();
  if (!index.requests.length) {
    emit(args, { error: "empty index" }, ["索引为空，请先运行：node cli.mjs refresh"]);
    return;
  }

  if (command === "summary") {
    const range = args.range ?? "all";
    const records = filterRequests(index, { range, project: args.project });
    const t = totals(index, records);
    emit(args, { range, project: args.project ?? null, ...t }, [
      `范围 ${parseRange(range).label}${args.project ? ` · 项目 ${args.project}` : ""}`,
      `Token（本地估算）in ${formatTokens(t.tokensIn)} / out ${formatTokens(t.tokensOut)}`,
      `请求 ${t.requests}（计费 ${t.billedRequests}）· 积分 ${credits(t.credits)}`,
      `会话 ${t.sessions} · 项目 ${t.projects} · 最近 ${t.lastTs ?? "-"}`,
    ]);
    return;
  }

  if (command === "days") {
    const records = filterRequests(index, { range: args.range ?? "30d" });
    const days = groupByDay(index, records);
    emit(args, { days }, days.map((d) => `${d.date}  token ${formatTokens(d.tokens)}  请求 ${d.requests}  积分 ${credits(d.credits)}`));
    return;
  }

  if (command === "projects" || command === "models" || command === "branches") {
    const key = command === "projects" ? "project" : command === "models" ? "model" : "branch";
    const rows = groupBy(index, filterRequests(index, { range: args.range ?? "all" }), key);
    emit(args, rows, rows.map((r) =>
      `${r.name}${r.provider ? ` [${r.provider}]` : ""}${r.roots ? ` (${r.roots[0] ?? "-"})` : ""}  token ${formatTokens(r.tokens)}  请求 ${r.requests}  会话 ${r.sessions}`,
    ));
    return;
  }

  if (command === "sessions") {
    const rows = listSessions(index, filterRequests(index, { range: args.range ?? "all", project: args.project }), {
      sort: args.sort ?? "tokens",
      limit: args.limit ?? 20,
    });
    emit(args, rows, rows.map((s) =>
      `${s.sessionId.slice(0, 8)}  [${s.workspace}]  ${s.branch ?? "-"}  ${s.models.join(",")}  token ${formatTokens(s.tokensIn + s.tokensOut)}  请求 ${s.requests}  ${s.lastTs ?? ""}\n    ${s.prompt ?? s.title ?? ""}`,
    ));
    return;
  }

  if (command === "detail") {
    if (!args.session) throw new Error("detail 需要 --session <sessionId>");
    const rows = sessionDetail(index, args.session);
    if (!rows) throw new Error(`未找到会话 ${args.session}`);
    emit(args, rows, rows.map((r) =>
      `${r.ts ?? "-"}  ${r.model} [${r.provider}]  in ${formatTokens(r.tokensIn)}  out ${formatTokens(r.tokensOut)}  积分 ${r.credits == null ? "-" : credits(r.credits)}  ${r.stopReason ?? ""}`,
    ));
    return;
  }

  throw new Error(`未知命令：${command}`);
}

main().catch((err) => {
  process.stderr.write(String(err?.message ?? err) + "\n");
  process.exit(1);
});
