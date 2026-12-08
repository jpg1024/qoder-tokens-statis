// Assembles the self-contained UI demo: template + mock data + inlined Chart.js.
// Fake timestamps ("@TODAY-09:12", "@T-3-11:05") are resolved relative to now.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

const template = fs.readFileSync(path.join(here, "panel-template.html"), "utf8");
const chart = fs.readFileSync(path.join(root, "vendor", "chart.umd.js"), "utf8");
const mock = JSON.parse(fs.readFileSync(path.join(here, "mock.json"), "utf8"));

function resolveTs(tag) {
  const m = tag.match(/^@(TODAY|T-(\d+))-(\d{2}):(\d{2})$/);
  if (!m) throw new Error(`bad fake timestamp: ${tag}`);
  const days = m[1] === "TODAY" ? 0 : Number(m[2]);
  const d = new Date();
  d.setHours(Number(m[3]), Number(m[4]), 0, 0);
  d.setDate(d.getDate() - days);
  return d.getTime();
}
mock.requests.forEach((r) => { r.t = resolveTs(r.t); });

const payload = JSON.stringify(mock).replace(/</g, "\\u003c");
const html = template
  .replace("__CHART_UMD__", () => chart)
  .replace("__MOCK__", () => payload);

const out = path.join(here, "panel-demo.html");
fs.writeFileSync(out, html, "utf8");
const kb = Math.round(fs.statSync(out).size / 1024);
console.log(`demo written: ${out} (${kb} KB)`);

const external = html.match(/(src|href)\s*=\s*"(?!#)(http|\/\/)[^"]*"/g);
console.log("external refs:", external ? external.join(" ") : "none");

if (process.argv.includes("--open")) {
  const url = `file:///${out.replace(/\\/g, "/")}`;
  const [cmd, args] = process.platform === "win32"
    ? ["cmd", ["/c", "start", "", url]]
    : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
  console.log("opened in browser");
}
