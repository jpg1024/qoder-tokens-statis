// Refresh orchestration: incremental transcript parse + app-database merge.
// Everything is read-only against Qoder data; results land in the index cache.

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { projectsDir } from "./config.mjs";
import { newFileState, parseChunk } from "./transcript.mjs";
import { loadIndex, saveIndex, withLock } from "./cache.mjs";
import { loadAppData } from "./appdb.mjs";

async function scanSessionFiles() {
  const out = [];
  let slugs;
  try {
    slugs = await fsp.readdir(projectsDir());
  } catch {
    return out;
  }
  for (const slug of slugs) {
    const dir = path.join(projectsDir(), slug);
    let names;
    try {
      names = await fsp.readdir(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith(".jsonl")) continue;
      const fp = path.join(dir, name);
      let st;
      try {
        st = await fsp.stat(fp);
      } catch {
        continue;
      }
      if (!st.isFile()) continue;
      out.push({
        relPath: `${slug}/${name}`,
        path: fp,
        project: slug,
        sessionId: name.slice(0, -".jsonl".length),
        size: st.size,
        mtimeMs: st.mtimeMs,
      });
    }
  }
  return out;
}

function slugFromCwd(cwd) {
  if (!cwd) return null;
  const s = String(cwd).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || null;
}

// Attach real per-turn credits from the app database. The turn's value goes on
// the newest transcript record of that turn; turns with no transcript chain get
// a lightweight fallback record so request totals stay honest per generation.
function mergeTurnCredits(index, turns) {
  const byTurn = new Map();
  for (const rec of index.requests) {
    if (!rec.turnId) continue;
    const list = byTurn.get(rec.turnId);
    if (list) list.push(rec);
    else byTurn.set(rec.turnId, [rec]);
  }
  const sessionSlug = new Map();
  for (const meta of Object.values(index.files)) {
    if (meta.sessionId) sessionSlug.set(meta.sessionId, meta.slug);
  }

  let updated = 0;
  let added = 0;
  for (const turn of turns) {
    if (!turn.turnId || !Number.isFinite(turn.credits)) continue;
    const list = byTurn.get(turn.turnId);
    if (list && list.length) {
      const mine = list.filter((r) => !r.fallbackTurn && (!turn.sessionId || r.sessionId === turn.sessionId));
      const pool = mine.length ? mine : list.filter((r) => !r.fallbackTurn);
      for (const r of pool) {
        r.credits = null;
        r.billable = false;
      }
      if (pool.length) {
        const target = pool.reduce((a, b) => (String(b.ts) >= String(a.ts) ? b : a));
        target.credits = turn.credits;
        target.billable = true;
        updated += 1;
        continue;
      }
    }
    const sid = turn.sessionId || "db";
    index.requests.push({
      id: `turn:${sid}:${turn.turnId}`,
      file: null,
      sessionId: sid,
      slug: sessionSlug.get(sid) || slugFromCwd(turn.cwd) || "unknown",
      ts: turn.createdAt ? new Date(turn.createdAt).toISOString() : null,
      modelKey: "unknown",
      credits: turn.credits,
      billable: true,
      tokensIn: null,
      tokensOut: null,
      estIn: 0,
      estOut: 0,
      ctxRatio: null,
      stopReason: null,
      turnId: turn.turnId,
      fallbackTurn: true,
    });
    added += 1;
  }
  return { updated, added };
}

export async function refresh({ full = false } = {}) {
  return withLock(async () => {
    const startedAt = Date.now();
    const files = await scanSessionFiles();
    const index = await loadIndex();
    if (full) {
      index.requests = [];
      index.files = {};
    }

    let parsed = 0;
    let newRequests = 0;
    let bytesRead = 0;

    const seen = new Set();
    for (const file of files) {
      seen.add(file.relPath);
      const prev = index.files[file.relPath];
      if (!full && prev && prev.size === file.size && prev.mtimeMs === file.mtimeMs) continue;

      let state = full || !prev ? newFileState() : prev;
      let offset = state.offset || 0;
      if (prev && file.size < offset) {
        state = newFileState();
        offset = 0;
        index.requests = index.requests.filter((r) => r.file !== file.relPath);
      }

      try {
        const handle = await fsp.open(file.path, "r");
        try {
          const length = file.size - offset;
          if (length > 0) {
            const buf = Buffer.alloc(length);
            const { bytesRead: n } = await handle.read(buf, 0, length, offset);
            bytesRead += n;
            const result = parseChunk(buf.subarray(0, n).toString("utf8"), state, file);
            index.requests.push(...result.records);
            newRequests += result.records.length;
            state = result.state;
          }
        } finally {
          await handle.close();
        }
      } catch {
        continue;
      }

      index.files[file.relPath] = { ...state, slug: file.project, sessionId: file.sessionId, size: file.size, mtimeMs: file.mtimeMs };
      parsed += 1;
    }

    for (const relPath of Object.keys(index.files)) {
      if (!seen.has(relPath)) {
        delete index.files[relPath];
        index.requests = index.requests.filter((r) => r.file !== relPath);
      }
    }

    let creditStats = { updated: 0, added: 0 };
    let dbTurns = 0;
    try {
      const app = await loadAppData();
      index.sessions = {};
      for (const [sid, s] of app.sessions) {
        index.sessions[sid] = { title: s.title, cwd: s.cwd, branch: s.gitBranch, model: s.model, workspaceId: s.workspaceId };
      }
      index.workspaces = {};
      for (const [wid, w] of app.workspaces) index.workspaces[wid] = w;
      index.byok = app.byok;
      dbTurns = app.turns.length;
      if (app.turns.length) creditStats = mergeTurnCredits(index, app.turns);
    } catch {
      // database unreadable: transcript-only mode
    }

    recomputeCalibration(index);
    await saveIndex(index);

    return {
      scannedFiles: files.length,
      parsedFiles: parsed,
      skippedFiles: files.length - parsed,
      newRequests,
      totalRequests: index.requests.length,
      dbTurns,
      creditUpdated: creditStats.updated,
      creditFallbackAdded: creditStats.added,
      bytesRead,
      durationMs: Date.now() - startedAt,
      updatedAt: index.updatedAt,
    };
  });
}

// Per-model estimation calibration: where transcripts carry real usage
// numbers, learn a factor so estimated-only models skew closer to truth.
export function recomputeCalibration(index) {
  const sums = new Map();
  for (const rec of index.requests) {
    if (rec.tokensIn === null && rec.tokensOut === null) continue;
    const b = sums.get(rec.modelKey) || { recIn: 0, estIn: 0, recOut: 0, estOut: 0 };
    if (rec.tokensIn !== null && rec.estIn > 0) {
      b.recIn += rec.tokensIn;
      b.estIn += rec.estIn;
    }
    if (rec.tokensOut !== null && rec.estOut > 0) {
      b.recOut += rec.tokensOut;
      b.estOut += rec.estOut;
    }
    sums.set(rec.modelKey, b);
  }
  const calibration = {};
  for (const [model, b] of sums) {
    const fIn = b.estIn >= 2000 && b.recIn > 0 ? b.recIn / b.estIn : null;
    const fOut = b.estOut >= 500 && b.recOut > 0 ? b.recOut / b.estOut : null;
    if (fIn !== null || fOut !== null) calibration[model] = { in: fIn, out: fOut };
  }
  index.calibration = calibration;
  return calibration;
}

export async function loadIndexSafe() {
  return loadIndex();
}
