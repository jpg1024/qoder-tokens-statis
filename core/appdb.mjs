// Read-only access to the Qoder app database (%APPDATA%\...\main.sqlite).
// Provides what transcripts cannot: real per-turn credits (0.5.12+), session
// titles and workspace paths, and the BYOK profile-id -> model key mapping.
// The app can be running while we read; SQLite WAL allows concurrent readers.

import fs from "node:fs";
import { appDbPath } from "./config.mjs";

export async function loadAppData() {
  const empty = { turns: [], sessions: new Map(), byok: {} };
  let DatabaseSync;
  let dbPath;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
    dbPath = appDbPath();
    if (!fs.existsSync(dbPath)) return empty;
  } catch {
    return empty; // Node without node:sqlite: transcripts-only mode
  }

  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, open: true });
  } catch {
    return empty;
  }

  const result = { turns: [], sessions: new Map(), workspaces: new Map(), byok: {} };
  try {
    const rows = db
      .prepare(
        "select m.session_id, m.turn_id, m.turn_credits, m.created_at, s.cwd from chat_session_messages m " +
          "left join chat_sessions s on s.session_id = m.session_id " +
          "where m.role = 'assistant' and m.turn_credits is not null and m.turn_id is not null",
      )
      .all();
    for (const r of rows) {
      if (!Number.isFinite(r.turn_credits)) continue;
      result.turns.push({
        sessionId: String(r.session_id),
        turnId: String(r.turn_id),
        credits: r.turn_credits,
        createdAt: Number(r.created_at) || null,
        cwd: typeof r.cwd === "string" ? r.cwd : null,
      });
    }
  } catch {
    // table missing on older builds: credits unavailable, estimates still work
  }

  try {
    const rows = db
      .prepare("select session_id, title, cwd, git_branch, model, workspace_id from chat_sessions where session_id is not null")
      .all();
    for (const r of rows) {
      result.sessions.set(String(r.session_id), {
        title: typeof r.title === "string" ? r.title.trim() : null,
        cwd: typeof r.cwd === "string" ? r.cwd : null,
        gitBranch: typeof r.git_branch === "string" && r.git_branch ? r.git_branch : null,
        model: typeof r.model === "string" ? r.model : null,
        workspaceId: typeof r.workspace_id === "string" && r.workspace_id ? r.workspace_id : null,
      });
      // "byok:qoder-custom-<id>/<modelKey>" carries the model key inline even
      // after the profile row itself is gone; index it for name resolution.
      const m = typeof r.model === "string" && r.model.match(/^byok:[^/]*\/(.+)$/);
      if (m && m[1]) {
        const key = m[1];
        const id = String(r.model).slice(5, String(r.model).lastIndexOf("/"));
        if (!result.byok[id]) result.byok[id] = { key, provider: null, display: null };
        if (!result.byok["name:" + key.toLowerCase()]) result.byok["name:" + key.toLowerCase()] = { key, provider: null, display: null };
      }
    }
  } catch {
    // ignore
  }

  try {
    const rows = db.prepare("select workspace_id, name, root_paths_json from workspaces where deleted_at is null").all();
    for (const r of rows) {
      let roots = [];
      try {
        roots = JSON.parse(r.root_paths_json || "[]");
      } catch {
        roots = [];
      }
      result.workspaces.set(String(r.workspace_id), {
        name: typeof r.name === "string" ? r.name.trim() : null,
        roots: Array.isArray(roots) ? roots.filter((x) => typeof x === "string") : [],
      });
    }
  } catch {
    // ignore
  }

  try {
    const rows = db.prepare("select config_id, model_key from byok_model_capability_metadata").all();
    for (const r of rows) {
      if (r.config_id && r.model_key) result.byok[String(r.config_id)] = { key: String(r.model_key), provider: null };
    }
  } catch {
    // ignore
  }

  try {
    const rows = db
      .prepare("select profile_id, provider_display_name, model_display_name, model_key, endpoint_url from byok_model_profiles")
      .all();
    for (const r of rows) {
      if (!r.profile_id) continue;
      const id = String(r.profile_id);
      const prev = result.byok[id] || {};
      result.byok[id] = {
        key: prev.key || (r.model_key ? String(r.model_key) : r.model_display_name ? String(r.model_display_name) : null),
        provider: r.provider_display_name ? String(r.provider_display_name) : prev.provider || null,
        display: r.model_display_name ? String(r.model_display_name) : null,
        endpoint: r.endpoint_url ? String(r.endpoint_url) : prev.endpoint || null,
      };
    }
  } catch {
    // ignore
  }

  try {
    db.close();
  } catch {
    // ignore
  }
  return result;
}
