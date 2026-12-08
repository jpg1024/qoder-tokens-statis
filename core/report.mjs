// Aggregation + panel payload built from the index cache.

import { createModelResolver } from "./modelnames.mjs";
import { priceForModel, PRICE_FETCHED_AT } from "./prices.mjs";

const DAY = 86400000;

export function parseRange(range) {
  const now = new Date();
  if (!range || range === "all") return { since: null, until: null, label: "全部" };
  const sod = (off) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + off);
    return d.getTime();
  };
  if (range === "today") return { since: sod(0), until: sod(1), label: "今天" };
  if (range === "yesterday") return { since: sod(-1), until: sod(0), label: "昨天" };
  if (range === "7d") return { since: sod(-6), until: null, label: "近7天" };
  if (range === "30d") return { since: sod(-29), until: null, label: "近30天" };
  return { since: null, until: null, label: "全部" };
}

export function resolverFor(index) {
  return createModelResolver(index.byok || {});
}

function est(index, rec) {
  const cal = index.calibration?.[rec.modelKey];
  const fi = Math.min(cal?.in ?? 1, 10);
  const fo = Math.min(cal?.out ?? 1, 10);
  return {
    i: rec.tokensIn !== null ? rec.tokensIn : Math.round(rec.estIn * fi),
    o: rec.tokensOut !== null ? rec.tokensOut : Math.round(rec.estOut * fo),
  };
}

function normPath(p) {
  return String(p || "").toLowerCase().replace(/[\\/]+/g, "/").replace(/\/+$/, "");
}

// slug -> { name, roots[], branches[] } using workspaces table, session cwds,
// and transcript directories. Names stay complete; nothing is truncated.
export function projectInfo(index) {
  const bySlug = new Map();
  const ensure = (slug) => {
    if (!bySlug.has(slug)) bySlug.set(slug, { slug, name: slug, roots: new Set(), branches: new Set() });
    return bySlug.get(slug);
  };
  for (const meta of Object.values(index.files)) {
    const p = ensure(meta.slug || "unknown");
    for (const d of meta.directories || []) p.roots.add(d);
  }
  // match sessions to slugs via files
  for (const meta of Object.values(index.files)) {
    const s = index.sessions?.[meta.sessionId];
    if (!s) continue;
    const p = ensure(meta.slug || "unknown");
    if (s.cwd) p.roots.add(s.cwd);
    if (s.branch) p.branches.add(s.branch);
  }
  for (const rec of index.requests) {
    if (rec.gitBranch) ensure(rec.slug || "unknown").branches.add(rec.gitBranch);
  }
  const workspaces = Object.values(index.workspaces || {});
  for (const p of bySlug.values()) {
    const roots = [...p.roots];
    for (const w of workspaces) {
      if (w.roots.some((wr) => roots.some((r) => normPath(r) === normPath(wr)))) {
        if (w.name) p.name = w.name;
        for (const wr of w.roots) p.roots.add(wr);
      }
    }
    const named = p.name && p.name !== p.slug;
    if (!named) {
      const first = roots[0];
      if (first) p.name = String(first).split(/[\\/]/).filter(Boolean).pop() || p.slug;
    }
  }
  const out = {};
  for (const [slug, p] of bySlug) {
    out[slug] = { name: p.name, roots: [...p.roots], branches: [...p.branches] };
  }
  return out;
}

export function filterRequests(index, { range = "all", project = null } = {}) {
  const rg = typeof range === "object" ? range : parseRange(range);
  return index.requests.filter((rec) => {
    if (project && rec.slug !== project) return false;
    if (!rec.ts) return rg.since === null;
    const t = new Date(rec.ts).getTime();
    if (rg.since !== null && t < rg.since) return false;
    if (rg.until !== null && t >= rg.until) return false;
    return true;
  });
}

