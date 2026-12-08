// BYOK naming priority: provider name > endpoint domain > brand inference > custom.

import test from "node:test";
import assert from "node:assert";
import { createModelResolver } from "../core/modelnames.mjs";

const map = {
  "p-with-provider": { key: "step-5-preview", provider: "阶跃星辰", display: null, endpoint: "https://x.lingyanshiguang.com/v1" },
  "p-endpoint-only": { key: "qwen4.0-max", provider: null, display: null, endpoint: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1" },
  "p-key-only": { key: "glm-4.6", provider: null, display: null, endpoint: null },
  "p-unknown": { key: "zzz-mystery-9", provider: null, display: null, endpoint: null },
};
const resolve = createModelResolver(map);

test("provider display name wins", () => {
  const r = resolve("byok:p-with-provider");
  assert.equal(r.name, "阶跃星辰 · Step 5 Preview");
  assert.equal(r.provider, "BYOK · 阶跃星辰");
});

test("endpoint domain second", () => {
  const r = resolve("byok:p-endpoint-only");
  assert.equal(r.name, "qianwenaiapi.com · Qwen4.0 Max");
  assert.equal(r.provider, "BYOK · qianwenaiapi.com");
});

test("brand inference third", () => {
  const r = resolve("byok:p-key-only");
  assert.equal(r.name, "智谱 · Glm 4.6");
  assert.equal(r.provider, "BYOK · 智谱");
});

test("unknown key falls back to custom", () => {
  const r = resolve("byok:p-unknown");
  assert.equal(r.name, "自定义模型 · Zzz Mystery 9");
  assert.equal(r.provider, "BYOK 接入");
});

test("bare qoder-custom profile id degrades to custom label", () => {
  const r = resolve("qoder-custom-1831c5f3-3f6c-47e9-8cf6-9b8781abcdef");
  assert.equal(r.name, "自定义模型 · 1831c5f3");
  assert.equal(r.provider, "BYOK 接入");
});

test("bare uuid and inline custom forms use the same chain", () => {
  const uuid = "11112222-3333-4444-5555-666677778888";
  const withUuid = createModelResolver({ ...map, [uuid]: map["p-with-provider"] });
  assert.equal(withUuid(`byok:${uuid}`).name, "阶跃星辰 · Step 5 Preview");
  assert.equal(withUuid(uuid).name, "阶跃星辰 · Step 5 Preview");
  assert.equal(withUuid("byok:qoder-custom-abc/step-5-preview").name, "阶跃星辰 · Step 5 Preview");
});
