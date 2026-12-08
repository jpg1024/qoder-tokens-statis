// Reference price table (CNY per 1M tokens), fetched 2026-12-08.
// Sources: DeepSeek official docs pricing page (peak/valley: valley~peak,
// peak = Mon-Fri 09:00-12:00 & 14:00-18:00 Beijing time) and the Qianwen AI
// Platform model pages. Historical/offline models are deliberately excluded.
// Refresh by re-checking the two sources; this table is static data, not an
// API call — the panel never goes online.

export const PRICE_FETCHED_AT = "2026-12-08";

const DS_NOTE = "峰谷计价（闲~峰）：高峰为工作日 9-12/14-18 时";

export const PRICE_ENTRIES = [
  {
    name: "DeepSeek-V4-Flash",
    source: "DeepSeek 官方",
    aliases: ["deepseek-v4-flash", "deepseek-flash", "dfmodel"],
    inCache: "0.02~0.04", inMiss: "1~2", out: "4~8", note: DS_NOTE,
  },
  {
    name: "DeepSeek-V4-Pro",
    source: "DeepSeek 官方",
    aliases: ["deepseek-v4-pro", "dmodel"],
    inCache: "0.15~0.3", inMiss: "4.5~9", out: "13.5~27", note: DS_NOTE,
  },
  {
    name: "Qwen3.8-Flash",
    source: "千问AI平台",
    aliases: ["qwen3.8-flash", "qfmodel"],
    inCache: "0.1", inMiss: "0.8", out: "2.7",
  },
  {
    name: "Qwen3.8-Max",
    source: "千问AI平台",
    aliases: ["qwen3.8-max", "qmodel_38max"],
    inCache: "1.5", inMiss: "12", out: "36",
  },
  {
    name: "GLM-5.3",
    source: "千问AI平台",
    aliases: ["glm-5.3", "gmodel", "zhipu/glm-5.3"],
    avoid: ["glm-5.3-flash"],
    inCache: "2", inMiss: "8", out: "28",
  },
  {
    name: "Kimi-K3",
    source: "千问AI平台",
    aliases: ["kimi-k3", "kmodel_latest"],
    inCache: "2", inMiss: "20", out: "100",
  },
];

// Match a resolved display name and/or raw model key to a price entry.
// BYOK keys like "qwen3.8-flash-tp" or names like "通义千问 · Qwen3.8 Flash Tp"
// still resolve via substring on the alias list.
export function priceForModel(resolvedName, rawKey) {
  const hay = [rawKey || "", resolvedName || ""].map((s) => s.toLowerCase().replace(/\s+/g, ""));
  for (const entry of PRICE_ENTRIES) {
    if ((entry.avoid || []).some((x) => hay.some((h) => h.includes(x)))) continue;
    for (const alias of entry.aliases) {
      const a = alias.toLowerCase();
      if (hay.some((h) => h.includes(a))) return entry;
    }
  }
  return null;
}