export function totals(index, records) {
  const out = { requests: 0, billedRequests: 0, credits: 0, tokensIn: 0, tokensOut: 0, sessions: new Set(), projects: new Set(), lastTs: null };
  for (const rec of records) {
    out.requests += 1;
    if (rec.credits !== null && rec.credits !== undefined) {
      out.billedRequests += 1;
      out.credits += rec.credits;
    }
    const { i, o } = est(index, rec);
    out.tokensIn += i;
    out.tokensOut += o;
    out.sessions.add(rec.sessionId);
    out.projects.add(rec.slug);
    if (rec.ts && (!out.lastTs || rec.ts > out.lastTs)) out.lastTs = rec.ts;
  }
  out.sessions = out.sessions.size;
  out.projects = out.projects.size;
  return out;
}

export function groupBy(index, records, key) {
  const resolve = resolverFor(index);
  const info = key === "project" ? projectInfo(index) : null;
  const buckets = new Map();
  for (const rec of records) {
    let k;
    if (key === "model") {
      const m = resolve(rec.modelKey);
      k = `${m.name}\u0000${m.provider}`;
    } else if (key === "branch") {
      k = rec.gitBranch || index.sessions?.[rec.sessionId]?.branch || "(无分支)";
    } else {
      k = rec.slug || "unknown";
    }
    const b = buckets.get(k) || { key: k, credits: 0, requests: 0, sessions: new Set(), tokens: 0 };
    b.credits += rec.credits ?? 0;
    b.requests += 1;
    const e = est(index, rec);
    b.tokens += e.i + e.o;
    b.sessions.add(rec.sessionId);
    buckets.set(k, b);
  }
  const out = [...buckets.values()].map((b) => {
    const row = { ...b, sessions: b.sessions.size };
    if (key === "model") {
      const [name, provider] = b.key.split("\u0000");
      row.name = name;
      row.provider = provider;
    } else if (key === "project") {
      const p = info[b.key] || { name: b.key, roots: [] };
      row.name = p.name;
      row.slug = b.key;
      row.roots = p.roots;
    } else {
      row.name = b.key;
    }
    return row;
  });
  out.sort((a, b) => b.tokens - a.tokens);
  return out;
}

export function groupByDay(index, records) {
  const days = new Map();
  for (const rec of records) {
    if (!rec.ts) continue;
    const d = new Date(rec.ts);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const b = days.get(k) || { date: k, tokens: 0, requests: 0, credits: 0, sessions: new Set() };
    const e = est(index, rec);
    b.tokens += e.i + e.o;
    b.requests += 1;
    b.credits += rec.credits ?? 0;
    b.sessions.add(rec.sessionId);
    days.set(k, b);
  }
  return [...days.values()].map((b) => ({ ...b, sessions: b.sessions.size })).sort((a, b) => a.date.localeCompare(b.date));
}

export function listSessions(index, records, { sort = "tokens", limit = 50 } = {}) {
  const resolve = resolverFor(index);
  const info = projectInfo(index);
  const buckets = new Map();
  for (const rec of records) {
    const b = buckets.get(rec.sessionId) || { sessionId: rec.sessionId, slug: rec.slug, i: 0, o: 0, n: 0, credits: 0, lastTs: null, models: new Set(), branch: rec.gitBranch || null };
    const e = est(index, rec);
    b.i += e.i;
    b.o += e.o;
    b.n += 1;
    b.credits += rec.credits ?? 0;
    if (rec.ts && (!b.lastTs || rec.ts > b.lastTs)) b.lastTs = rec.ts;
    b.models.add(resolve(rec.modelKey).name);
    buckets.set(rec.sessionId, b);
  }
  const out = [...buckets.values()].map((b) => {
    const s = index.sessions?.[b.sessionId] || {};
    const p = info[b.slug] || { name: b.slug, roots: [] };
    return {
      sessionId: b.sessionId,
      workspace: p.name,
      dir: s.cwd || p.roots[0] || b.slug,
      branch: s.branch || b.branch || null,
      title: s.title || null,
      prompt: s.title || null,
      models: [...b.models],
      tokensIn: b.i,
      tokensOut: b.o,
      requests: b.n,
      credits: b.credits,
      lastTs: b.lastTs,
    };
  });
  const cmp = {
    tokens: (a, b) => b.tokensIn + b.tokensOut - (a.tokensIn + a.tokensOut),
    recent: (a, b) => String(b.lastTs).localeCompare(String(a.lastTs)),
    credits: (a, b) => b.credits - a.credits,
    requests: (a, b) => b.requests - a.requests,
  };
  out.sort(cmp[sort] || cmp.tokens);
  return out.slice(0, limit);
}

