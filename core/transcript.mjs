// Incremental transcript parser.
//
// Session JSONL files (~/.qoder-cn/projects/<slug>/<sessionId>.jsonl) are
// append-only. We keep a byte offset per file and re-enter with the previous
// state, so repeated refreshes only parse newly appended lines.
//
// Request model: one model request == one assistant fragment chain (thinking /
// text / tool_use blocks of the same response, linked through parentUuid).
// The chain is flushed into a single request record when a new chain starts, a
// new user prompt arrives, or the response carries stop_reason. Since Qoder
// 0.5.12 transcripts no longer contain message.usage, token counts are local
// estimates: input = context accumulated before the chain, output = the chain
// body. Older transcripts that still carry usage are recorded with the real
// numbers.

import { estimateTokens, contentToText } from "./estimate.mjs";

export function newFileState() {
  return {
    offset: 0,
    ctxTokens: 0,
    model: null,
    contextWindow: null,
    directories: null,
    cwd: null,
    gitBranch: null,
    firstPromptPreview: null,
    firstTs: null,
    lastTs: null,
    requestCount: 0,
    lastAssistantUuid: null,
    lastPromptId: null,
    openTurnId: null,
    openTurnModel: null,
    chain: null,
  };
}

function toIsoTs(value) {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function isToolResult(entry) {
  return Boolean(entry.toolUseResult || entry.sourceToolAssistantUUID);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function flushChain(state, fileMeta, records) {
  const chain = state.chain;
  state.chain = null;
  if (!chain || chain.outTokens <= 0 || !chain.ts) return;
  records.push({
    id: `req:${fileMeta.sessionId}:${chain.ts}`,
    file: fileMeta.relPath,
    sessionId: fileMeta.sessionId,
    slug: fileMeta.project,
    ts: chain.ts,
    modelKey: chain.modelKey || state.model || "unknown",
    credits: chain.pendingCredits ?? null,
    billable: chain.billable || chain.pendingCredits != null,
    tokensIn: chain.usageIn ?? null,
    tokensOut: chain.usageOut ?? null,
    estIn: chain.inputSnapshot,
    estOut: chain.outTokens,
    ctxRatio: chain.ctxRatio ?? null,
    stopReason: chain.stopReason ?? null,
    turnId: chain.turnId ?? null,
    gitBranch: chain.gitBranch || state.gitBranch || null,
    cwd: chain.cwd || state.cwd || null,
  });
  state.requestCount += 1;
}

function startChain(state, entry, message) {
  state.chain = {
    inputSnapshot: state.ctxTokens,
    outTokens: 0,
    ts: null,
    gitBranch: typeof entry.gitBranch === "string" ? entry.gitBranch : null,
    cwd: typeof entry.cwd === "string" ? entry.cwd : null,
    modelKey:
      state.openTurnModel ||
      (typeof message.model === "string" && message.model && message.model !== "auto" ? message.model : state.model),
    turnId: state.openTurnId,
    stopReason: null,
    usageIn: null,
    usageOut: null,
    ctxRatio: null,
    billable: false,
  };
  if (entry && message?.usage) applyUsage(state.chain, message.usage, entry);
}

function applyUsage(chain, usage, entry) {
  const tin = num(usage.input_tokens);
  const tout = num(usage.output_tokens);
  if (tin !== null || tout !== null) {
    chain.usageIn = tin;
    chain.usageOut = tout;
    chain.billable = usage.billable !== false;
  }
  if (Number.isFinite(usage.context_usage_ratio)) chain.ctxRatio = usage.context_usage_ratio;
  if (Number.isFinite(usage.credits)) chain.pendingCredits = usage.credits;
}

export function parseChunk(chunkText, prevState, fileMeta) {
  const state = { ...newFileState(), ...prevState, chain: prevState?.chain ?? null };
  const records = [];

  let consumed = 0;
  let cursor = 0;
  while (cursor < chunkText.length) {
    const nl = chunkText.indexOf("\n", cursor);
    if (nl === -1) break; // trailing partial line: leave offset untouched
    const raw = chunkText.slice(cursor, nl);
    cursor = nl + 1;
    consumed = cursor;
    if (!raw.trim()) continue;

    let entry;
    try {
      entry = JSON.parse(raw);
    } catch {
      continue;
    }

    const ts = toIsoTs(entry.timestamp);
    if (ts) {
      if (!state.firstTs) state.firstTs = ts;
      state.lastTs = ts;
    }

    if (entry.type === "workspace-directories") {
      if (Array.isArray(entry.directories) && entry.directories.length) {
        state.directories = [...new Set(entry.directories)];
      }
      continue;
    }

    if (entry.type === "runtime-config") {
      if (typeof entry.model === "string" && entry.model && entry.model !== "auto") state.model = entry.model;
      if (Number.isFinite(entry.contextWindow)) state.contextWindow = entry.contextWindow;
      continue;
    }

    if (entry.type !== "user" && entry.type !== "assistant") continue;
    const message = entry.message;
    if (!message || typeof message !== "object") continue;

    const text = contentToText(message.content);
    const tokens = estimateTokens(text);

    if (entry.type === "user") {
      if (typeof entry.gitBranch === "string" && entry.gitBranch) state.gitBranch = entry.gitBranch;
      if (typeof entry.cwd === "string" && entry.cwd) state.cwd = entry.cwd;
      const promptId = typeof entry.promptId === "string" && entry.promptId ? entry.promptId : null;
      if (promptId && !isToolResult(entry)) {
        state.lastPromptId = promptId;
        if (!state.firstPromptPreview && text.trim()) {
          state.firstPromptPreview = text.replace(/\s+/g, " ").trim().slice(0, 160);
        }
        const turnId = typeof entry.requestSetId === "string" && entry.requestSetId ? entry.requestSetId : null;
        if (turnId && state.openTurnId !== turnId) {
          state.openTurnId = turnId;
          state.openTurnModel =
            (typeof entry.businessModelKey === "string" && entry.businessModelKey) || state.model || null;
        }
        flushChain(state, fileMeta, records);
      }
      state.ctxTokens += tokens;
      state.lastAssistantUuid = entry.uuid ?? null;
      continue;
    }

    // assistant fragment
    const continuesChain = state.chain && entry.parentUuid && entry.parentUuid === state.lastAssistantUuid;
    if (!continuesChain) {
      flushChain(state, fileMeta, records);
      startChain(state, entry, message);
    }
    const c = state.chain;
    c.outTokens += tokens;
    state.ctxTokens += tokens;
    c.ts = ts || c.ts;
    if (typeof message.model === "string" && message.model && message.model !== "auto") c.modelKey = message.model;
    if (typeof message.stop_reason === "string" && message.stop_reason) c.stopReason = message.stop_reason;
    if (message.usage) applyUsage(c, message.usage, entry);
    state.lastAssistantUuid = entry.uuid ?? null;

    // A completed response closes the chain immediately.
    if (c.stopReason || message.usage) flushChain(state, fileMeta, records);
  }

  state.offset = (prevState?.offset ?? 0) + consumed;
  return { state, records };
}
