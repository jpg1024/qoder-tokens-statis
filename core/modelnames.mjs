// Resolves Qoder internal / BYOK model keys to human-readable names.
// Priority: dynamic-text catalog label > BYOK capability/profile display name >
// built-in alias map > prettified key. All reads are local and cached.

import fs from "node:fs";
import { modelCatalogPath } from "./config.mjs";

const BUILTIN_LABELS = new Map([
  ["auto", "Auto"],
  ["dfmodel", "DeepSeek-V4-Flash"],
  ["dmodel", "DeepSeek-V4-Pro"],
  ["gfmodel", "GLM-5.3-Flash"],
  ["gm51model", "GLM-5.2"],
  ["gmodel", "GLM-5.3"],
  ["kmodel_latest", "Kimi-K3"],
  ["kmodel", "Kimi-K2.7-Code"],
  ["mmodel", "MiniMax-M3"],
  ["qfmodel", "Qwen3.8-Flash"],
  ["qmodel_38max", "Qwen3.8-Max"],
  ["qmodel_latest", "Qwen3.7-Max"],
  ["qmodel", "Qwen3.7-Plus"],
]);

// Brand for official catalog keys (prefix -> vendor name).
const BRANDS = [
  ["qmodel", "通义千问"],
  ["qfmodel", "通义千问"],
  ["dfmodel", "DeepSeek"],
  ["dmodel", "DeepSeek"],
  ["gfmodel", "智谱"],
  ["gmodel", "智谱"],
  ["gm51model", "智谱"],
  ["kmodel", "Kimi"],
  ["mmodel", "MiniMax"],
  ["hmodel", "Hunyuan"],
  ["lmodel", "Llama"],
];

function brandOf(key) {
  let best = null;
  for (const [prefix, brand] of BRANDS) {
    if (key.startsWith(prefix) && (!best || prefix.length > best[0].length)) best = [prefix, brand];
  }
  return best ? best[1] : null;
}

let catalogCache = null;

function loadCatalog() {
  if (catalogCache) return catalogCache;
  const labels = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(modelCatalogPath(), "utf8"));
    const zh = parsed?.data?.zh;
    if (zh && typeof zh === "object") {
      for (const key of Object.keys(zh)) {
        const m = key.match(/^model\.([a-z0-9_]+)\.label$/i);
        if (m && typeof zh[key] === "string" && zh[key]) labels[m[1]] = zh[key];
      }
    }
    const flat = parsed ?? {};
    for (const key of Object.keys(flat)) {
      const m = key.match(/^modelSelector\.item\.([a-z0-9_]+)$/i);
      if (m && typeof flat[key] === "string" && flat[key]) labels[m[1]] = flat[key];
    }
  } catch {
    // catalog absent: rely on other resolvers
  }
  catalogCache = labels;
  return labels;
}

function prettifyKey(key) {
  return String(key)
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

// Last-resort provider guess from the model key when the BYOK profile row was
// deleted and no display name survives anywhere.
const KEY_BRANDS = [
  ["step", "阶跃星辰"],
  ["qwen", "通义千问"],
  ["tongyi", "通义千问"],
  ["deepseek", "DeepSeek"],
  ["glm", "智谱"],
  ["chatglm", "智谱"],
  ["kimi", "Kimi"],
  ["moonshot", "Kimi"],
  ["doubao", "豆包"],
  ["minimax", "MiniMax"],
  ["hunyuan", "腾讯混元"],
  ["claude", "Anthropic"],
  ["gpt", "OpenAI"],
  ["o1", "OpenAI"],
  ["o3", "OpenAI"],
  ["openai", "OpenAI"],
  ["llama", "Meta"],
  ["gemini", "Google"],
  ["mistral", "Mistral"],
  ["sensenova", "商汤"],
  ["spark", "讯飞星火"],
];

function inferBrand(key) {
  const k = String(key).toLowerCase();
  let best = null;
  for (const [prefix, brand] of KEY_BRANDS) {
    if (k.startsWith(prefix) && (!best || prefix.length > best[0].length)) best = [prefix, brand];
  }
  return best ? best[1] : null;
}

// "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1" -> "qianwenaiapi.com"
function hostFromEndpoint(endpoint) {
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    const parts = host.split(".").filter(Boolean);
    if (parts.length >= 2) return parts.slice(-2).join(".");
    return host || null;
  } catch {
    return null;
  }
}

