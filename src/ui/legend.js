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
  { key: "legend.lanes", paths: ["M3 5h18", "M3 11h18", "M6 8h3M15 8h3", "M3 18h18"] },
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
  { key: "legend.zones", paths: ["M3 14l9-4 9 4-9 4z", "M9 13V7h6v6"] },
  { key: "legend.services", paths: ["M5 21v-9h6v9", "M14 21V9", "M11 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0", "M3 21h18"] },
]);

/** Info views offered above the legend, in order. */
export const VIEW_CHOICES = Object.freeze(["none", "zones", "activity", "stars", "issues", "age", "language"]);

// Info view picked last; the legend opens on it again.
let shownView = "none";

/**
 * Ask the city to show an info view and get its legend rows back.
 *
 * Parameters
 * ----------
 * doc
 *     Document the city listens on.
 * view
 *     View id.
 *
 * Returns
 * -------
 * rows
 *     Array of { color, key } or { color, text }.
 */
export function requestView(doc, view) {
  shownView = VIEW_CHOICES.includes(view) ? view : "none";
  const detail = { view: shownView, rows: [] };
  doc.dispatchEvent(new doc.defaultView.CustomEvent("atlas:view", { detail }));
  return detail.rows ?? [];
}

/**
 * Chips that pick an info view, and the colour key under them.
 *
 * Parameters
 * ----------
 * doc
 *     Document.
 *
 * Returns
 * -------
 * box
 *     Element.
 */
function renderViews(doc) {
  const box = doc.createElement("div");
  box.className = "view-box";
  const label = doc.createElement("div");
  label.className = "view-label";
  bind(label, "view.label");
  const chips = doc.createElement("div");
  chips.className = "view-chips";
  chips.setAttribute("role", "radiogroup");
  const key = doc.createElement("ul");
  key.className = "view-key";
  const note = doc.createElement("p");
  note.className = "view-note";
  bind(note, "view.note");
  const showKey = (rows) => {
    key.replaceChildren();
    for (const row of rows) {
      const li = doc.createElement("li");
      const sw = doc.createElement("span");
      sw.className = "view-swatch";
      sw.style.background = row.color;
      const text = doc.createElement("span");
      if (row.key) bind(text, row.key);
      else text.textContent = row.text ?? "";
      li.append(sw, text);
      key.appendChild(li);
    }
    key.hidden = rows.length === 0;
    note.hidden = !["activity", "age"].includes(shownView);
  };
  const buttons = VIEW_CHOICES.map((view) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "view-chip";
    b.dataset.view = view;
    b.setAttribute("role", "radio");
    bind(b, `view.${view}`);
    b.addEventListener("click", () => {
      const rows = requestView(doc, view);
      for (const other of buttons) other.setAttribute("aria-checked", String(other === b));
      showKey(rows);
    });
    return b;
  });
  for (const b of buttons) b.setAttribute("aria-checked", String(b.dataset.view === shownView));
  chips.append(...buttons);
  box.append(label, chips, key, note);
  showKey(shownView === "none" ? [] : requestView(doc, shownView));
  return box;
}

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
  body.appendChild(renderViews(doc));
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
