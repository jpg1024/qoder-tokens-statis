// Local token estimation. No version of Qoder records exact token counts for
// the current transcript format, so we approximate from message content:
//   - CJK / full-width characters count as ~1.6 chars per token
//   - everything else counts as ~4 chars per token
// Input tokens accumulate the running context; output tokens are the reply body.

const CJK = /[㐀-䶿一-鿿豈-﫿぀-ヿ가-힯＀-｠]/g;

export function estimateTokens(text) {
  if (!text) return 0;
  const str = String(text);
  const cjk = (str.match(CJK) || []).length;
  const rest = str.length - cjk;
  return Math.round(cjk * 1.6 + rest / 4) || (str.length ? 1 : 0);
}

// Concatenate the visible text of an Anthropic-style content array.
export function contentToText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    if (block.type === "text" && block.text) parts.push(block.text);
    else if (block.type === "thinking" && block.thinking) parts.push(block.thinking);
    else if (block.type === "tool_use") {
      parts.push(block.name || "");
      try {
        parts.push(JSON.stringify(block.input ?? ""));
      } catch {
        // ignore unserializable tool input
      }
    }
  }
  return parts.join(" ");
}

export function formatTokens(n) {
  n = Math.round(Number(n) || 0);
  if (n >= 1e8) return (n / 1e8).toFixed(2) + "亿";
  if (n >= 1e4) return (n / 1e4).toFixed(1) + "万";
  return String(n);
}
