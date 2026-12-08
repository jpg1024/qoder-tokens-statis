// Qoder Tokens 统计 — MCP App server (stdio, line-delimited JSON-RPC).
// Serves the panel as an mcp-app resource and exposes refresh as a real tool,
// so the ⟳ button inside Qoder performs an incremental re-scan of local data.
// Data layer: prefers in-process core modules (needs node:sqlite >= 22.5);
// otherwise falls back to spawning the system `node` against core/cli.mjs.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, "core", "cli.mjs");
const RESOURCE = "ui://qoder-tokens/panel.html";
const MAX_PAYLOAD_BYTES = 6 * 1024 * 1024;

let direct = null;
try {
  await import("node:sqlite");
  const { refresh, loadIndexSafe } = await import(pathToFileURL(path.join(HERE, "core", "refresh.mjs")).href);
  const { buildPanelPayload } = await import(pathToFileURL(path.join(HERE, "core", "report.mjs")).href);
  direct = { refresh, loadIndexSafe, buildPanelPayload };
} catch {
  // bundled runtime without node:sqlite: CLI subprocess path below
}

function runCli() {
  return new Promise((resolve, reject) => {
    const child = spawn("node", [CLI, "payload", "--json"], { windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => reject(new Error(`需要 Node.js >= 22.5：${e.message}`)));
    child.on("close", (code) => {
      if (code === 0) {
        try { resolve(JSON.parse(out)); } catch (e) { reject(e); }
      } else reject(new Error(err || `cli exit ${code}`));
    });
  });
}

async function buildSnapshot() {
  if (direct) {
    const stats = await direct.refresh({});
    const index = await direct.loadIndexSafe();
    return { refresh: stats, payload: direct.buildPanelPayload(index) };
  }
  return runCli();
}

function trim(snapshot) {
  const p = snapshot.payload;
  let size = Buffer.byteLength(JSON.stringify(p), "utf8");
  let dropped = 0;
  while (size > MAX_PAYLOAD_BYTES && p.requests.length > 100) {
    const cut = Math.ceil(p.requests.length * 0.1);
    p.requests.splice(0, cut);
    dropped += cut;
    size = Buffer.byteLength(JSON.stringify(p), "utf8");
  }
  if (dropped > 0) p.truncated = { dropped };
  return snapshot;
}

const emptySchema = { type: "object", properties: {}, additionalProperties: false };
const tools = [
  {
    name: "open_tokens_panel",
    title: "Qoder Tokens 面板",
    description: "刷新并打开 Qoder CN 本机 token/积分消耗面板（本地只读解析）。",
    inputSchema: emptySchema,
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: RESOURCE } },
  },
  {
    name: "open_tokens_panel_global",
    title: "Tokens 统计工作台",
    description: "以独立工作台打开 Qoder CN token/积分消耗面板。",
    inputSchema: emptySchema,
    annotations: { readOnlyHint: true },
    _meta: { ui: { resourceUri: RESOURCE, visibility: ["app"] }, "qoder/ui": { entrypoints: [{ type: "global" }] } },
  },
  {
    name: "refresh_tokens_panel",
    title: "刷新数据",
    description: "增量重扫本机会话数据并返回最新面板数据（仅供面板页面调用）。",
    inputSchema: emptySchema,
    annotations: { readOnlyHint: true },
    _meta: { ui: { visibility: ["app"] } },
  },
];

async function pageHtml() {
  const [base, script, chart] = await Promise.all([
    readFile(new URL("./app.html", import.meta.url), "utf8"),
    readFile(new URL("./app.js", import.meta.url), "utf8"),
    readFile(new URL("./vendor/chart.umd.js", import.meta.url), "utf8"),
  ]);
  return base
    .replace("/* CHART */", () => chart)
    .replace("/* APP_SCRIPT */", () => script.replaceAll("</script", "<\\/script"));
}

let htmlCache = null;
async function html() {
  if (!htmlCache) htmlCache = await pageHtml();
  return htmlCache;
}

async function toolResult() {
  const snapshot = trim(await buildSnapshot());
  return {
    content: [{ type: "text", text: `Qoder Tokens：${snapshot.payload.totals.requests} 次请求 · ${snapshot.payload.totals.sessions} 个会话 · 更新于 ${snapshot.payload.generatedAt}` }],
    structuredContent: snapshot,
  };
}

let offersApps = false;
const reply = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

async function handle(request) {
  if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return reply({ id: null, error: { code: -32600, message: "Invalid request" } });
  }
  if (request.id === undefined) return;
  const { id, method, params = {} } = request;
  const fail = (code, message) => reply({ id, error: { code, message } });
  if (!params || typeof params !== "object" || Array.isArray(params)) return fail(-32602, "Parameters must be an object");
  switch (method) {
    case "initialize": {
      const mimeTypes = params.capabilities?.extensions?.["io.modelcontextprotocol/ui"]?.mimeTypes;
      offersApps = Array.isArray(mimeTypes) && mimeTypes.includes("text/html;profile=mcp-app");
      return reply({ id, result: {
        protocolVersion: ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"].includes(params.protocolVersion) ? params.protocolVersion : "2025-11-25",
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: "qoder-tokens", version: "0.1.1" },
      } });
    }
    case "ping":
      return reply({ id, result: {} });
    case "tools/list":
      return reply({ id, result: { tools: offersApps ? tools : tools.filter((t) => !t._meta["qoder/ui"]?.entrypoints) } });
    case "resources/list":
      return reply({ id, result: { resources: [{ uri: RESOURCE, name: "Qoder Tokens 面板", mimeType: "text/html;profile=mcp-app" }] } });
    case "resources/read": {
      if (params.uri !== RESOURCE) return fail(-32602, "Resource not found");
      return reply({ id, result: { contents: [{ uri: RESOURCE, mimeType: "text/html;profile=mcp-app", text: await html(),
        _meta: { "qoder/ui": { availableDisplayModes: ["inline", "fullscreen"], preferredDisplayMode: "fullscreen" } } }] } });
    }
    case "tools/call": {
      const args = params.arguments ?? {};
      if (Object.keys(args).length > 0) return reply({ id, result: { isError: true, content: [{ type: "text", text: "本工具不需要参数。" }] } });
      const ok = ["open_tokens_panel", "refresh_tokens_panel"].includes(params.name)
        || (offersApps && params.name === "open_tokens_panel_global");
      if (!ok) return reply({ id, result: { isError: true, content: [{ type: "text", text: "未知工具。" }] } });
      try {
        return reply({ id, result: await toolResult() });
      } catch (e) {
        return reply({ id, result: { isError: true, content: [{ type: "text", text: `刷新失败：${String(e?.message ?? e)}` }] } });
      }
    }
    default:
      return fail(-32601, "Method not supported");
  }
}

const maxLineBytes = 256 * 1024;
let buffer = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  let end;
  while ((end = buffer.indexOf(10)) !== -1) {
    const line = buffer.subarray(0, end);
    buffer = buffer.subarray(end + 1);
    if (line.length > maxLineBytes) { process.stderr.write("Request exceeds budget\n"); process.exit(1); }
    if (!line.toString("utf8").trim()) continue;
    try { handle(JSON.parse(line.toString("utf8"))).catch((e) => process.stderr.write(String(e?.message ?? e) + "\n")); }
    catch { reply({ id: null, error: { code: -32700, message: "Invalid JSON" } }); }
  }
  if (buffer.length > maxLineBytes) { process.stderr.write("Request exceeds budget\n"); process.exit(1); }
});
