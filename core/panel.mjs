// Single-file HTML panel generator for the browser export.
// The UI lives in exactly one place — app/app.html + app/app.js (the MCP App
// page). Here we inline Chart.js, the page script, and the payload snapshot so
// the exported file opens offline with zero external resources.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, "..", "app");

function chartJs() {
  return fs.readFileSync(path.join(HERE, "..", "vendor", "chart.umd.js"), "utf8");
}

export function renderPanelHtml(payload, { mode = "file", commandHint = "" } = {}) {
  const base = fs.readFileSync(path.join(APP, "app.html"), "utf8");
  const appJs = fs.readFileSync(path.join(APP, "app.js"), "utf8").replaceAll("</script", "<\\/script");
  const embedded = mode === "webview" ? "null" : JSON.stringify(payload).replace(/</g, "\\u003c");
  const cmd = commandHint || "node core/cli.mjs html --open";
  const bootstrap = `window.__QTS_INLINE__={"payload":${embedded}};window.__QTS_CMD__=${JSON.stringify(cmd)};\n`;
  return base
    .replace("/* CHART */", () => chartJs())
    .replace("/* APP_SCRIPT */", () => bootstrap + appJs);
}
