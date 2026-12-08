// Index cache: persisted incremental parse results under the cache directory.
// Atomic write + best-effort single-writer lock.

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { cacheDir, indexPath, lockPath } from "./config.mjs";

export const INDEX_VERSION = 1;
const LOCK_STALE_MS = 20000;
const LOCK_WAIT_MS = 100;
const LOCK_TIMEOUT_MS = 8000;

export function emptyIndex() {
  return {
    version: INDEX_VERSION,
    updatedAt: null,
    files: {},
    requests: [],
    sessions: {},
    projects: {},
  };
}

export async function loadIndex() {
  try {
    const raw = await fsp.readFile(indexPath(), "utf8");
    const idx = JSON.parse(raw);
    if (!idx || idx.version !== INDEX_VERSION) return emptyIndex();
    for (const key of ["files", "sessions", "projects"]) {
      if (!idx[key] || typeof idx[key] !== "object") idx[key] = {};
    }
    if (!Array.isArray(idx.requests)) idx.requests = [];
    return idx;
  } catch {
    return emptyIndex();
  }
}

export async function saveIndex(index) {
  index.updatedAt = new Date().toISOString();
  await fsp.mkdir(cacheDir(), { recursive: true });
  const tmp = path.join(cacheDir(), `index.json.${process.pid}.tmp`);
  await fsp.writeFile(tmp, JSON.stringify(index), "utf8");
  await fsp.rename(tmp, indexPath());
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function withLock(fn) {
  await fsp.mkdir(cacheDir(), { recursive: true });
  const started = Date.now();
  let handle = null;
  while (!handle) {
    try {
      handle = await fsp.open(lockPath(), "wx");
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
      try {
        const st = await fsp.stat(lockPath());
        if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
          await fsp.rm(lockPath(), { force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > LOCK_TIMEOUT_MS) throw new Error("refresh lock timeout");
      await sleep(LOCK_WAIT_MS);
    }
  }
  try {
    return await fn();
  } finally {
    await handle.close().catch(() => {});
    await fsp.rm(lockPath(), { force: true }).catch(() => {});
  }
}
