// Qoder Tokens 统计 extension host.
// All heavy lifting happens in the bundled zero-dependency Node CLI
// (core/cli.mjs) executed with the system Node (>= 22.5 for node:sqlite):
//   - `payload --json`  : incremental refresh + compact panel payload
//   - `html --mode webview --out <tmp>` : sidebar shell without payload
//   - `html --open`     : standalone browser snapshot export
// The webview keeps filter/theme state; refresh only swaps the payload.

const vscode = require("vscode");
const cp = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const CLI = path.join(__dirname, "core", "cli.mjs");
const RUN_TIMEOUT_MS = 120000;

function nodePath() {
  const configured = vscode.workspace.getConfiguration("qoderTokens").get("nodePath");
  return configured && configured.trim() ? configured.trim() : "node";
}

function runCli(args) {
  return new Promise((resolve, reject) => {
    const bin = nodePath();
    const child = cp.spawn(bin, [CLI, ...args], { windowsHide: true, env: process.env });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`node cli ${args[0]} 超时`));
    }, RUN_TIMEOUT_MS);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`无法启动 Node（${bin}）。请安装 Node.js 22.5+ 或在设置 qoderTokens.nodePath 中指定路径。${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(err || `cli 退出码 ${code}`));
    });
  });
}

let panelProvider = null;

class TokensViewProvider {
  constructor(context) {
    this.shellPath = path.join(os.tmpdir(), `qoder-tokens-shell-${context.extension?.packageJSON?.version ?? "dev"}.html`);
    this.shellHtml = null;
    this.busy = false;
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    view.webview.html = this.loadingHtml();
    view.onDidDispose(() => { this.view = null; });
    view.webview.onDidReceiveMessage(async (msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "ready" || msg.type === "refresh") {
        await this.sendPayload(msg.type === "refresh");
      }
    });
  }

  loadingHtml() {
    return `<!DOCTYPE html><html><body style="display:grid;place-items:center;height:90vh;font:14px 'Segoe UI',sans-serif;color:#8a90a0">正在准备面板…</body></html>`;
  }

  async ensureShell() {
    if (this.shellHtml) return this.shellHtml;
    await runCli(["html", "--mode", "webview", "--out", this.shellPath]);
    this.shellHtml = fs.readFileSync(this.shellPath, "utf8");
    return this.shellHtml;
  }

  async sendPayload(announce) {
    if (this.busy || !this.view) return;
    this.busy = true;
    try {
      const shell = await this.ensureShell();
      if (this.view.webview.html !== shell) this.view.webview.html = shell;
      const out = await runCli(["payload", "--json"]);
      const parsed = JSON.parse(out);
      this.view.webview.postMessage({ type: "payload", data: parsed.payload, refresh: parsed.refresh });
      if (announce) this.view.webview.postMessage({ type: "toast" });
      updateStatus(parsed.payload, parsed.refresh);
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      vscode.window.showErrorMessage(`Qoder Tokens：${msg}`);
      if (this.view) {
        this.view.webview.postMessage({ type: "payload-error", message: msg });
      }
    } finally {
      this.busy = false;
    }
  }

  refresh() {
    return this.sendPayload(true);
  }
}

let statusItem = null;

function fmt(n) {
  n = Math.round(Number(n) || 0);
  if (n >= 1e8) return (n / 1e8).toFixed(2) + "亿";
  if (n >= 1e4) return (n / 1e4 >= 100 ? (n / 1e4).toFixed(0) : (n / 1e4).toFixed(1)) + "万";
  return String(n);
}

function updateStatus(payload) {
  if (!statusItem) return;
  try {
    const day = 86400000;
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let tokens = 0;
    for (const r of payload.requests) {
      if (r.t >= start) tokens += r.i + r.o;
    }
    statusItem.text = `$(pulse) 今日 ≈${fmt(tokens)} tokens`;
    statusItem.tooltip = `Qoder Tokens 统计 · 共 ${payload.totals.requests} 次请求 · 点击刷新`;
  } catch {
    // keep last value
  }
}

function activate(context) {
  panelProvider = new TokensViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider("qoderTokens.panel", panelProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );

  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusItem.command = "qoderTokens.refresh";
  statusItem.text = "$(pulse) Tokens 统计";
  statusItem.tooltip = "Qoder Tokens 统计 · 点击刷新";
  statusItem.show();
  context.subscriptions.push(statusItem);

  context.subscriptions.push(
    vscode.commands.registerCommand("qoderTokens.refresh", async () => {
      await panelProvider.refresh();
      vscode.window.setStatusBarMessage("Qoder Tokens：刷新完成", 3000);
    }),
    vscode.commands.registerCommand("qoderTokens.exportHtml", async () => {
      try {
        const out = await runCli(["html", "--open", "--json"]);
        const info = JSON.parse(out);
        vscode.window.showInformationMessage(`面板已导出：${info.out}（${info.sizeKb} KB），已在浏览器打开。`);
      } catch (e) {
        vscode.window.showErrorMessage(`导出失败：${e.message}`);
      }
    }),
    vscode.commands.registerCommand("qoderTokens.summary", async () => {
      try {
        const out = await runCli(["summary", "--range", "today", "--json"]);
        const t = JSON.parse(out);
        vscode.window.showInformationMessage(
          `今日：≈${fmt(t.tokensIn + t.tokensOut)} tokens（估算）· ${t.requests} 次请求 · 积分 ${Number(t.credits).toFixed(2)}`,
          "查看面板",
        ).then((pick) => {
          if (pick === "查看面板") vscode.commands.executeCommand("qoderTokens.panel.focus");
        });
      } catch (e) {
        vscode.window.showErrorMessage(`统计失败：${e.message}`);
      }
    }),
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
