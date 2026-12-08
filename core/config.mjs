import os from "node:os";
import path from "node:path";

const APP_ID = "com.qodercn.app.stable";

// The Qoder app itself may export QODER_HOME (pointing at ~/.qoder), so this
// tool must NOT honor it; Qoder CN data lives in ~/.qoder-cn. Use QTS_QODER_HOME
// only for tests or deliberate overrides.
export function qoderHome() {
  return process.env.QTS_QODER_HOME || path.join(os.homedir(), ".qoder-cn");
}

export function projectsDir() {
  return path.join(qoderHome(), "projects");
}

export function cacheDir() {
  return path.join(qoderHome(), "qoder_x_tokens_statis");
}

export function indexPath() {
  return path.join(cacheDir(), "index.json");
}

export function lockPath() {
  return path.join(cacheDir(), ".refresh.lock");
}

export function panelPath() {
  return path.join(cacheDir(), "qoder-tokens-panel.html");
}

export function appDataDir() {
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), APP_ID);
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", APP_ID);
  }
  return path.join(os.homedir(), ".config", APP_ID);
}

export function appDbPath() {
  if (process.env.QTS_APP_DB) return process.env.QTS_APP_DB;
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), APP_ID, "main.sqlite");
  }
  return path.join(appDataDir(), "main.sqlite");
}

export function modelCatalogPath() {
  if (process.env.QTS_MODEL_CATALOG) return process.env.QTS_MODEL_CATALOG;
  return path.join(appDataDir(), "dynamic-text", "qoder.v1.json");
}
