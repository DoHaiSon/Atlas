/**
 * Section headings of a README, for the rooms and shop fronts of small cities.
 */

const SKIP = /^(table of contents|contents|toc|license|licence)$/i;

/**
 * Clean one heading: drop links, images, code marks, emphasis and emoji shortcodes.
 */
function cleanHeading(text) {
  return String(text)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/:[a-z0-9_+-]+:/gi, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[`*_~]/g, "")
    .replace(/^\s*\d+[.)]\s+/, "")
    .replace(/#+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Section headings from Markdown (ATX `#` and setext) or reStructuredText.
 * The first heading (usually the repo name) is skipped when there are others.
 *
 * Parameters
 * ----------
 * text
 *     Raw README text.
 * max
 *     Most headings to return.
 * maxLength
 *     Longest heading kept, in characters (longer ones are cut with an ellipsis).
 *
 * Returns
 * -------
 * headings
 *     Array of unique heading strings, in reading order.
 */
export function readmeHeadings(text, max = 6, maxLength = 26) {
  if (typeof text !== "string" || !text) return [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const found = [];
  let fence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const atx = /^\s{0,3}(#{1,4})\s+(.+)$/.exec(line);
    if (atx) {
      found.push({ level: atx[1].length, text: atx[2] });
      continue;
    }
    const next = lines[i + 1] ?? "";
    if (line.trim() && /^\s*(=+|-+|~+|\*+)\s*$/.test(next) && next.trim().length >= Math.min(3, line.trim().length)) {
      const level = /=/.test(next) ? 1 : 2;
      found.push({ level, text: line });
      i += 1;
    }
  }
  let list = found.map((h) => ({ ...h, text: cleanHeading(h.text) })).filter((h) => h.text && !SKIP.test(h.text));
  if (list.length > 1 && list[0].level === Math.min(...list.map((h) => h.level))) list = list.slice(1);
  const out = [];
  const seen = new Set();
  for (const h of list) {
    const cut = h.text.length > maxLength ? `${h.text.slice(0, maxLength - 1).trimEnd()}…` : h.text;
    const key = cut.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cut);
    if (out.length >= max) break;
  }
  return out;
}
