// Single-file HTML panel generator (UI approved in demo review).
// Zero external resources: Chart.js UMD is inlined from vendor/.
// Two modes:
//   file    - standalone snapshot; payload inlined; refresh button explains
//             that browser snapshots cannot self-refresh (copies the command).
//   webview - hosted inside the Qoder extension sidebar; no payload inline,
//             data arrives via postMessage and the ⟳ button round-trips to
//             the extension host for a real incremental refresh.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function chartJs() {
  return fs.readFileSync(path.join(HERE, "..", "vendor", "chart.umd.js"), "utf8");
}

export function renderPanelHtml(payload, { mode = "file", commandHint = "" } = {}) {
  const embedded = mode === "webview" ? "null" : JSON.stringify(payload).replace(/</g, "\\u003c");
  const cmd = (commandHint || "node core/cli.mjs html --open")
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return TEMPLATE.replace("__CHART__", () => chartJs())
    .replace("__MODE__", () => JSON.stringify(mode))
    .replace("__PAYLOAD__", () => embedded)
    .replaceAll("__CMD__", () => cmd);
}

const TEMPLATE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="gen-command" content="__CMD__">
<title>Qoder Tokens 统计</title>
<style>
  :root {
    --bg: #f4f6fa; --bg-grad: radial-gradient(1200px 500px at 80% -10%, rgba(99,102,241,.10), transparent 60%);
    --card: #ffffff; --border: #e5e8ef; --text: #1c2130; --muted: #6d7686;
    --accent: #6366f1; --accent-2: #8b5cf6; --accent-soft: rgba(99,102,241,.10);
    --amber: #f59e0b; --teal: #14b8a6; --rose: #f43f5e; --track: #eef1f6;
    --pill-active-bg: #ffffff; --shadow: 0 1px 3px rgba(23,26,40,.08), 0 4px 16px rgba(23,26,40,.05);
    --shadow-lg: 0 6px 24px rgba(23,26,40,.14);
    --grad-btn: linear-gradient(135deg, #6366f1, #8b5cf6);
    color-scheme: light;
  }
  :root[data-theme="dark"] {
    --bg: #0e1015; --bg-grad: radial-gradient(1200px 500px at 80% -10%, rgba(124,129,255,.14), transparent 60%);
    --card: #171a21; --border: #262b36; --text: #e7eaf0; --muted: #8f98a8;
    --accent: #7c81ff; --accent-2: #a78bfa; --accent-soft: rgba(124,129,255,.14);
    --amber: #fbbf24; --teal: #2dd4bf; --rose: #fb7185; --track: #21252e;
    --pill-active-bg: #2a2f3a; --shadow: 0 1px 3px rgba(0,0,0,.4), 0 4px 16px rgba(0,0,0,.25);
    --shadow-lg: 0 6px 24px rgba(0,0,0,.5);
    --grad-btn: linear-gradient(135deg, #6d72ff, #9a6cf5);
    color-scheme: dark;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg: #0e1015; --bg-grad: radial-gradient(1200px 500px at 80% -10%, rgba(124,129,255,.14), transparent 60%);
      --card: #171a21; --border: #262b36; --text: #e7eaf0; --muted: #8f98a8;
      --accent: #7c81ff; --accent-2: #a78bfa; --accent-soft: rgba(124,129,255,.14);
      --amber: #fbbf24; --teal: #2dd4bf; --rose: #fb7185; --track: #21252e;
      --pill-active-bg: #2a2f3a; --shadow: 0 1px 3px rgba(0,0,0,.4), 0 4px 16px rgba(0,0,0,.25);
      --shadow-lg: 0 6px 24px rgba(0,0,0,.5);
      --grad-btn: linear-gradient(135deg, #6d72ff, #9a6cf5);
      color-scheme: dark;
    }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); background-image: var(--bg-grad); background-attachment: fixed;
    color: var(--text); font: 14px/1.6 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; padding: 30px 20px 46px; }
  .wrap { max-width: 1160px; margin: 0 auto; }
  header { display: flex; align-items: flex-start; gap: 14px; flex-wrap: wrap; }
  .logo { width: 42px; height: 42px; border-radius: 12px; background: var(--grad-btn); flex: none;
    display: grid; place-items: center; box-shadow: var(--shadow-lg); margin-top: 2px; }
  .logo svg { width: 24px; height: 24px; }
  h1 { font-size: 21px; font-weight: 700; letter-spacing: .2px; }
  .sub { color: var(--muted); font-size: 12.5px; margin-top: 3px; }
  .head-actions { margin-left: auto; display: flex; gap: 10px; align-items: center; }
  .btn { display: inline-flex; align-items: center; gap: 7px; border: 0; cursor: pointer;
    font: inherit; font-size: 13.5px; font-weight: 600; color: #fff; border-radius: 10px;
    padding: 9px 18px; background: var(--grad-btn); box-shadow: 0 2px 10px rgba(99,102,241,.35);
    transition: transform .12s ease, box-shadow .12s ease, filter .12s ease; }
  .btn:hover { transform: translateY(-1px); box-shadow: 0 4px 16px rgba(99,102,241,.45); filter: brightness(1.06); }
  .btn:active { transform: translateY(0); box-shadow: 0 1px 6px rgba(99,102,241,.3); }
  .btn svg { width: 15px; height: 15px; }
  .btn.loading { pointer-events: none; opacity: .85; }
  .btn.loading .spin { animation: rot .9s linear infinite; }
  @keyframes rot { to { transform: rotate(360deg); } }
  .btn-ghost { background: var(--card); color: var(--text); border: 1px solid var(--border);
    box-shadow: var(--shadow); font-weight: 500; }
  .btn-ghost:hover { border-color: var(--accent); color: var(--accent); filter: none;
    box-shadow: 0 2px 10px rgba(99,102,241,.18); }
  .toast { position: fixed; left: 50%; bottom: 34px; transform: translateX(-50%) translateY(16px);
    background: var(--card); color: var(--text); border: 1px solid var(--border); box-shadow: var(--shadow-lg);
    padding: 10px 20px; border-radius: 12px; font-size: 13px; opacity: 0; pointer-events: none;
    transition: opacity .25s, transform .25s; z-index: 9; max-width: 80vw; }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  .toast b { color: var(--accent); }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 18px;
    background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 11px 14px;
    box-shadow: var(--shadow); }
  .pills { display: inline-flex; background: var(--track); border-radius: 11px; padding: 3px; gap: 2px; }
  .pills button { border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 13px;
    font-weight: 500; padding: 7px 15px; border-radius: 9px; cursor: pointer; transition: color .12s; }
  .pills button:hover { color: var(--text); }
  .pills button.active { background: var(--pill-active-bg); color: var(--text); font-weight: 700;
    box-shadow: var(--shadow); border-radius: 8px; }
  .dates { display: inline-flex; align-items: center; gap: 7px; color: var(--muted); font-size: 12.5px; }
  .dates input { font: inherit; font-size: 13px; color: var(--text); background: var(--bg);
    border: 1px solid var(--border); border-radius: 9px; padding: 6px 10px; }
  .dates input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 13px; margin: 15px 0; }
  @media (max-width: 900px) { .cards { grid-template-columns: repeat(2, 1fr); } }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 15px 17px;
    box-shadow: var(--shadow); position: relative; overflow: hidden; }
  .card::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 3px; background: var(--bar, var(--accent)); }
  .card .label { color: var(--muted); font-size: 12.5px; display: flex; align-items: center; gap: 6px; }
  .card .total { font-size: 27px; font-weight: 720; margin: 3px 0 3px; letter-spacing: .2px; }
  .card .meta { font-size: 12px; color: var(--muted); }
  .card .meta b { color: var(--text); font-weight: 600; }
  .delta { font-size: 11.5px; font-weight: 700; padding: 2px 8px; border-radius: 99px; }
  .delta.up { color: #059669; background: rgba(16,185,129,.13); }
  .delta.down { color: var(--rose); background: rgba(244,63,94,.12); }
  .panel { background: var(--card); border: 1px solid var(--border); border-radius: 14px;
    padding: 17px 19px; margin-bottom: 14px; box-shadow: var(--shadow); }
  h2 { font-size: 15px; font-weight: 650; margin-bottom: 12px; display: flex; align-items: center; gap: 8px; }
  h2 .hint { color: var(--muted); font-size: 12px; font-weight: 400; }
  .grid2 { display: grid; grid-template-columns: 3fr 2fr; gap: 14px; }
  @media (max-width: 900px) { .grid2 { grid-template-columns: 1fr; } }
  .grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 14px; }
  @media (max-width: 1000px) { .grid3 { grid-template-columns: 1fr; } }
  .chart-box { position: relative; height: 250px; }
  .donut-box { position: relative; height: 250px; display: grid; place-items: center; }
  .rank-row { display: grid; grid-template-columns: minmax(0, 44%) 1fr auto; gap: 10px; align-items: center;
    padding: 6px 0; font-size: 13px; }
  .rank-name { overflow: hidden; }
  .rank-name .n { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rank-name .p { color: var(--muted); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rank-track { background: var(--track); border-radius: 5px; height: 15px; overflow: hidden; }
  .rank-bar { height: 100%; border-radius: 5px; min-width: 3px;
    background: linear-gradient(90deg, var(--accent), var(--accent-2)); }
  .rank-val { color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rank-val b { color: var(--text); }
  .badge { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600;
    border-radius: 99px; padding: 2px 9px; border: 1px solid transparent; font-family: Consolas, monospace; }
  .badge.branch { color: var(--teal); background: color-mix(in srgb, var(--teal) 12%, transparent);
    border-color: color-mix(in srgb, var(--teal) 30%, transparent); }
  .badge.model { color: var(--accent); background: var(--accent-soft);
    border-color: color-mix(in srgb, var(--accent) 25%, transparent); font-family: inherit; }
  .badge.model.byok { color: var(--amber); background: color-mix(in srgb, var(--amber) 12%, transparent);
    border-color: color-mix(in srgb, var(--amber) 32%, transparent); }
  .ws-chip { color: var(--accent-2); background: color-mix(in srgb, var(--accent-2) 11%, transparent);
    border-radius: 6px; padding: 1px 7px; font-size: 11.5px; font-weight: 600; }
  .dir { color: var(--muted); font-size: 12px; font-family: Consolas, monospace; }
  .session-scroll { max-height: 520px; overflow: auto; border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; color: var(--muted); font-weight: 600; font-size: 12px; padding: 8px 9px;
    border-bottom: 1px solid var(--border); white-space: nowrap; position: sticky; top: 0;
    background: var(--card); z-index: 2; }
  td { padding: 8px 9px; border-bottom: 1px solid var(--border); vertical-align: top; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tbody tr.srow { cursor: pointer; transition: background .12s; }
  tbody tr.srow:hover { background: var(--accent-soft); }
  .expander { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 6px;
    color: var(--muted); transition: transform .15s, background .12s; }
  tr.srow:hover .expander { background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); }
  tr.srow.open .expander { transform: rotate(90deg); color: var(--accent); }
  .prompt { color: var(--muted); max-width: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  tr.drow > td { padding: 4px 12px 14px; background: color-mix(in srgb, var(--accent) 4%, transparent); }
  tr.drow table { font-size: 12.5px; }
  tr.drow th, tr.drow td { padding: 5px 9px; }
  .detail-scroll { max-height: 330px; overflow-y: auto; border: 1px solid var(--border); border-radius: 10px;
    background: var(--card); }
  .ctx-cell { min-width: 92px; }
  .ctx-track { background: var(--track); border-radius: 3px; height: 7px; overflow: hidden; margin-top: 4px; }
  .ctx-bar { height: 100%; background: linear-gradient(90deg, var(--amber), var(--rose)); min-width: 2px; border-radius: 3px; }
  .empty { color: var(--muted); font-size: 13px; padding: 10px 0; }
  footer { color: var(--muted); font-size: 12px; margin-top: 20px; line-height: 1.9; }
  code { background: var(--track); border-radius: 5px; padding: 2px 7px; font-size: 11.5px; font-family: Consolas, monospace; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="logo">
      <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">
        <path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-8"/><path d="M22 20H2"/>
      </svg>
    </div>
    <div>
      <h1>Qoder Tokens 统计</h1>
      <p class="sub">更新于 <span id="genAt">-</span> · 数据来源：Qoder CN 本机会话记录与应用数据库 · 全程本地解析，不联网</p>
    </div>
    <div class="head-actions">
      <button type="button" class="btn" id="refreshBtn" title="重新扫描本机数据并更新面板">
        <svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
          <path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>
        </svg>
        <span id="refreshLabel">刷新数据</span>
      </button>
      <button type="button" class="btn btn-ghost" id="themeBtn" title="切换白天 / 黑夜主题">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>
        </svg>
        <span id="themeLabel">白天</span>
      </button>
    </div>
  </header>

  <div class="toolbar">
    <div class="pills" id="pills">
      <button type="button" data-preset="today">今天</button>
      <button type="button" data-preset="yesterday">昨天</button>
      <button type="button" data-preset="week">本周</button>
      <button type="button" data-preset="month">本月</button>
      <button type="button" data-preset="all" class="active">全部</button>
    </div>
    <div class="dates">
      <input type="date" id="dateFrom" aria-label="开始日期">
      <span>~</span>
      <input type="date" id="dateTo" aria-label="结束日期">
    </div>
    <span style="margin-left:auto;color:var(--muted);font-size:12px" id="filterEcho"></span>
  </div>

  <section class="cards" id="cards"></section>

  <div class="grid2">
    <section class="panel">
      <h2>Token 趋势 <span class="hint" id="trendHint"></span></h2>
      <div class="chart-box"><canvas id="trendChart"></canvas></div>
    </section>
    <section class="panel">
      <h2>模型占比 <span class="hint">按 Token · 供应商已区分</span></h2>
      <div class="donut-box"><canvas id="modelChart"></canvas></div>
    </section>
  </div>

  <div class="grid3">
    <section class="panel">
      <h2>按工作区 <span class="hint">名称完整显示</span></h2>
      <div id="byWorkspace"></div>
    </section>
    <section class="panel">
      <h2>按分支 <span class="hint">git branch</span></h2>
      <div id="byBranch"></div>
    </section>
    <section class="panel">
      <h2>按供应商 <span class="hint">provider</span></h2>
      <div id="byProvider"></div>
    </section>
  </div>

  <section class="panel">
    <h2>会话列表 <span class="hint">点击任意行展开逐请求明细</span></h2>
    <div class="session-scroll"><table id="sessions"></table></div>
  </section>

  <footer>
    ① Token 数为本地估算（输入按请求前上下文累计，输出按回复内容估算；ASCII÷4、中文÷1.6），不代表官方账单口径。<br>
    ② 积分 credits 为应用数据库每轮真实扣减值，粒度：一轮提问 = 一条记录。<br>
    ③ 页面为静态快照，Chart.js 已内联，无任何外部资源；含提问摘要，请勿外发。<span id="snapNote"></span>
  </footer>
</div>

<div class="toast" id="toast"></div>

<script>__CHART__</script>
<script id="payload" type="application/json">__PAYLOAD__</script>
<script>
(function () {
  var MODE = __MODE__;
  var vscode = null;
  try { if (window.acquireVsCodeApi) vscode = window.acquireVsCodeApi(); } catch (e) {}
  var data = null;
  var state = { preset: "all", from: "", to: "" };
  var DAY = 86400000;

  var root = document.documentElement;
  var themeLabel = document.getElementById("themeLabel");
  function sysDark() { return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches; }
  function isDark() { var t = root.getAttribute("data-theme"); return t ? t === "dark" : sysDark(); }
  function paint() { themeLabel.textContent = isDark() ? "黑夜" : "白天"; }
  try { var st = localStorage.getItem("qts-theme"); if (st) root.setAttribute("data-theme", st); } catch (e) {}
  paint();

  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  function fmt(n) {
    n = Math.round(Number(n) || 0);
    if (n >= 1e8) return (n / 1e8).toFixed(2) + "亿";
    if (n >= 1e4) return (n / 1e4 >= 100 ? (n / 1e4).toFixed(0) : (n / 1e4).toFixed(1)) + "万";
    return String(n);
  }
  function fmtX(n) { return Math.round(Number(n) || 0).toLocaleString("zh-CN"); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function dkey(ms) { var d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function fmtTime(ms) { var d = new Date(ms); return (d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function shortDir(p) { var seg = String(p).split(/[\\\\/]/); return seg.slice(-2).join("\\\\"); }

  var toast = document.getElementById("toast");
  var toastTimer = null;
  function showToast(html) {
    toast.innerHTML = html; toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 3200);
  }

  // ---------- refresh button ----------
  var refreshBtn = document.getElementById("refreshBtn");
  var refreshLabel = document.getElementById("refreshLabel");
  var genCmd = (document.querySelector('meta[name="gen-command"]') || {}).content || "";
  function setBusy(on) {
    refreshBtn.classList.toggle("loading", on);
    refreshLabel.textContent = on ? "刷新中…" : "刷新数据";
  }
  refreshBtn.addEventListener("click", function () {
    if (vscode) {
      setBusy(true);
      vscode.postMessage({ type: "refresh" });
    } else {
      showToast("浏览器快照无法自行刷新。在 Qoder 侧边面板点「刷新数据」，或复制命令重跑：<code>" +
        genCmd.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</code>");
      try {
        if (navigator.clipboard) navigator.clipboard.writeText(genCmd);
      } catch (e) {}
    }
  });
  if (MODE === "file") {
    document.getElementById("snapNote").innerHTML = " 浏览器快照为静态文件，重新统计请重跑生成命令或在 Qoder 侧边面板刷新。";
  }

  // ---------- filtering ----------
  function rangeOf(preset) {
    var now = new Date(), y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    function sod(off) { return new Date(y, m, d + off).getTime(); }
    if (preset === "today") return { since: sod(0), until: sod(1) };
    if (preset === "yesterday") return { since: sod(-1), until: sod(0) };
    if (preset === "week") { var mo = (now.getDay() + 6) % 7; return { since: sod(-mo), until: sod(-mo + 7) }; }
    if (preset === "month") return { since: new Date(y, m, 1).getTime(), until: new Date(y, m + 1, 1).getTime() };
    return { since: null, until: null };
  }
  function activeRange() {
    if (state.preset === "custom") {
      var f = state.from ? new Date(state.from + "T00:00:00").getTime() : null;
      var t = state.to ? new Date(state.to + "T00:00:00").getTime() + DAY : null;
      if (f && t && f > t) { var x = f; f = t; t = x; }
      var lb = (f ? dkey(f) : "最早") + " ~ " + (t ? dkey(t - DAY) : "现在");
      return { since: f, until: t, label: lb };
    }
    var r = rangeOf(state.preset);
    var names = { today: "今天", yesterday: "昨天", week: "本周", month: "本月", all: "全部" };
    return { since: r.since, until: r.until, label: names[state.preset] };
  }
  function rowsFor(rg) {
    if (!data) return [];
    return data.requests.filter(function (q) {
      if (rg.since !== null && q.t < rg.since) return false;
      if (rg.until !== null && q.t >= rg.until) return false;
      return true;
    });
  }

  // ---------- KPI ----------
  function sumTokens(rs) {
    var i = 0, o = 0, c = 0;
    rs.forEach(function (q) { i += q.i; o += q.o; c += q.c || 0; });
    return { i: i, o: o, c: c };
  }
  function renderCards(rs, rg) {
    var host = document.getElementById("cards");
    host.innerHTML = "";
    var t = sumTokens(rs);
    var sset = {}; var wsSet = {};
    rs.forEach(function (q) { sset[q.s] = 1; wsSet[data.sessions[q.s].ws] = 1; });
    var deltaTok = null, deltaCred = null;
    if (rg.since !== null && rg.until !== null) {
      var len = rg.until - rg.since;
      var prev = rowsFor({ since: rg.since - len, until: rg.since });
      var pt = sumTokens(prev);
      if (pt.i + pt.o > 0) deltaTok = Math.round(((t.i + t.o) / (pt.i + pt.o) - 1) * 100);
      if (pt.c > 0) deltaCred = Math.round((t.c / pt.c - 1) * 100);
    }
    function add(bar, label, total, meta, delta) {
      var card = el("div", "card"); card.style.setProperty("--bar", bar);
      var lab = el("div", "label", label);
      if (delta !== null && delta !== undefined && isFinite(delta)) {
        var d = el("span", "delta " + (delta >= 0 ? "up" : "down"), (delta >= 0 ? "▲ " : "▼ ") + Math.abs(delta) + "%");
        d.title = "与上一周期对比";
        lab.appendChild(d);
      }
      card.appendChild(lab);
      card.appendChild(el("div", "total", total));
      var m = el("div", "meta"); m.innerHTML = meta; card.appendChild(m);
      host.appendChild(card);
    }
    add("var(--accent)", "Token 合计 · " + rg.label, fmt(t.i + t.o),
      "输入 <b>" + fmt(t.i) + "</b> · 输出 <b>" + fmt(t.o) + "</b> · 本地估算", deltaTok);
    add("var(--teal)", "请求数", fmtX(rs.length), "模型调用 · 两代口径可比", null);
    add("var(--accent-2)", "活跃会话", fmtX(Object.keys(sset).length),
      "覆盖 <b>" + Object.keys(wsSet).length + "</b> 个工作区", null);
    add("var(--amber)", "积分 credits", (Math.round(t.c * 100) / 100).toFixed(2),
      "数据库每轮实扣 · 真实值", deltaCred);
  }

  // ---------- charts ----------
  var trendChart = null, modelChart = null;
  function renderTrend(rs, rg) {
    var since = rg.since, until = rg.until;
    if ((since === null || until === null) && rs.length) {
      var mn = Infinity, mx = -Infinity;
      rs.forEach(function (q) { mn = Math.min(mn, q.t); mx = Math.max(mx, q.t); });
      if (since === null) { since = new Date(mn); since.setHours(0, 0, 0, 0); since = since.getTime(); }
      if (until === null) { var e = new Date(mx); e.setHours(0, 0, 0, 0); until = e.getTime() + DAY; }
    }
    var labels = [], ins = [], outs = [];
    if (since === null || until === null || !rs.length) {
      document.getElementById("trendHint").textContent = "（" + rg.label + "）";
      if (trendChart) { trendChart.destroy(); trendChart = null; }
      renderEmpty("trendChart");
      return;
    }
    var byDay = {};
    rs.forEach(function (q) { var k = dkey(q.t); var b = byDay[k] || (byDay[k] = [0, 0]); b[0] += q.i; b[1] += q.o; });
    var cur = new Date(since); cur.setHours(0, 0, 0, 0);
    while (cur.getTime() < until) {
      var k = dkey(cur.getTime()); var b = byDay[k] || [0, 0];
      labels.push(k.slice(5)); ins.push(b[0]); outs.push(b[1]);
      cur = new Date(cur.getTime() + DAY);
    }
    document.getElementById("trendHint").textContent = "（" + rg.label + "）" + labels.length + " 天";
    var muted = cssVar("--muted");
    if (trendChart) trendChart.destroy();
    trendChart = new Chart(document.getElementById("trendChart"), {
      type: "bar",
      data: { labels: labels, datasets: [
        { label: "输入", data: ins, backgroundColor: cssVar("--accent"), borderRadius: 4, maxBarThickness: 26 },
        { label: "输出", data: outs, backgroundColor: cssVar("--amber"), borderRadius: 4, maxBarThickness: 26 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false,
        scales: { x: { stacked: true, grid: { display: false }, ticks: { color: muted, maxTicksLimit: 12, font: { size: 11 } } },
                  y: { stacked: true, grid: { color: cssVar("--border") }, ticks: { color: muted, font: { size: 11 }, callback: function (v) { return fmt(v); } } } },
        plugins: { legend: { position: "top", align: "end", labels: { color: muted, usePointStyle: true, pointStyle: "rectRounded", boxWidth: 10 } },
          tooltip: { callbacks: { label: function (ctx) { return ctx.dataset.label + " " + fmtX(ctx.raw); } } } } }
    });
  }
  function renderEmpty(id) {
    var c = document.getElementById(id);
    var ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = cssVar("--muted");
    ctx.font = "13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("所选范围内暂无数据", c.width / 2, c.height / 2);
  }
  function renderModelDonut(rs) {
    var agg = {};
    rs.forEach(function (q) { var m = data.models[q.m]; agg[m.name] = (agg[m.name] || 0) + q.i + q.o; });
    var names = Object.keys(agg).sort(function (a, b) { return agg[b] - agg[a]; });
    if (!names.length) {
      if (modelChart) { modelChart.destroy(); modelChart = null; }
      renderEmpty("modelChart");
      return;
    }
    var colors = [cssVar("--accent"), cssVar("--amber"), cssVar("--teal"), cssVar("--rose"), cssVar("--accent-2"), "#64748b"];
    if (modelChart) modelChart.destroy();
    modelChart = new Chart(document.getElementById("modelChart"), {
      type: "doughnut",
      data: { labels: names, datasets: [{ data: names.map(function (n) { return agg[n]; }),
        backgroundColor: names.map(function (_, i) { return colors[i % colors.length]; }),
        borderColor: cssVar("--card"), borderWidth: 3, hoverOffset: 8 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: "62%", animation: false,
        plugins: { legend: { position: "right", labels: { color: cssVar("--muted"), usePointStyle: true, pointStyle: "circle", boxWidth: 8, font: { size: 12 } } },
          tooltip: { callbacks: { label: function (ctx) {
            var tot = ctx.dataset.data.reduce(function (a, b) { return a + b; }, 0);
            return ctx.label + " " + fmt(ctx.raw) + "（" + ((ctx.raw / tot) * 100).toFixed(1) + "%）"; } } } } }
    });
  }

  // ---------- rankings ----------
  function paintRank(host, list, subKey) {
    var box = document.getElementById(host);
    box.innerHTML = "";
    if (!list.length) { box.appendChild(el("div", "empty", "所选范围内暂无数据。")); return; }
    var max = Math.max.apply(null, list.map(function (r) { return r.v; })) || 1;
    list.forEach(function (r) {
      var row = el("div", "rank-row");
      var name = el("div", "rank-name");
      var n = el("div", "n", r.n); n.title = r.n;
      name.appendChild(n);
      if (r[subKey]) { var p = el("div", "p", r[subKey]); p.title = r[subKey]; name.appendChild(p); }
      var track = el("div", "rank-track");
      var bar = el("div", "rank-bar");
      bar.style.width = Math.max(2, Math.round((r.v / max) * 100)) + "%";
      if (r.color) bar.style.background = r.color;
      track.appendChild(bar);
      var val = el("div", "rank-val");
      val.innerHTML = "<b>" + fmt(r.v) + "</b> · " + fmtX(r.q) + " 次";
      val.title = fmtX(r.v) + " tokens";
      row.appendChild(name); row.appendChild(track); row.appendChild(val);
      box.appendChild(row);
    });
  }
  function aggBy(rs, keyFn) {
    var map = {};
    rs.forEach(function (q) {
      var k = keyFn(q); if (!k || !k.n) return;
      var b = map[k.n] || (map[k.n] = { n: k.n, p: k.p, v: 0, q: 0, color: k.color });
      b.v += q.i + q.o; b.q += 1;
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.v - a.v; }).slice(0, 8);
  }
  function renderRanks(rs) {
    paintRank("byWorkspace", aggBy(rs, function (q) { var s = data.sessions[q.s]; return { n: s.ws, p: s.dir }; }), "p");
    paintRank("byBranch", aggBy(rs, function (q) { var s = data.sessions[q.s]; return { n: s.branch, p: s.ws, color: "linear-gradient(90deg, var(--teal), var(--accent))" }; }), "p");
    paintRank("byProvider", aggBy(rs, function (q) { return { n: data.models[q.m].provider }; }), "");
  }

  // ---------- sessions ----------
  function renderSessions(rs) {
    var byS = {};
    rs.forEach(function (q) {
      var b = byS[q.s] || (byS[q.s] = { s: q.s, i: 0, o: 0, n: 0, last: 0, models: {} });
      b.i += q.i; b.o += q.o; b.n += 1; b.last = Math.max(b.last, q.t);
      b.models[data.models[q.m].name] = 1;
    });
    var list = Object.keys(byS).map(function (k) { return byS[k]; })
      .sort(function (a, b) { return (b.i + b.o) - (a.i + a.o); });
    var t = document.getElementById("sessions");
    t.innerHTML = "";
    var thead = el("thead"), htr = el("tr");
    ["", "最近活动", "工作区", "目录", "分支", "模型", "输入", "输出", "合计", "请求", "会话标题"].forEach(function (lab, idx) {
      htr.appendChild(el("th", idx >= 6 && idx <= 9 ? "num" : "", lab));
    });
    thead.appendChild(htr); t.appendChild(thead);
    var tbody = el("tbody"); t.appendChild(tbody);
    if (!list.length) {
      var er = el("tr"); var ec = el("td", "", "所选范围内暂无会话记录。"); ec.colSpan = 11; er.appendChild(ec); tbody.appendChild(er);
      return;
    }
    list.forEach(function (b) {
      var s = data.sessions[b.s];
      var tr = el("tr", "srow");
      var td0 = el("td"); td0.appendChild(el("span", "expander", "▸")); tr.appendChild(td0);
      function cell(fn, cls) { var td = el("td", cls || ""); fn(td); tr.appendChild(td); }
      cell(function (td) { td.textContent = fmtTime(b.last); });
      cell(function (td) { td.appendChild(el("span", "ws-chip", s.ws)); });
      cell(function (td) { td.className = "dir"; td.textContent = shortDir(s.dir); td.title = s.dir; });
      cell(function (td) { if (s.branch) td.appendChild(el("span", "badge branch", s.branch)); else td.textContent = "-"; });
      cell(function (td) {
        Object.keys(b.models).forEach(function (mn, i) {
          if (i) td.appendChild(document.createTextNode(" "));
          td.appendChild(el("span", "badge model" + (mn.indexOf("BYOK") !== -1 || mn.indexOf("自定义") !== -1 ? " byok" : ""), mn));
        });
      });
      cell(function (td) { td.textContent = fmt(b.i); td.title = fmtX(b.i); }, "num");
      cell(function (td) { td.textContent = fmt(b.o); td.title = fmtX(b.o); }, "num");
      cell(function (td) { td.innerHTML = "<b>" + fmt(b.i + b.o) + "</b>"; td.title = fmtX(b.i + b.o); }, "num");
      cell(function (td) { td.textContent = b.n; }, "num");
      cell(function (td) { td.className = "prompt"; td.textContent = s.prompt || "-"; td.title = s.prompt || ""; });
      tbody.appendChild(tr);

      var open = false, drow = null;
      tr.addEventListener("click", function () {
        if (open) { open = false; tr.classList.remove("open"); if (drow) drow.style.display = "none"; return; }
        open = true; tr.classList.add("open");
        if (!drow) {
          drow = el("tr", "drow");
          var host = el("td"); host.colSpan = 11;
          host.appendChild(buildDetail(b.s, rs));
          drow.appendChild(host);
          tr.parentNode.insertBefore(drow, tr.nextSibling);
        }
        drow.style.display = "";
      });
    });
  }
  function buildDetail(sid, rs) {
    var list = rs.filter(function (q) { return q.s === sid; }).sort(function (a, b) { return a.t - b.t; });
    var box = el("div");
    var t = el("table");
    var head = el("tr");
    [["时间", ""], ["模型", ""], ["供应商", ""], ["输入 Token", "num"], ["输出 Token", "num"], ["积分", "num"], ["上下文占用", "num"], ["结束", ""]].forEach(function (p) {
      head.appendChild(el("th", p[1], p[0]));
    });
    var thead = el("thead"); thead.appendChild(head); t.appendChild(thead);
    var tb = el("tbody");
    list.forEach(function (q) {
      var m = data.models[q.m];
      var r = el("tr");
      function td(fn, cls) { var c = el("td", cls || ""); fn(c); r.appendChild(c); }
      td(function (c) { c.textContent = fmtTime(q.t); });
      td(function (c) { c.appendChild(el("span", "badge model" + (m.name.indexOf("BYOK") !== -1 || m.name.indexOf("自定义") !== -1 ? " byok" : ""), m.name)); });
      td(function (c) { c.textContent = m.provider; });
      td(function (c) { c.textContent = fmtX(q.i); }, "num");
      td(function (c) { c.textContent = fmtX(q.o); }, "num");
      td(function (c) { c.textContent = q.c != null ? q.c.toFixed(2) : "-"; }, "num");
      td(function (c) {
        if (q.x != null) {
          c.appendChild(el("span", "", (q.x * 100).toFixed(1) + "%"));
          var tk = el("div", "ctx-track"); var bar = el("div", "ctx-bar");
          bar.style.width = Math.min(100, Math.max(2, q.x * 100)) + "%";
          tk.appendChild(bar); c.appendChild(tk);
        } else c.textContent = "-";
      }, "num ctx-cell");
      td(function (c) { c.textContent = q.r || "-"; });
      tb.appendChild(r);
    });
    t.appendChild(tb);
    var sc = el("div", "detail-scroll"); sc.appendChild(t); box.appendChild(sc);
    return box;
  }

  // ---------- events ----------
  var pills = document.getElementById("pills");
  var fromEl = document.getElementById("dateFrom"), toEl = document.getElementById("dateTo");
  Array.prototype.forEach.call(pills.querySelectorAll("button"), function (b) {
    b.addEventListener("click", function () {
      state.preset = b.getAttribute("data-preset"); state.from = ""; state.to = "";
      fromEl.value = ""; toEl.value = "";
      render();
    });
  });
  function onDate() {
    if (!fromEl.value && !toEl.value) state.preset = "all";
    else state.preset = "custom";
    state.from = fromEl.value; state.to = toEl.value;
    Array.prototype.forEach.call(pills.querySelectorAll("button"), function (b) {
      b.classList.toggle("active", b.getAttribute("data-preset") === state.preset);
    });
    render();
  }
  fromEl.addEventListener("change", onDate);
  toEl.addEventListener("change", onDate);
  document.getElementById("themeBtn").addEventListener("click", function () {
    var next = isDark() ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("qts-theme", next); } catch (e) {}
    paint();
    render();
  });

  function render() {
    if (!data) return;
    var rg = activeRange();
    var rs = rowsFor(rg);
    document.getElementById("filterEcho").textContent = "筛选：" + rg.label + " · " + rs.length + " 次请求";
    renderCards(rs, rg);
    renderTrend(rs, rg);
    renderModelDonut(rs);
    renderRanks(rs);
    renderSessions(rs);
  }

  function applyPayload(p, refreshInfo) {
    data = p;
    var g = new Date(p.generatedAt);
    document.getElementById("genAt").textContent =
      g.getFullYear() + "-" + pad(g.getMonth() + 1) + "-" + pad(g.getDate()) + " " + pad(g.getHours()) + ":" + pad(g.getMinutes());
    setBusy(false);
    if (refreshInfo) {
      showToast("✓ 增量刷新完成：新增 <b>" + fmtX(refreshInfo.newRequests) + "</b> 条请求 · 共 <b>" +
        fmtX(refreshInfo.totalRequests) + "</b> 条 · 耗时 <b>" + refreshInfo.durationMs + "</b> ms");
    }
    render();
  }

  if (vscode && MODE === "webview") {
    window.addEventListener("message", function (ev) {
      var msg = ev.data || {};
      if (msg.type === "payload") applyPayload(msg.data, msg.refresh);
    });
    vscode.postMessage({ type: "ready" });
    document.getElementById("snapNote").textContent = " 面板运行在 Qoder 侧边栏，点击「刷新数据」即时更新。";
  } else {
    var node = document.getElementById("payload");
    applyPayload(JSON.parse(node.textContent), null);
  }
})();
</script>
</body>
</html>
`;
