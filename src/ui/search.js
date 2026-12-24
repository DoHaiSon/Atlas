/**
 * Search box: type a repo or area name, see matches as you type, press Enter
 * or tap a match to fly there and open its card. "/" focuses the box.
 *
 * ``searchItems`` and ``normalize`` are plain functions with unit tests;
 * ``SearchBox`` wires them to an input with a list of options (combobox).
 */
import { bind, t } from "../i18n/index.js";

/** Most matches shown at once. */
export const MAX_RESULTS = 8;

/**
 * Lowercase text without accents (Vietnamese d with stroke too), for matching.
 *
 * Parameters
 * ----------
 * text
 *     Any text.
 *
 * Returns
 * -------
 * text
 *     Folded text.
 */
export function normalize(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u0111\u0110]/g, "d")
    .toLowerCase()
    .trim();
}

/**
 * How well a name matches a query; lower is better.
 *
 * Parameters
 * ----------
 * name
 *     Normalized name.
 * q
 *     Normalized query.
 *
 * Returns
 * -------
 * rank
 *     0 same, 1 starts with, 2 a word starts with, 3 contains, 4 letters in order, null no match.
 */
export function matchRank(name, q) {
  if (!q) return null;
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  const at = name.indexOf(q);
  if (at > 0 && /[\s\-_./]/.test(name[at - 1])) return 2;
  if (at > 0) return 3;
  let i = 0;
  for (const ch of name) {
    if (ch === q[i]) i += 1;
    if (i === q.length) return 4;
  }
  return null;
}

/**
 * Rank repos and areas for a query.
 *
 * Parameters
 * ----------
 * query
 *     What the person typed.
 * items
 *     [{ kind: "repo" | "area", id, label, sub, weight }]; weight breaks ties (stars).
 * limit
 *     Most results.
 *
 * Returns
 * -------
 * results
 *     Matching items, best first.
 */
export function searchItems(query, items, limit = MAX_RESULTS) {
  const q = normalize(query);
  if (!q) return [];
  const scored = [];
  for (const item of items) {
    const rank = matchRank(normalize(item.label), q);
    if (rank === null) continue;
    scored.push({ item, rank });
  }
  scored.sort((a, b) =>
    a.rank - b.rank
    || (a.item.kind === b.item.kind ? 0 : a.item.kind === "area" ? -1 : 1)
    || (b.item.weight ?? 0) - (a.item.weight ?? 0)
    || String(a.item.label).localeCompare(String(b.item.label)));
  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Build the search list from the atlas and the areas answer.
 *
 * Parameters
 * ----------
 * atlas
 *     Atlas with nodes.
 * areas
 *     [{ id, name, repoCount }] or null.
 * areaOf
 *     Function repo name -> area name, or null.
 *
 * Returns
 * -------
 * items
 *     Items for searchItems().
 */
export function searchList(atlas, areas, areaOf) {
  const items = [];
  for (const a of areas ?? []) {
    items.push({ kind: "area", id: a.id, label: a.name, sub: String(a.repoCount ?? ""), weight: a.repoCount ?? 0 });
  }
  for (const n of atlas?.nodes ?? []) {
    if (!n?.repoName) continue;
    items.push({
      kind: "repo",
      id: n.repoName,
      label: n.repoName,
      sub: areaOf?.(n.repoName) || n.language || "",
      weight: Number(n.stargazersCount ?? 0),
    });
  }
  return items;
}

/**
 * Search input with a list of matches.
 *
 * Parameters
 * ----------
 * host
 *     Element to put the box in.
 * options
 *     { onPick: (item) => void, getItems: () => items }.
 *
 * Returns
 * -------
 * controller
 *     { focus, clear, dispose, input }.
 */
export function SearchBox(host, { onPick, getItems } = {}) {
  const doc = host.ownerDocument;
  const wrap = doc.createElement("div");
  wrap.className = "map-search";
  const input = doc.createElement("input");
  input.type = "search";
  input.className = "map-search-input";
  input.id = "map-search-input";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", "map-search-list");
  input.setAttribute("aria-keyshortcuts", "/");
  input.setAttribute("enterkeyhint", "go");
  bind(input, "search.placeholder", {}, "placeholder");
  bind(input, "search.label", {}, "aria-label");
  const list = doc.createElement("ul");
  list.className = "map-search-list glass";
  list.id = "map-search-list";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  wrap.append(input, list);
  host.appendChild(wrap);

  let results = [];
  let active = -1;

  function render() {
    list.replaceChildren();
    const q = input.value.trim();
    if (!q) {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      return;
    }
    if (results.length === 0) {
      const li = doc.createElement("li");
      li.className = "map-search-empty";
      li.textContent = t("search.none");
      list.appendChild(li);
    }
    results.forEach((item, i) => {
      const li = doc.createElement("li");
      li.id = `map-search-opt-${i}`;
      li.className = "map-search-opt";
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", i === active ? "true" : "false");
      li.dataset.kind = item.kind;
      const name = doc.createElement("span");
      name.className = "map-search-name";
      name.textContent = item.label;
      const sub = doc.createElement("span");
      sub.className = "map-search-sub";
      sub.textContent = item.kind === "area" ? t("search.area", { n: item.sub }) : item.sub;
      li.append(name, sub);
      // pointerdown keeps focus in the box so a tap never loses the pick.
      li.addEventListener("pointerdown", (e) => e.preventDefault());
      li.addEventListener("click", () => pick(i));
      list.appendChild(li);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    if (active >= 0) input.setAttribute("aria-activedescendant", `map-search-opt-${active}`);
    else input.removeAttribute("aria-activedescendant");
  }

  function update() {
    results = searchItems(input.value, getItems?.() ?? []);
    active = results.length ? 0 : -1;
    render();
  }

  function pick(i) {
    const item = results[i];
    if (!item) return;
    clear();
    input.blur();
    onPick?.(item);
  }

  function clear() {
    input.value = "";
    results = [];
    active = -1;
    render();
  }

  const onKey = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      active = (active + step + results.length) % results.length;
      render();
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(Math.max(0, active));
    } else if (e.key === "Escape") {
      e.stopPropagation();
      if (input.value) clear();
      else input.blur();
    }
  };
  const onDocKey = (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const tgt = e.target;
    if (tgt?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tgt?.tagName || "")) return;
    if (!wrap.isConnected) return;
    e.preventDefault();
    focus();
  };
  const onBlur = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
  };
  input.addEventListener("input", update);
  input.addEventListener("keydown", onKey);
  input.addEventListener("focus", () => input.value && render());
  input.addEventListener("blur", onBlur);
  doc.addEventListener("keydown", onDocKey);

  /** Focus the box (opens the dock first when asked by the host). */
  function focus() {
    host.dispatchEvent(new CustomEvent("map-search-focus", { bubbles: true }));
    input.focus();
    input.select?.();
  }

  function dispose() {
    doc.removeEventListener("keydown", onDocKey);
    wrap.remove();
  }

  return { focus, clear, dispose, input };
}