// byokModelMap: { "<profileId>": { key, provider, display, endpoint } } from the app database.
// resolve(rawKey) -> { name, provider }
// BYOK naming priority: provider_display_name > endpoint domain > brand inferred
// from the model key > "自定义模型 · <id6>".
export function createModelResolver(byokModelMap = {}) {
  const catalog = loadCatalog();
  // Reverse index: bare model keys used inside BYOK profiles ("step-5-preview").
  const byokKeys = new Map();
  for (const [id, info] of Object.entries(byokModelMap)) {
    if (!info?.key) continue;
    if (String(id).startsWith("name:")) {
      const key = String(id).slice(5);
      if (!byokKeys.has(key)) byokKeys.set(key, info);
      continue;
    }
    byokKeys.set(String(info.key).toLowerCase(), info);
  }
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function byokResult(info, labelFallback) {
    const label = info.display || (info.key ? catalog[info.key] || prettifyKey(info.key) : null) || labelFallback;
    if (!label) return null;
    const brand = info.provider || hostFromEndpoint(info.endpoint) || inferBrand(info.key || label);
    if (brand) return { name: `${brand} · ${label}`, provider: `BYOK · ${brand}` };
    return { name: `自定义模型 · ${label}`, provider: "BYOK 接入" };
  }

  return function resolve(rawKey) {
    if (!rawKey || rawKey === "unknown") return { name: "未知模型", provider: "未知" };
    if (rawKey === "auto") return { name: "Auto", provider: "官方 · 自动选择" };
    if (rawKey === "<synthetic>") return { name: "系统占位", provider: "内部消息" };

    if (rawKey.startsWith("byok:")) {
      const id = rawKey.slice(5);
      const slash = id.lastIndexOf("/");
      if (slash !== -1) {
        // "byok:qoder-custom-<guid>/<modelKey>": key survives even after profile deletion.
        const key = id.slice(slash + 1);
        const info = byokModelMap[id.slice(0, slash)] || byokKeys.get(key.toLowerCase()) || {};
        return byokResult({ ...info, key: info.key || key }) || { name: `自定义模型 · ${key}`, provider: "BYOK 接入" };
      }
      const info = byokModelMap[id];
      if (info) {
        const r = byokResult(info);
        if (r) return r;
      }
      return { name: `自定义模型 · ${id.slice(0, 6)}`, provider: "BYOK 接入" };
    }

    // Transcripts sometimes store the bare BYOK profile uuid or the bare
    // BYOK model key instead of the "byok:" prefixed form.
    if (UUID_RE.test(rawKey)) {
      const info = byokModelMap[rawKey];
      if (info) {
        const r = byokResult(info);
        if (r) return r;
      }
      return { name: `自定义模型 · ${rawKey.slice(0, 6)}`, provider: "BYOK 接入" };
    }
    const lower = rawKey.toLowerCase();
    if (!catalog[rawKey] && byokKeys.has(lower)) {
      const r = byokResult(byokKeys.get(lower));
      if (r) return r;
    }
    // Bare profile ids written into transcripts without the "byok:" prefix.
    if (/^qoder-custom-/i.test(rawKey)) {
      const tail = rawKey.replace(/^qoder-custom-/i, "");
      const info = byokModelMap[rawKey];
      if (info) {
        const r = byokResult(info);
        if (r) return r;
      }
      return { name: `自定义模型 · ${tail.slice(0, 8)}`, provider: "BYOK 接入" };
    }

    const brand = brandOf(rawKey);
    const name = catalog[rawKey] || BUILTIN_LABELS.get(rawKey) || prettifyKey(rawKey);
    return { name, provider: brand ? `官方 · ${brand}` : "官方" };
  };
}
