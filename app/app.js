// Qoder Tokens panel — MCP App page logic (host protocol + rendering).
// Data flow: host delivers the entry tool result (ui/notifications/tool-result);
// the ⟳ button calls refresh_tokens_panel through the host and re-renders
// in place, keeping filter and theme state.

const pending = new Map();
let seq = 0;
let ready = false;
let closed = false;
let busy = false;
let data = null;
let context = {};
let manualTheme = null;

const $ = (id) => document.getElementById(id);
const send = (message) => window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");

function request(method, params) {
  if (closed || pending.size >= 8) return Promise.reject(new Error("页面已不可用，请重新打开面板"));
  const id = `qts-${++seq}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("请求超时，请刷新重试")); }, 30000);
    pending.set(id, { resolve, reject, timer });
    try { send({ id, method, params }); }
    catch { clearTimeout(timer); pending.delete(id); reject(new Error("无法连接宿主，请重新打开面板")); }
  });
}

function report(text, isError) {
  $("statusText").textContent = text;
  $("statusText").style.color = isError ? "var(--rose)" : "";
}

let toastTimer = null;
function showToast(html) {
  const t = $("toast");
  t.innerHTML = html;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
}

// ---------- theme ----------
function isDark() {
  if (manualTheme) return manualTheme === "dark";
  return context.theme === "dark";
}
function paintTheme() {
  document.documentElement.setAttribute("data-theme", isDark() ? "dark" : "light");
  $("themeLabel").textContent = isDark() ? "黑夜" : "白天";
}
$("themeBtn").addEventListener("click", () => {
  manualTheme = isDark() ? "light" : "dark";
  paintTheme();
  render();
});

// ---------- helpers ----------
const DAY = 86400000;
function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function fmt(n) {
  n = Math.round(Number(n) || 0);
  if (n >= 1e8) return (n / 1e8).toFixed(2) + "亿";
  if (n >= 1e4) return (n / 1e4 >= 100 ? (n / 1e4).toFixed(0) : (n / 1e4).toFixed(1)) + "万";
  return String(n);
}
function fmtX(n) { return Math.round(Number(n) || 0).toLocaleString("zh-CN"); }
function pad(n) { return String(n).padStart(2, "0"); }
function dkey(ms) { const d = new Date(ms); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function fmtTime(ms) { const d = new Date(ms); return (d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
function shortDir(p) { const seg = String(p).split(/[\\/]/); return seg.slice(-2).join("\\"); }

// ---------- filtering ----------
const state = { preset: "all", from: "", to: "" };
function rangeOf(preset) {
  const now = new Date(); const y = now.getFullYear(); const m = now.getMonth(); const d = now.getDate();
  const sod = (off) => new Date(y, m, d + off).getTime();
  if (preset === "today") return { since: sod(0), until: sod(1) };
  if (preset === "yesterday") return { since: sod(-1), until: sod(0) };
  if (preset === "week") { const mo = (now.getDay() + 6) % 7; return { since: sod(-mo), until: sod(-mo + 7) }; }
  if (preset === "month") return { since: new Date(y, m, 1).getTime(), until: new Date(y, m + 1, 1).getTime() };
  return { since: null, until: null };
}
function activeRange() {
  if (state.preset === "custom") {
    let f = state.from ? new Date(state.from + "T00:00:00").getTime() : null;
    let t = state.to ? new Date(state.to + "T00:00:00").getTime() + DAY : null;
    if (f && t && f > t) { const x = f; f = t; t = x; }
    return { since: f, until: t, label: (f ? dkey(f) : "最早") + " ~ " + (t ? dkey(t - DAY) : "现在") };
  }
  const r = rangeOf(state.preset);
  const names = { today: "今天", yesterday: "昨天", week: "本周", month: "本月", all: "全部" };
  return { since: r.since, until: r.until, label: names[state.preset] };
}
function rowsFor(rg) {
  if (!data) return [];
  return data.requests.filter((q) => {
    if (rg.since !== null && q.t < rg.since) return false;
    if (rg.until !== null && q.t >= rg.until) return false;
    return true;
  });
}

// ---------- rendering ----------
function sumTokens(rs) {
  let i = 0; let o = 0; let c = 0;
  rs.forEach((q) => { i += q.i; o += q.o; c += q.c || 0; });
  return { i, o, c };
}
function priceVals(s) {
  const parts = String(s).split("~").map(Number);
  return parts.length > 1 && isFinite(parts[1]) ? [parts[0], parts[1]] : [parts[0] || 0, parts[0] || 0];
}
function fmtMoney(x) {
  if (x >= 10000) return (x / 10000).toFixed(2) + "万";
  if (x >= 100) return x.toFixed(0);
  return x.toFixed(2);
}
function renderCards(rs, rg) {
  const host = $("cards");
  host.innerHTML = "";
  const t = sumTokens(rs);
  const sset = {}; const wsSet = {};
  let costLo = 0; let costHi = 0; let pricedReqs = 0;
  const unpriced = new Set();
  rs.forEach((q) => {
    sset[q.s] = 1; wsSet[data.sessions[q.s].ws] = 1;
    const mdl = data.models[q.m];
    if (mdl.pi === null || mdl.pi === undefined) { unpriced.add(mdl.name); return; }
    const p = data.prices[mdl.pi];
    const a = priceVals(p.inMiss); const b = priceVals(p.out);
    costLo += (q.i * a[0] + q.o * b[0]) / 1e6;
    costHi += (q.i * a[1] + q.o * b[1]) / 1e6;
    pricedReqs += 1;
  });
  let deltaTok = null; let deltaCred = null;
  if (rg.since !== null && rg.until !== null) {
    const len = rg.until - rg.since;
    const pt = sumTokens(rowsFor({ since: rg.since - len, until: rg.since }));
    if (pt.i + pt.o > 0) deltaTok = Math.round(((t.i + t.o) / (pt.i + pt.o) - 1) * 100);
    if (pt.c > 0) deltaCred = Math.round((t.c / pt.c - 1) * 100);
  }
  function add(bar, label, total, meta, delta) {
    const card = el("div", "card");
    card.style.setProperty("--bar", bar);
    const lab = el("div", "label", label);
    if (delta !== null && isFinite(delta)) {
      const d = el("span", "delta " + (delta >= 0 ? "up" : "down"), (delta >= 0 ? "▲ " : "▼ ") + Math.abs(delta) + "%");
      d.title = "与上一周期对比";
      lab.appendChild(d);
    }
    card.appendChild(lab);
    card.appendChild(el("div", "total", total));
    const m = el("div", "meta");
    m.innerHTML = meta;
    card.appendChild(m);
    host.appendChild(card);
  }
  add("var(--accent)", "Token 合计 · " + rg.label, fmt(t.i + t.o),
    "输入 <b>" + fmt(t.i) + "</b> · 输出 <b>" + fmt(t.o) + "</b> · 本地估算", deltaTok);
  add("var(--teal)", "请求数", fmtX(rs.length), "模型调用 · 两代口径可比", null);
  add("var(--accent-2)", "活跃会话", fmtX(Object.keys(sset).length),
    "覆盖 <b>" + Object.keys(wsSet).length + "</b> 个工作区", null);
  add("var(--amber)", "积分 credits", (Math.round(t.c * 100) / 100).toFixed(2), "每轮实扣 · 真实值", deltaCred);
  if (data.prices && data.prices.length) {
    const range = costHi - costLo > 0.005;
    const meta = "挂牌价 · 缓存未命中口径 · " + fmtX(pricedReqs) + " 次请求已计价"
      + (unpriced.size ? " · " + unpriced.size + " 个模型无价未计" : "");
    add("var(--rose)", "参考费用 · " + rg.label, "¥" + fmtMoney(costLo) + (range ? " ~ ¥" + fmtMoney(costHi) : ""),
      meta, null);
    host.lastChild.firstChild.lastChild.title = "按 " + (data.priceFetchedAt || "-") + " 抓取的官方/千问AI平台挂牌价估算；DeepSeek 区间为闲~峰；实际计费含缓存命中会更低";
  }
}

let trendChart = null;
let modelChart = null;
function renderEmpty(id) {
  const c = $(id);
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = cssVar("--muted");
  ctx.font = "13px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("所选范围内暂无数据", c.width / 2, c.height / 2);
}
function renderTrend(rs, rg) {
  let since = rg.since;
  let until = rg.until;
  if ((since === null || until === null) && rs.length) {
    let mn = Infinity;
    let mx = -Infinity;
    rs.forEach((q) => { mn = Math.min(mn, q.t); mx = Math.max(mx, q.t); });
    if (since === null) { const s = new Date(mn); s.setHours(0, 0, 0, 0); since = s.getTime(); }
    if (until === null) { const e = new Date(mx); e.setHours(0, 0, 0, 0); until = e.getTime() + DAY; }
  }
  if (since === null || until === null || !rs.length) {
    $("trendHint").textContent = "（" + rg.label + "）";
    if (trendChart) { trendChart.destroy(); trendChart = null; }
    renderEmpty("trendChart");
    return;
  }
  const labels = [];
  const ins = [];
  const outs = [];
  const byDay = {};
  rs.forEach((q) => { const k = dkey(q.t); const b = byDay[k] || (byDay[k] = [0, 0]); b[0] += q.i; b[1] += q.o; });
  const cur = new Date(since);
  cur.setHours(0, 0, 0, 0);
  while (cur.getTime() < until) {
    const k = dkey(cur.getTime());
    const b = byDay[k] || [0, 0];
    labels.push(k.slice(5));
    ins.push(b[0]);
    outs.push(b[1]);
    cur.setTime(cur.getTime() + DAY);
  }
  $("trendHint").textContent = "（" + rg.label + "）" + labels.length + " 天";
  const muted = cssVar("--muted");
  if (trendChart) trendChart.destroy();
  trendChart = new Chart($("trendChart"), {
    type: "bar",
    data: { labels, datasets: [
      { label: "输入", data: ins, backgroundColor: cssVar("--accent"), borderRadius: 4, maxBarThickness: 26 },
      { label: "输出", data: outs, backgroundColor: cssVar("--amber"), borderRadius: 4, maxBarThickness: 26 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false,
      scales: { x: { stacked: true, grid: { display: false }, ticks: { color: muted, maxTicksLimit: 12, font: { size: 11 } } },
        y: { stacked: true, grid: { color: cssVar("--border") }, ticks: { color: muted, font: { size: 11 }, callback: (v) => fmt(v) } } },
      plugins: { legend: { position: "top", align: "end", labels: { color: muted, usePointStyle: true, pointStyle: "rectRounded", boxWidth: 10 } },
        tooltip: { callbacks: { label: (c) => c.dataset.label + " " + fmtX(c.raw) } } } }
  });
}
function renderModelDonut(rs) {
  const agg = {};
  rs.forEach((q) => { const m = data.models[q.m]; agg[m.name] = (agg[m.name] || 0) + q.i + q.o; });
  const names = Object.keys(agg).sort((a, b) => agg[b] - agg[a]);
  if (!names.length) {
    if (modelChart) { modelChart.destroy(); modelChart = null; }
    renderEmpty("modelChart");
    return;
  }
  const colors = [cssVar("--accent"), cssVar("--amber"), cssVar("--teal"), cssVar("--rose"), cssVar("--accent-2"), "#64748b"];
  if (modelChart) modelChart.destroy();
  modelChart = new Chart($("modelChart"), {
    type: "doughnut",
    data: { labels: names, datasets: [{ data: names.map((n) => agg[n]),
      backgroundColor: names.map((_, i) => colors[i % colors.length]),
      borderColor: cssVar("--card"), borderWidth: 3, hoverOffset: 8 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: "62%", animation: false,
      plugins: { legend: { position: "right", labels: { color: cssVar("--muted"), usePointStyle: true, pointStyle: "circle", boxWidth: 8, font: { size: 11.5 } } },
        tooltip: { callbacks: { label: (c) => {
          const tot = c.dataset.data.reduce((a, b) => a + b, 0);
          return c.label + " " + fmt(c.raw) + "（" + ((c.raw / tot) * 100).toFixed(1) + "%）";
        } } } } }
  });
}
function paintRank(host, list, subKey) {
  const box = $(host);
  box.innerHTML = "";
  if (!list.length) { box.appendChild(el("div", "empty", "所选范围内暂无数据。")); return; }
  const max = Math.max(...list.map((r) => r.v)) || 1;
  list.forEach((r) => {
    const row = el("div", "rank-row");
    const name = el("div", "rank-name");
    const n = el("div", "n", r.n);
    n.title = r.n;
    name.appendChild(n);
    if (r[subKey]) { const p = el("div", "p", r[subKey]); p.title = r[subKey]; name.appendChild(p); }
    const track = el("div", "rank-track");
    const bar = el("div", "rank-bar");
    bar.style.width = Math.max(2, Math.round((r.v / max) * 100)) + "%";
    if (r.color) bar.style.background = r.color;
    track.appendChild(bar);
    const val = el("div", "rank-val");
    val.innerHTML = "<b>" + fmt(r.v) + "</b> · " + fmtX(r.q) + " 次";
    val.title = fmtX(r.v) + " tokens";
    row.appendChild(name); row.appendChild(track); row.appendChild(val);
    box.appendChild(row);
  });
}
function aggBy(rs, keyFn) {
  const map = {};
  rs.forEach((q) => {
    const k = keyFn(q);
    if (!k || !k.n) return;
    const b = map[k.n] || (map[k.n] = { n: k.n, p: k.p, v: 0, q: 0, color: k.color });
    b.v += q.i + q.o;
    b.q += 1;
  });
  return Object.keys(map).map((k) => map[k]).sort((a, b) => b.v - a.v).slice(0, 8);
}
function renderRanks(rs) {
  paintRank("byWorkspace", aggBy(rs, (q) => { const s = data.sessions[q.s]; return { n: s.ws, p: s.dir }; }), "p");
  paintRank("byBranch", aggBy(rs, (q) => { const s = data.sessions[q.s]; return { n: s.branch, p: s.ws, color: "linear-gradient(90deg, var(--teal), var(--accent))" }; }), "p");
  paintRank("byProvider", aggBy(rs, (q) => ({ n: data.models[q.m].provider })), "");
}
function buildDetail(sid, rs) {
  const list = rs.filter((q) => q.s === sid).sort((a, b) => a.t - b.t);
  const t = el("table");
  const head = el("tr");
  [["时间", ""], ["模型", ""], ["供应商", ""], ["输入 Token", "num"], ["输出 Token", "num"], ["积分", "num"], ["上下文占用", "num"], ["结束", ""]].forEach((p) => {
    head.appendChild(el("th", p[1], p[0]));
  });
  const thead = el("thead");
  thead.appendChild(head);
  t.appendChild(thead);
  const tb = el("tbody");
  list.forEach((q) => {
    const m = data.models[q.m];
    const r = el("tr");
    const td = (fn, cls) => { const c = el("td", cls || ""); fn(c); r.appendChild(c); };
    td((c) => { c.textContent = fmtTime(q.t); });
    td((c) => { c.appendChild(el("span", "badge model" + (m.name.indexOf("BYOK") !== -1 || m.name.indexOf("自定义") !== -1 ? " byok" : ""), m.name)); });
    td((c) => { c.textContent = m.provider; });
    td((c) => { c.textContent = fmtX(q.i); }, "num");
    td((c) => { c.textContent = fmtX(q.o); }, "num");
    td((c) => { c.textContent = q.c != null ? q.c.toFixed(2) : "-"; }, "num");
    td((c) => {
      if (q.x != null) {
        c.appendChild(el("span", "", (q.x * 100).toFixed(1) + "%"));
        const tk = el("div", "ctx-track");
        const bar = el("div", "ctx-bar");
        bar.style.width = Math.min(100, Math.max(2, q.x * 100)) + "%";
        tk.appendChild(bar);
        c.appendChild(tk);
      } else c.textContent = "-";
    }, "num ctx-cell");
    td((c) => { c.textContent = q.r || "-"; });
    tb.appendChild(r);
  });
  t.appendChild(tb);
  const sc = el("div", "detail-scroll");
  sc.appendChild(t);
  return sc;
}
const listState = {
  sort: { key: "last", dir: "desc" },
  applied: { ws: "", dir: "", from: null, to: null },
  lastRows: [],
};
const SORTERS = { last: (b) => b.last, i: (b) => b.i, o: (b) => b.o, total: (b) => b.i + b.o, n: (b) => b.n };
function fillDatalist(id, values) {
  const dl = $(id);
  if (!dl) return;
  dl.innerHTML = "";
  values.forEach((v) => { const o = el("option"); o.value = v; dl.appendChild(o); });
}
function applyListFilter() {
  listState.applied.ws = $("fWs").value.trim();
  listState.applied.dir = $("fDir").value.trim();
  listState.applied.from = $("fFrom").value ? new Date($("fFrom").value + "T00:00:00").getTime() : null;
  listState.applied.to = $("fTo").value ? new Date($("fTo").value + "T23:59:59").getTime() : null;
  render();
}
function resetListFilter() {
  $("fWs").value = ""; $("fDir").value = ""; $("fFrom").value = ""; $("fTo").value = "";
  listState.applied = { ws: "", dir: "", from: null, to: null };
  render();
}
function onSortClick(key) {
  if (listState.sort.key === key) listState.sort.dir = listState.sort.dir === "desc" ? "asc" : "desc";
  else listState.sort = { key, dir: "desc" };
  render();
}
function renderSessions(rs) {
  listState.lastRows = rs;
  const byS = {};
  rs.forEach((q) => {
    const b = byS[q.s] || (byS[q.s] = { s: q.s, i: 0, o: 0, n: 0, last: 0, models: {} });
    b.i += q.i; b.o += q.o; b.n += 1; b.last = Math.max(b.last, q.t);
    b.models[data.models[q.m].name] = 1;
  });
  const list = Object.keys(byS).map((k) => byS[k]);
  const wsVals = new Set(); const dirVals = new Set();
  list.forEach((b) => { const s = data.sessions[b.s]; if (s.ws) wsVals.add(s.ws); if (s.dir) dirVals.add(s.dir); });
  fillDatalist("wsList", [...wsVals].sort());
  fillDatalist("dirList", [...dirVals].sort());
  const a = listState.applied;
  const filtered = list.filter((b) => {
    const s = data.sessions[b.s];
    if (a.ws && !String(s.ws || "").toLowerCase().includes(a.ws.toLowerCase())) return false;
    if (a.dir && !String(s.dir || "").toLowerCase().includes(a.dir.toLowerCase())) return false;
    if (a.from !== null && b.last < a.from) return false;
    if (a.to !== null && b.last > a.to) return false;
    return true;
  });
  const get = SORTERS[listState.sort.key] || SORTERS.last;
  const mult = listState.sort.dir === "asc" ? 1 : -1;
  filtered.sort((x, y) => (get(x) - get(y)) * mult);
  const echo = $("fEcho");
  if (echo) echo.textContent = (a.ws || a.dir || a.from || a.to)
    ? `筛选出 ${filtered.length}/${list.length} 个会话` : `共 ${list.length} 个会话`;

  const t = $("sessions");
  t.innerHTML = "";
  const thead = el("thead");
  const htr = el("tr");
  const cols = [["", ""], ["最近活动", "last"], ["工作区", ""], ["目录", ""], ["分支", ""], ["模型", ""],
    ["输入", "i"], ["输出", "o"], ["合计", "total"], ["请求", "n"], ["会话标题", ""]];
  cols.forEach(([lab, key], idx) => {
    const th = el("th", (idx >= 6 && idx <= 9) ? "num" : "", lab);
    if (key) {
      th.classList.add("sortable");
      if (listState.sort.key === key) th.appendChild(el("span", "arr", listState.sort.dir === "desc" ? "▼" : "▲"));
      th.title = "点击排序";
      th.addEventListener("click", () => onSortClick(key));
    }
    htr.appendChild(th);
  });
  thead.appendChild(htr);
  t.appendChild(thead);
  const tbody = el("tbody");
  t.appendChild(tbody);
  if (!filtered.length) {
    const er = el("tr");
    const ec = el("td", "", "所选范围内暂无会话记录。");
    ec.colSpan = 11;
    er.appendChild(ec);
    tbody.appendChild(er);
    return;
  }
  filtered.forEach((b) => {
    const s = data.sessions[b.s];
    const tr = el("tr", "srow");
    const td0 = el("td");
    td0.appendChild(el("span", "expander", "▸"));
    tr.appendChild(td0);
    const cell = (fn, cls) => { const td = el("td", cls || ""); fn(td); tr.appendChild(td); };
    cell((td) => { td.textContent = fmtTime(b.last); });
    cell((td) => { td.appendChild(el("span", "ws-chip", s.ws)); });
    cell((td) => { td.className = "dir"; td.textContent = shortDir(s.dir); td.title = s.dir; });
    cell((td) => { if (s.branch) td.appendChild(el("span", "badge branch", s.branch)); else td.textContent = "-"; });
    cell((td) => {
      Object.keys(b.models).forEach((mn, i) => {
        if (i) td.appendChild(document.createTextNode(" "));
        td.appendChild(el("span", "badge model" + (mn.indexOf("BYOK") !== -1 || mn.indexOf("自定义") !== -1 ? " byok" : ""), mn));
      });
    });
    cell((td) => { td.textContent = fmt(b.i); td.title = fmtX(b.i); }, "num");
    cell((td) => { td.textContent = fmt(b.o); td.title = fmtX(b.o); }, "num");
    cell((td) => { td.innerHTML = "<b>" + fmt(b.i + b.o) + "</b>"; td.title = fmtX(b.i + b.o); }, "num");
    cell((td) => { td.textContent = b.n; }, "num");
    cell((td) => { td.className = "prompt"; td.textContent = s.prompt || "-"; td.title = s.prompt || ""; });
    tbody.appendChild(tr);
    let open = false;
    let drow = null;
    tr.addEventListener("click", () => {
      if (open) { open = false; tr.classList.remove("open"); if (drow) drow.style.display = "none"; return; }
      open = true;
      tr.classList.add("open");
      if (!drow) {
        drow = el("tr", "drow");
        const host = el("td");
        host.colSpan = 11;
        host.appendChild(buildDetail(b.s, rs));
        drow.appendChild(host);
        tr.parentNode.insertBefore(drow, tr.nextSibling);
      }
      drow.style.display = "";
    });
  });
}

function render() {
  if (!data) return;
  const rg = activeRange();
  const rs = rowsFor(rg);
  $("filterEcho").textContent = "筛选：" + rg.label + " · " + rs.length + " 次请求";
  renderCards(rs, rg);
  renderTrend(rs, rg);
  renderModelDonut(rs);
  renderRanks(rs);
  renderSessions(rs);
  size();
}

// ---------- host protocol ----------
function size() {
  if (!closed && context.displayMode === "inline") {
    send({ method: "ui/notifications/size-changed", params: { height: Math.ceil(document.querySelector(".wrap").getBoundingClientRect().height) + 28 } });
  }
}
function hostContext(value) {
  context = { ...context, ...value };
  document.body.dataset.mode = context.displayMode === "inline" ? "inline" : "fullscreen";
  paintTheme();
  size();
}
function renderPrices() {
  const bar = $("priceBar");
  const list = data.prices || [];
  if (!list.length) { bar.style.display = "none"; return; }
  bar.style.display = "";
  bar.innerHTML = "";
  bar.appendChild(el("span", "pb-title", "参考价格 ¥/M tokens"));
  list.forEach((p) => {
    const chip = el("span", "price-chip");
    chip.appendChild(el("b", "", p.name));
    chip.appendChild(el("span", "src", p.source));
    const pv = el("span", "pv");
    pv.innerHTML = "命中 <em>" + p.inCache + "</em> · 输入 <em>" + p.inMiss + "</em> · 输出 <em>" + p.out + "</em>";
    chip.appendChild(pv);
    if (p.note) chip.title = p.note;
    bar.appendChild(chip);
  });
  bar.appendChild(el("span", "pb-meta", "抓取于 " + (data.priceFetchedAt || "-") + " · 区间为峰谷价（高峰=工作日 9-12/14-18 时）· 仅供参考，非账单口径"));
}
function applySnapshot(params) {
  const sc = params && params.structuredContent;
  if (!sc || !sc.payload || !Array.isArray(sc.payload.requests)) throw new Error("数据格式不正确");
  data = sc.payload;
  renderPrices();
  const g = new Date(data.generatedAt);
  $("genAt").textContent = g.getFullYear() + "-" + pad(g.getMonth() + 1) + "-" + pad(g.getDate()) + " " + pad(g.getHours()) + ":" + pad(g.getMinutes());
  if (data.truncated) showToast("数据量较大，面板仅保留最近 <b>" + fmtX(data.requests.length) + "</b> 条请求");
  render();
}
function receive(event) {
  if (event.source !== window.parent || closed) return;
  const message = event.data;
  if (!message || typeof message !== "object") return;
  if (message.jsonrpc !== "2.0") {
    // legacy Qoder-IDE webview shell: host posts {type:"payload", data, refresh}
    if (message.type === "payload" && message.data) {
      try { applySnapshot({ structuredContent: { payload: message.data, refresh: message.refresh } }); report("已连接"); }
      catch (e) { report(e.message, true); }
    }
    return;
  }
  if (!message.method && pending.has(message.id)) {
    const task = pending.get(message.id);
    if (!("error" in message) && !("result" in message)) return;
    pending.delete(message.id);
    clearTimeout(task.timer);
    if (message.error) task.reject(new Error("宿主未完成请求"));
    else task.resolve(message.result);
    return;
  }
  if (message.method === "ui/notifications/tool-result") {
    try { applySnapshot(message.params); report("已连接"); }
    catch (e) { report(e.message, true); }
  } else if (message.method === "ui/notifications/host-context-changed") {
    hostContext(message.params || {});
  } else if (message.id !== undefined) {
    if (message.method === "ping") send({ id: message.id, result: {} });
    else if (message.method === "ui/resource-teardown") { send({ id: message.id, result: {} }); dispose(); }
    else send({ id: message.id, error: { code: -32601, message: "Method not supported" } });
  }
}
function dispose() {
  if (closed) return;
  closed = true;
  for (const task of pending.values()) { clearTimeout(task.timer); task.reject(new Error("页面已关闭")); }
  pending.clear();
  window.removeEventListener("message", receive);
  window.removeEventListener("resize", size);
}
async function refresh() {
  if (busy || closed) return;
  if (!ready) {
    const cmd = window.__QTS_CMD__ || "node core/cli.mjs html --open";
    showToast("浏览器快照无法自刷新。在 Qoder 面板点「刷新数据」，或复制命令重跑：<code>" + cmd.replace(/&/g, "&amp;").replace(/</g, "&lt;") + "</code>");
    try { if (navigator.clipboard) navigator.clipboard.writeText(cmd); } catch {}
    return;
  }
  busy = true;
  $("refreshBtn").classList.add("loading");
  $("refreshLabel").textContent = "刷新中…";
  report("增量刷新中…");
  try {
    const result = await request("tools/call", { name: "refresh_tokens_panel", arguments: {} });
    if (!closed) {
      applySnapshot(result);
      report("已连接");
      const r = result.structuredContent && result.structuredContent.refresh;
      if (r) showToast("✓ 增量刷新：新增 <b>" + fmtX(r.newRequests) + "</b> 条 · 共 <b>" + fmtX(r.totalRequests) + "</b> 条 · 耗时 <b>" + r.durationMs + "</b> ms");
    }
  } catch (e) {
    if (!closed) report(e.message, true);
  } finally {
    busy = false;
    $("refreshBtn").classList.remove("loading");
    $("refreshLabel").textContent = "刷新数据";
  }
}
$("refreshBtn").addEventListener("click", refresh);

// ---------- controls ----------
Array.prototype.forEach.call($("pills").querySelectorAll("button"), (btn) => {
  btn.addEventListener("click", () => {
    state.preset = btn.getAttribute("data-preset");
    state.from = "";
    state.to = "";
    $("dateFrom").value = "";
    $("dateTo").value = "";
    Array.prototype.forEach.call($("pills").querySelectorAll("button"), (b) => b.classList.toggle("active", b === btn));
    render();
  });
});
function onDate() {
  const f = $("dateFrom").value;
  const t = $("dateTo").value;
  if (!f && !t) state.preset = "all";
  else state.preset = "custom";
  state.from = f;
  state.to = t;
  Array.prototype.forEach.call($("pills").querySelectorAll("button"), (b) => b.classList.toggle("active", b.getAttribute("data-preset") === state.preset));
  render();
}
$("dateFrom").addEventListener("change", onDate);
$("dateTo").addEventListener("change", onDate);
$("fApply").addEventListener("click", applyListFilter);
$("fReset").addEventListener("click", resetListFilter);
["fWs", "fDir"].forEach((id) => $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") applyListFilter(); }));

// ---------- boot ----------
const standalone = window.parent === window;
window.addEventListener("message", receive);
window.addEventListener("resize", size);
window.addEventListener("pagehide", dispose);
if (standalone) {
  const inline = window.__QTS_INLINE__;
  if (inline && inline.payload) {
    applySnapshot({ structuredContent: inline });
    report("浏览器快照模式");
  } else {
    report("请在 Qoder 客户端内打开本面板（独立打开无法连接数据服务）", true);
  }
} else {
  request("ui/initialize", {
    protocolVersion: "2026-01-26",
    appInfo: { name: "qoder-tokens-panel", version: "0.3.0" },
    appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
  }).then((result) => {
    if (closed) return;
    if (result && result.protocolVersion === "2026-01-26") {
      ready = Boolean(result.hostCapabilities && result.hostCapabilities.serverTools);
      hostContext((result.hostContext) || {});
      send({ method: "ui/notifications/initialized", params: {} });
      report(ready ? "已连接，等待数据…" : "宿主不支持工具调用，仅可查看");
    } else throw new Error("宿主协议版本不匹配，请更新客户端");
  }).catch((e) => { if (!closed) report(e.message, true); });
}
