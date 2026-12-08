#!/usr/bin/env node
// Cross-platform installer: copies the extension into the Qoder CN manual
// extensions directory and registers it in extensions.json.
// Usage: node scripts/install.mjs [--ext-dir <dir>]
// Restart Qoder CN after installing.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, "..");

const argv = process.argv.slice(2);
let extDir = path.join(os.homedir(), ".qoder-cn", "extensions");
const di = argv.indexOf("--ext-dir");
if (di !== -1 && argv[di + 1]) extDir = path.resolve(argv[di + 1]);

const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const id = `${pkg.publisher}.${pkg.name}`;
const folder = `${id}-${pkg.version}`;
const dest = path.join(extDir, folder);

if (!fs.existsSync(extDir)) {
  console.error(`extensions dir not found: ${extDir}`);
  process.exit(1);
}

console.log(`installing ${id} v${pkg.version}`);
console.log(`  from ${repoRoot}`);
console.log(`  to   ${dest}`);

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
for (const item of ["package.json", "extension.js", "core", "media", "vendor"]) {
  fs.cpSync(path.join(repoRoot, item), path.join(dest, item), { recursive: true });
}

const regPath = path.join(extDir, "extensions.json");
let list = [];
try {
  list = JSON.parse(fs.readFileSync(regPath, "utf8"));
  if (!Array.isArray(list)) list = [];
} catch {
  list = [];
}

const posixLoc = dest.replace(/\\/g, "/");
const locPath = /^[A-Za-z]:/.test(posixLoc) ? `/${posixLoc[0].toLowerCase()}:${posixLoc.slice(2)}` : posixLoc;
const entry = {
  identifier: { id },
  version: pkg.version,
  location: { $mid: 1, path: locPath, scheme: "file" },
  relativeLocation: folder,
  metadata: {
    isApplicationScoped: false,
    isMachineScoped: true,
    isBuiltin: false,
    installedTimestamp: Date.now(),
    pinned: true,
    source: "resource",
    targetPlatform: [],
    updated: false,
    private: false,
    isPreReleaseVersion: false,
    hasPreReleaseVersion: false,
  },
};
const had = list.some((e) => e?.identifier?.id === id);
list = had
  ? list.map((e) => (e?.identifier?.id === id ? entry : e))
  : [...list, entry];

fs.writeFileSync(regPath, JSON.stringify(list), "utf8");
console.log(`${had ? "updated" : "registered"} entry in ${regPath}`);
console.log("done. 重启 Qoder CN 后生效（活动栏出现「Tokens 统计」图标）。");
