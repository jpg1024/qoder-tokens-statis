// Unit tests for the transcript parser (fake data only).

import test from "node:test";
import assert from "node:assert";
import { newFileState, parseChunk } from "../core/transcript.mjs";

const SESSION = "11111111-2222-3333-4444-555555555555";
const TURN = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

function line(obj) {
  return JSON.stringify(obj);
}

function fixture() {
  const u1Uuid = "u1";
  return [
    line({ type: "workspace-directories", sessionId: SESSION, directories: ["D:\\demo\\project"] }),
    line({ type: "runtime-config", sessionId: SESSION, model: "dfmodel", contextWindow: 200000, timestamp: "2026-12-01T00:00:00.000Z" }),
    line({
      type: "user", uuid: u1Uuid, sessionId: SESSION, timestamp: "2026-12-01T00:00:01.000Z",
      promptId: "p1", requestSetId: TURN, businessModelKey: "dfmodel", gitBranch: "main", cwd: "D:\\demo\\project",
      message: { role: "user", content: [{ type: "text", text: "hello world, tell me about tokens" }] },
    }),
    line({
      type: "assistant", uuid: "a1", parentUuid: u1Uuid, sessionId: SESSION, timestamp: "2026-12-01T00:00:02.000Z",
      gitBranch: "main", message: { role: "assistant", model: "dfmodel", content: [{ type: "thinking", thinking: "hmm thinking hard about this" }] },
    }),
    line({
      type: "assistant", uuid: "a2", parentUuid: "a1", sessionId: SESSION, timestamp: "2026-12-01T00:00:03.000Z",
      gitBranch: "main", message: { role: "assistant", model: "dfmodel", stop_reason: "end_turn", content: [{ type: "text", text: "the answer is forty-two tokens" }] },
    }),
    // tool result user line must not open a new prompt/turn
    line({
      type: "user", uuid: "u2", parentUuid: "a2", sessionId: SESSION, timestamp: "2026-12-01T00:00:04.000Z",
      toolUseResult: { content: "ok" }, sourceToolAssistantUUID: "a2",
      message: { role: "user", content: [{ type: "text", text: "tool output here" }] },
    }),
    // second turn
    line({
      type: "user", uuid: "u3", sessionId: SESSION, timestamp: "2026-12-01T00:00:05.000Z",
      promptId: "p2", requestSetId: "turn2", businessModelKey: "qfmodel", gitBranch: "feat",
      message: { role: "user", content: [{ type: "text", text: "second question" }] },
    }),
    line({
      type: "assistant", uuid: "a3", parentUuid: "u3", sessionId: SESSION, timestamp: "2026-12-01T00:00:06.000Z",
      gitBranch: "feat", message: { role: "assistant", model: "qfmodel", stop_reason: "end_turn", content: [{ type: "text", text: "answer two" }] },
    }),
  ].join("\n") + "\n";
}

const META = { relPath: `demo-project/${SESSION}.jsonl`, sessionId: SESSION, project: "demo-project" };

test("parses chains into one request per response", () => {
  const { records, state } = parseChunk(fixture(), newFileState(), META);
  assert.equal(records.length, 2);
  assert.equal(records[0].turnId, TURN);
  assert.equal(records[0].modelKey, "dfmodel");
  assert.equal(records[0].gitBranch, "main");
  assert.equal(records[0].stopReason, "end_turn");
  assert.equal(records[1].turnId, "turn2");
  assert.equal(records[1].gitBranch, "feat");
  // chain output = both fragments of turn 1
  assert.ok(records[0].estOut > 0);
  // input snapshot grows between turns
  assert.ok(records[1].estIn > records[0].estIn);
  assert.deepEqual(state.directories, ["D:\\demo\\project"]);
  assert.equal(state.firstPromptPreview, "hello world, tell me about tokens");
});

test("incremental re-parse is idempotent and continues offset", () => {
  const lines = fixture().split("\n").filter(Boolean);
  const head = lines.slice(0, 7).join("\n") + "\n"; // through the u3 prompt line
  const tail = lines.slice(7).join("\n") + "\n"; // final assistant fragment
  const first = parseChunk(head, newFileState(), META);
  assert.equal(first.records.length, 1);
  const second = parseChunk(tail, first.state, META);
  assert.equal(second.records.length, 1);
  assert.equal(second.records[0].turnId, "turn2");
  assert.equal(second.state.offset, Buffer.byteLength(lines.join("\n") + "\n", "utf8"));
});

test("old-format usage produces real token numbers", () => {
  const rows = [
    line({ type: "user", uuid: "u1", timestamp: "2026-11-01T00:00:00.000Z", promptId: "p", requestSetId: "t1", message: { role: "user", content: "hi" } }),
    line({
      type: "assistant", uuid: "a1", parentUuid: "u1", timestamp: "2026-11-01T00:00:01.000Z",
      message: { role: "assistant", model: "dfmodel", stop_reason: "end_turn", usage: { input_tokens: 1234, output_tokens: 567, credits: 0.5, context_usage_ratio: 0.01 }, content: [{ type: "text", text: "done" }] },
    }),
  ].join("\n") + "\n";
  const { records } = parseChunk(rows, newFileState(), META);
  assert.equal(records.length, 1);
  assert.equal(records[0].tokensIn, 1234);
  assert.equal(records[0].tokensOut, 567);
  assert.equal(records[0].credits, 0.5);
  assert.equal(records[0].billable, true);
});

test("tolerates malformed and partial lines", () => {
  const text = '{"broken\n' + fixture() + '{"type":"assistant","message":{';
  const { records, state } = parseChunk(text, newFileState(), META);
  assert.equal(records.length, 2);
  assert.ok(state.offset < Buffer.byteLength(text, "utf8"));
});
