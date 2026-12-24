/**
 * Legend: what each sign in the city means, as one short list.
 *
 * ``LEGEND_ITEMS`` is plain data (tested); ``renderLegend`` fills a panel body.
 */
import { bind } from "../i18n/index.js";
import "./legend.css";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Signs in display order: translation key and a small line drawing (24x24 paths).
 */
export const LEGEND_ITEMS = Object.freeze([
  { key: "legend.district", paths: ["M3 7l9-4 9 4-9 4z", "M3 12l9 4 9-4", "M3 17l9 4 9-4"] },
  { key: "legend.height", paths: ["M5 21V11h4v10", "M10 21V4h4v17", "M15 21v-7h4v7", "M3 21h18"] },
  { key: "legend.footprint", paths: ["M3 15h7v6H3z", "M12 9h9v12h-9z"] },
  { key: "legend.style", paths: ["M4 21V9l4-4 4 4v12", "M12 21V7h8v14", "M7 13h2M7 17h2M15 11h2M15 15h2"] },
  { key: "legend.dark", paths: ["M6 21V4h12v17", "M9 8h2M13 8h2M9 12h2M13 12h2", "M3 21h18"], dim: true },
  { key: "legend.crane", paths: ["M7 21V4", "M4 4h16", "M18 4v5", "M16 9h4v3h-4z", "M4 21h6", "M7 8l4-4"] },
  { key: "legend.beacon", paths: ["M9 21V9h6v12", "M12 9V6", "M12 3v.01", "M8 4l-2-1M16 4l2-1"] },
  { key: "legend.fork", paths: ["M6 3v6a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V3", "M12 12v9", "M4 21h16"] },
  { key: "legend.archived", paths: ["M5 21V8h14v13", "M5 11l14 7M5 18l14-7"] },
  { key: "legend.cones", paths: ["M9 20l3-14 3 14", "M10 14h4", "M6 20h12"] },
  { key: "legend.shop", paths: ["M4 10h16v4H4z", "M6 14v7h12v-7", "M4 10l2-5h12l2 5"] },
  { key: "legend.flag", paths: ["M6 21V4", "M6 4h11l-2 3 2 3H6", "M3 21h8"] },
  { key: "legend.billboard", paths: ["M3 4h18v10H3z", "M8 14v7M16 14v7", "M7 8h10"] },
]);

/**
 * Small line drawing for one sign.
 *
 * Parameters
 * ----------
 * doc
 *     Document.
 * item
 *     LEGEND_ITEMS entry.
 *
 * Returns
 * -------
 * svg
 *     SVG element.
 */
function glyph(doc, item) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", `legend-glyph${item.dim ? " is-dim" : ""}`);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  svg.setAttribute("aria-hidden", "true");
  for (const d of item.paths) {
    const p = doc.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  return svg;
}

/**
 * Fill a panel body with the legend list.
 *
 * Parameters
 * ----------
 * body
 *     Element to fill.
 *
 * Returns
 * -------
 * list
 *     The list element.
 */
export function renderLegend(body) {
  const doc = body.ownerDocument;
  const list = doc.createElement("ul");
  list.className = "legend-list";
  for (const item of LEGEND_ITEMS) {
    const li = doc.createElement("li");
    li.className = "legend-row";
    const text = doc.createElement("span");
    bind(text, item.key);
    li.append(glyph(doc, item), text);
    list.appendChild(li);
  }
  body.appendChild(list);
  return list;
}
