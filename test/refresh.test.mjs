// End-to-end test over a fake Qoder home + fake app database (all synthetic).

import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SESSION = "11111111-2222-3333-4444-555555555555";
const TURN = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const PROFILE = "99998888-7777-6666-5555-444433332222";

function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "qts-test-"));
  const qhome = path.join(home, "qoder-home");
  const projDir = path.join(qhome, "projects", "D--demo-project");
  fs.mkdirSync(projDir, { recursive: true });

  const lines = [
    { type: "workspace-directories", sessionId: SESSION, directories: ["D:\\demo\\project"] },
    { type: "runtime-config", sessionId: SESSION, model: "dfmodel", contextWindow: 100000, timestamp: "2026-12-01T00:00:00.000Z" },
    {
      type: "user", uuid: "u1", timestamp: "2026-12-01T00:00:01.000Z", promptId: "p1", requestSetId: TURN,
      businessModelKey: `byok:${PROFILE}`, message: { role: "user", content: [{ type: "text", text: "demo prompt" }] },
    },
    {
      type: "assistant", uuid: "a1", parentUuid: "u1", timestamp: "2026-12-01T00:00:02.000Z",
      message: { role: "assistant", model: `byok:${PROFILE}`, stop_reason: "end_turn", content: [{ type: "text", text: "demo answer" }] },
    },
  ];
  fs.writeFileSync(path.join(projDir, `${SESSION}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n", "utf8");

  const appDir = path.join(home, "appdata");
  fs.mkdirSync(path.join(appDir, "dynamic-text"), { recursive: true });
  fs.writeFileSync(
    path.join(appDir, "dynamic-text", "qoder.v1.json"),
    JSON.stringify({ data: { zh: { "model.dfmodel.label": "DeepSeek-V4-Flash" } } }),
    "utf8",
  );

  const dbPath = path.join(home, "main.sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    create table chat_session_messages (session_id TEXT, turn_id TEXT, role TEXT, turn_credits REAL, created_at INTEGER);
    create table chat_sessions (session_id TEXT, title TEXT, cwd TEXT, git_branch TEXT, model TEXT, workspace_id TEXT);
    create table workspaces (workspace_id TEXT, name TEXT, root_paths_json TEXT, deleted_at TEXT);
    create table byok_model_capability_metadata (config_id TEXT, model_key TEXT);
    create table byok_model_profiles (profile_id TEXT, provider_display_name TEXT, model_display_name TEXT, model_key TEXT, endpoint_url TEXT);
  `);
  db.prepare("insert into chat_session_messages values (?,?,?,?,?)").run(SESSION, TURN, "assistant", 1.25, Date.parse("2026-12-01T00:00:02.000Z"));
  db.prepare("insert into chat_session_messages values (?,?,?,?,?)").run("other-session", "orphan-turn", "assistant", 0.5, Date.parse("2026-12-01T01:00:00.000Z"));
  db.prepare("insert into chat_sessions values (?,?,?,?,?,?)").run(SESSION, "演示会话标题", "D:\\demo\\project", "main", `byok:${PROFILE}`, "ws-1");
  db.prepare("insert into workspaces values (?,?,?,?)").run("ws-1", "演示工作区", JSON.stringify(["D:\\demo\\project"]), null);
  db.prepare("insert into byok_model_capability_metadata values (?,?)").run(PROFILE, "step-9-preview");
  db.close();

  return { home, qhome, dbPath, catalog: path.join(appDir, "dynamic-text", "qoder.v1.json") };
}

test("refresh merges transcripts, credits, workspaces and models", async () => {
  const env = makeHome();
  process.env.QTS_QODER_HOME = env.qhome;
  process.env.QTS_APP_DB = env.dbPath;
  process.env.QTS_MODEL_CATALOG = env.catalog;

  const { refresh, loadIndexSafe } = await import("../core/refresh.mjs");
  const { buildPanelPayload, projectInfo, groupBy } = await import("../core/report.mjs");

  const stats = await refresh({ full: true });
  assert.equal(stats.scannedFiles, 1);
  assert.equal(stats.totalRequests, 2); // one transcript chain + one orphan fallback turn
  assert.equal(stats.creditUpdated, 1);
  assert.equal(stats.creditFallbackAdded, 1);

  const index = await loadIndexSafe();
  const rec = index.requests.find((r) => r.turnId === TURN && !r.fallbackTurn);
  assert.equal(rec.credits, 1.25);
  assert.equal(rec.billable, true);

  const info = projectInfo(index);
  assert.equal(info["D--demo-project"].name, "演示工作区");
  assert.deepEqual(info["D--demo-project"].roots, ["D:\\demo\\project"]);

  const models = groupBy(index, index.requests, "model");
  const step = models.find((m) => m.name.includes("Step 9 Preview"));
  assert.ok(step, "byok model resolved");
  assert.equal(step.provider, "BYOK · 阶跃星辰");

  const payload = buildPanelPayload(index);
  assert.equal(payload.sessions.length, 2);
  const s = payload.sessions.find((x) => x.id === SESSION);
  assert.equal(s.ws, "演示工作区");
  assert.equal(s.branch, "main");
  assert.equal(s.prompt, "演示会话标题");
  assert.equal(payload.requests.length, 2);
  assert.ok(payload.models.some((m) => m.name === "阶跃星辰 · Step 9 Preview" && m.provider === "BYOK · 阶跃星辰"));

  fs.rmSync(env.home, { recursive: true, force: true });
});

test("panel html renders self-contained output", async () => {
  const { renderPanelHtml } = await import("../core/panel.mjs");
  const payload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    totals: { requests: 1, sessions: 1, models: 1 },
    models: [{ name: "M", provider: "P" }],
    sessions: [{ id: "s", ws: "W", dir: "D:\\x", branch: "main", prompt: "hello" }],
    requests: [{ s: 0, t: Date.now(), i: 10, o: 5, c: null, x: null, m: 0, r: "end_turn" }],
  };
  const html = renderPanelHtml(payload, { mode: "file" });
  assert.ok(html.includes("Qoder Tokens"));
  assert.ok(!/src\s*=\s*"https?:/.test(html), "no external script refs");
  assert.ok(!/href\s*=\s*"https?:/.test(html), "no external link refs");
  assert.ok(html.includes("Chart"), "chart.js inlined");
  assert.ok(html.includes('window.__QTS_INLINE__={"payload":{'), "payload inlined for standalone boot");
  const webviewHtml = renderPanelHtml(payload, { mode: "webview" });
  assert.ok(webviewHtml.includes('window.__QTS_INLINE__={"payload":null};'));
});