export function sessionDetail(index, sessionId) {
  const resolve = resolverFor(index);
  const records = index.requests.filter((r) => r.sessionId === sessionId).sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  if (!records.length) return null;
  return records.map((rec) => {
    const m = resolve(rec.modelKey);
    const e = est(index, rec);
    return {
      ts: rec.ts,
      model: m.name,
      provider: m.provider,
      tokensIn: e.i,
      tokensOut: e.o,
      credits: rec.credits,
      ctxRatio: rec.ctxRatio,
      stopReason: rec.stopReason,
      branch: rec.gitBranch,
    };
  });
}

// Compact payload for the panel. Interned session/model indexes keep it small.
export function buildPanelPayload(index) {
  const resolve = resolverFor(index);
  const info = projectInfo(index);
  const models = [];
  const modelIdx = new Map();
  const sessions = [];
  const sessionIdx = new Map();
  const requests = [];
  const priceSeen = new Map();
  const prices = [];

  const sorted = [...index.requests].sort((a, b) => String(a.ts ?? "").localeCompare(String(b.ts ?? "")));
  for (const rec of sorted) {
    if (!rec.ts) continue;
    const t = new Date(rec.ts).getTime();
    if (Number.isNaN(t)) continue;

    let si = sessionIdx.get(rec.sessionId);
    if (si === undefined) {
      si = sessions.length;
      sessionIdx.set(rec.sessionId, si);
      const s = index.sessions?.[rec.sessionId] || {};
      const p = info[rec.slug] || { name: rec.slug || "unknown", roots: [] };
      const fileMeta = rec.file ? index.files[rec.file] : null;
      sessions.push({
        id: rec.sessionId,
        ws: p.name,
        dir: s.cwd || p.roots[0] || rec.slug || "",
        branch: s.branch || rec.gitBranch || null,
        prompt: s.title || fileMeta?.firstPromptPreview || null,
      });
    }

    const m = resolve(rec.modelKey);
    let mi = modelIdx.get(m.name);
    if (mi === undefined) {
      mi = models.length;
      modelIdx.set(m.name, mi);
      const pr = priceForModel(m.name, rec.modelKey);
      let pi = null;
      if (pr) {
        if (!priceSeen.has(pr.name)) {
          priceSeen.set(pr.name, prices.length);
          prices.push({ name: pr.name, source: pr.source, inCache: pr.inCache, inMiss: pr.inMiss, out: pr.out, note: pr.note || null });
        }
        pi = priceSeen.get(pr.name);
      }
      models.push({ name: m.name, provider: m.provider, pi });
    }

    const e = est(index, rec);
    requests.push({
      s: si,
      t,
      i: e.i,
      o: e.o,
      c: rec.credits == null ? null : Math.round(rec.credits * 10000) / 10000,
      x: rec.ctxRatio == null ? null : Math.round(rec.ctxRatio * 100000) / 100000,
      m: mi,
      r: rec.stopReason ?? null,
    });
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    totals: { requests: requests.length, sessions: sessions.length, models: models.length },
    prices,
    priceFetchedAt: PRICE_FETCHED_AT,
    models,
    sessions,
    requests,
  };
}

export { est as calibratedEstimate, DAY };
