import test from "node:test";
import assert from "node:assert";
import { priceForModel, PRICE_ENTRIES } from "../core/prices.mjs";

test("official keys and names match", () => {
  assert.equal(priceForModel("DeepSeek-V4-Flash", "dfmodel").name, "DeepSeek-V4-Flash");
  assert.equal(priceForModel("Qwen3.8-Max", "qmodel_38max").name, "Qwen3.8-Max");
  assert.equal(priceForModel("GLM-5.3", "gmodel").name, "GLM-5.3");
  assert.equal(priceForModel("Kimi-K3", "kmodel_latest").name, "Kimi-K3");
});

test("BYOK suffixed keys still match base model", () => {
  assert.equal(priceForModel("通义千问 · Qwen3.8 Flash Tp", "qwen3.8-flash-tp").name, "Qwen3.8-Flash");
  assert.equal(priceForModel("DeepSeek · Deepseek V4 Pro Pg", "deepseek-v4-pro-pg").name, "DeepSeek-V4-Pro");
});

test("unrelated or historical models get no price", () => {
  assert.equal(priceForModel("阶跃星辰 · Step 5 Preview", "step-5-preview"), null);
  assert.equal(priceForModel("GLM-5.3-Flash", "gfmodel"), null);
  assert.equal(priceForModel("Qwen4.0 Max TP", "qwen4.0-max-tp"), null);
});

test("table shape sanity", () => {
  for (const p of PRICE_ENTRIES) {
    assert.ok(p.name && p.source && p.aliases.length);
    assert.ok(p.inCache && p.inMiss && p.out);
  }
});
