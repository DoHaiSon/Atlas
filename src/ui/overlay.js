/**
 * Full-bleed world overlay controller for ``/``.
 *
 * Renders and wires the round menu button and its action sheet, the thin
 * footer line, the first-visit hint, 3-tab Load profile drawer, 5-verb inspector drawer
 * (Read with ProfileStats, Follow, Compare, Regroup, Journal), Journal and
 * Missions drawer, 2-profile Compare modal, search filter, and keyboard-first
 * List view.
 */
import { APP_NAME, AUTHOR_NAME, AUTHOR_URL, DISCLAIMER_URL } from "../config.js";
import { LANGUAGES, bind, currentLang, isSupported, onLangChange, t } from "../i18n/index.js";
import { buildTokenCreationUrl, readProfileFile } from "../semantic/input-loader.js";
import { forgetToken, hasToken, holdToken } from "../semantic/token-memory.js";
import { areaNameOf } from "../worlds/kit/answer-hints.js";
import { renderLegend } from "./legend.js";
import { cardData, methodLabel } from "./repo-card.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const HINT_SEEN_KEY = "atlas.hint.seen";
const HINT_MS = 7000;
const SAMPLE_PROFILES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];
export const EXPORT_CMD = [
  "curl -fsSL https://dohaison.github.io/Atlas/swarm.graphql -o swarm.graphql",
  "gh api graphql --paginate --slurp -F query=@swarm.graphql > swarm.json",
].join("\n");
const VERBS = ["read", "follow", "compare", "regroup", "journal"];
const LANG_COLORS = [
  "var(--lang-1)",
  "var(--lang-2)",
  "var(--lang-3)",
  "var(--lang-4)",
  "var(--lang-5)",
  "var(--lang-6)",
  "var(--lang-7)",
  "var(--lang-8)",
];

/**
 * Create a DOM element with optional class name and text content.
 *
 * Parameters
 * ----------
 * tag
 *     Element tag name.
 * className
 *     Optional CSS class string.
 * text
 *     Optional initial text content.
 *
 * Returns
 * -------
 * The created DOM element.
 */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Short date for the snapshot line, in the page language.
 *
 * Parameters
 * ----------
 * iso
 *     ISO date string.
 *
 * Returns
 * -------
 * Date text, or "" when it is not a date.
 */
function shareDate(iso) {
  const ms = Date.parse(String(iso || ""));
  if (!Number.isFinite(ms)) return "";
  try {
    return new Date(ms).toLocaleDateString(currentLang(), { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/**
 * Reference a symbol from the hidden inline SVG sprite created by ``src/shell.js``.
 *
 * Parameters
 * ----------
 * name
 *     Symbol suffix matching ``#i-<name>``.
 * size
 *     Width and height in CSS pixels.
 * extraClass
 *     Optional additional CSS class name.
 *
 * Returns
 * -------
 * Inline ``<svg>`` element hidden from screen readers.
 */
function spriteIcon(name, size = 18, extraClass = "") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", extraClass ? `icon ${extraClass}` : "icon");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

/**
 * Clamp a ratio in [0, 1] into an integer percentage between 0 and 100.
 *
 * Parameters
 * ----------
 * value
 *     Numeric ratio.
 *
 * Returns
 * -------
 * Rounded percentage integer.
 */
function toPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 100)));
}

/**
 * Format an ISO date string concisely in the active UI locale.
 *
 * Parameters
 * ----------
 * iso
 *     ISO timestamp string.
 *
 * Returns
 * -------
 * Short localized date string, or an empty string when invalid.
 */
function shortDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const locale = currentLang() === "vi" ? "vi-VN" : "en-US";
  try {
    return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Format a numeric stat compactly (e.g. 1240 -> 1.2k).
 *
 * Parameters
 * ----------
 * value
 *     Numeric metric value.
 *
 * Returns
 * -------
 * Formatted string or em-dash when unavailable.
 */
function formatMetric(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (value >= 1000000) return `${(value / 1000000).toFixed(1)}m`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(Math.round(value));
}

/**
 * Create an accessible copy button with transient feedback.
 *
 * Parameters
 * ----------
 * textToCopy
 *     String copied to the clipboard on activation.
 * labelKey
 *     Translation key for the idle label.
 * copiedKey
 *     Translation key for the transient copied state.
 *
 * Returns
 * -------
 * Configured button element.
 */
function makeCopyButton(textToCopy, labelKey, copiedKey) {
  const btn = el("button", "btn btn-sm");
  btn.type = "button";
  btn.appendChild(spriteIcon("copy", 14));
  const span = el("span");
  bind(span, labelKey);
  btn.appendChild(span);
  let timer = null;
  btn.addEventListener("click", async () => {
    try {
      await globalThis.navigator?.clipboard?.writeText(textToCopy);
    } catch {
      // Clipboard may be blocked in headless or insecure contexts
    }
    bind(span, copiedKey);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      bind(span, labelKey);
    }, 1800);
  });
  return btn;
}

/**
 * Render an SVG stacked horizontal bar showing top language shares without inline styles.
 *
 * Parameters
 * ----------
 * topLanguages
 *     Array of ``{ name, bytes, share }`` entries from ``atlas.stats``.
 *
 * Returns
 * -------
 * Container element with the SVG share bar and accessible legend.
 */
function renderLanguageBar(topLanguages) {
  const wrap = el("div", "lang-share");
  if (!Array.isArray(topLanguages) || topLanguages.length === 0) {
    const empty = el("p", "muted-note");
    bind(empty, "stats.no_languages");
    wrap.appendChild(empty);
    return wrap;
  }

  const totalShare = topLanguages.reduce((acc, item) => acc + Math.max(0, Number(item.share) || 0), 0) || 1;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "lang-bar-svg");
  svg.setAttribute("viewBox", "0 0 100 6");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");

  let cursor = 0;
  topLanguages.slice(0, 8).forEach((item, idx) => {
    const w = (Math.max(0, Number(item.share) || 0) / totalShare) * 100;
    if (w <= 0) return;
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(+cursor.toFixed(2)));
    rect.setAttribute("y", "0");
    rect.setAttribute("width", String(+Math.max(0.6, w).toFixed(2)));
    rect.setAttribute("height", "6");
    rect.setAttribute("fill", LANG_COLORS[idx % LANG_COLORS.length]);
    svg.appendChild(rect);
    cursor += w;
  });
  wrap.appendChild(svg);

  const legend = el("ul", "lang-legend");
  topLanguages.slice(0, 8).forEach((item, idx) => {
    const li = el("li", "lang-legend-item");
    const dotSvg = document.createElementNS(SVG_NS, "svg");
    dotSvg.setAttribute("width", "10");
    dotSvg.setAttribute("height", "10");
    dotSvg.setAttribute("viewBox", "0 0 10 10");
    dotSvg.setAttribute("aria-hidden", "true");
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", "5");
    dot.setAttribute("cy", "5");
    dot.setAttribute("r", "4");
    dot.setAttribute("fill", LANG_COLORS[idx % LANG_COLORS.length]);
    dotSvg.appendChild(dot);

    const nameSpan = el("span", "lang-legend-name", item.name);
    const pctSpan = el("span", "lang-legend-pct", `${toPct(item.share)}%`);
    li.append(dotSvg, nameSpan, pctSpan);
    legend.appendChild(li);
  });
  wrap.appendChild(legend);
  return wrap;
}

/**
 * Controller managing all HUD chrome, drawers, modals, and accessibility views
 * overlaid on the full-bleed 3D world stage.
 *
 * Parameters
 * ----------
 * root
 *     The ``#world-overlay`` container element.
 * callbacks
 *     Event handlers for world actions, profile loading, local edits, search,
 *     theme, language, comparison, and journal notes.
 *
 * Returns
 * -------
 * Controller object with state update and drawer control methods.
 */
export function OverlayController(root, callbacks = {}) {
  // The token page (private.html) takes tokens; other pages link to it.
  const onTokenPage = root?.ownerDocument?.documentElement?.dataset?.access === "private";
  const defaultLoadTab = onTokenPage ? "token" : "public";
  const state = {
    atlas: null,
    profile: "DoHaiSon",
    theme: "system",
    source: "sample",
    rateLimit: null,
    searchQuery: "",
    selectedRepo: null,
    selectedArea: null,
    activePanel: null,
    activeLoadTab: defaultLoadTab,
    activeVerb: "read",
    compareRepoB: "",
    journal: [],
    missions: [],
    completedMissions: new Set(),
    comparisonResult: null,
    comparisonError: null,
    comparisonLoading: false,
    compareA: "DoHaiSon",
    compareB: "karpathy",
    hintHidden: false,
  };

  let lastTriggerEl = null;
  let unsubLang = null;

  const isTouch = Boolean(
    globalThis.matchMedia?.("(pointer: coarse)").matches
    || (globalThis.navigator?.maxTouchPoints || 0) > 0,
  );

  // ---------- Persistent HUD elements ----------
  // The world fills the screen. One round button opens a compact sheet with every
  // action, and one thin footer line names the profile.
  const menuBtn = el("button", "hud-menu-btn glass");
  menuBtn.type = "button";
  menuBtn.setAttribute("aria-haspopup", "dialog");
  menuBtn.setAttribute("aria-expanded", "false");
  menuBtn.setAttribute("aria-controls", "hud-menu");
  menuBtn.setAttribute("aria-keyshortcuts", "M");
  bind(menuBtn, "menu.open", {}, "aria-label");
  bind(menuBtn, "menu.open", {}, "title");
  menuBtn.appendChild(spriteIcon("menu", 20));

  const resetBtn = el("button", "hud-reset-btn glass");
  resetBtn.type = "button";
  resetBtn.setAttribute("aria-keyshortcuts", "R");
  bind(resetBtn, "action.reset_view", {}, "aria-label");
  bind(resetBtn, "action.reset_view", {}, "title");
  resetBtn.appendChild(spriteIcon("reset", 18));
  resetBtn.addEventListener("click", () => {
    closeMenu(false);
    callbacks.onResetView?.();
  });

  const menu = el("div", "hud-menu glass");
  menu.id = "hud-menu";
  menu.setAttribute("role", "dialog");
  bind(menu, "menu.open", {}, "aria-label");
  menu.hidden = true;

  /**
   * Make one sheet row button that closes the sheet before acting.
   *
   * Parameters
   * ----------
   * iconName
   *     Sprite icon name.
   * labelKey
   *     Translation key for the label.
   * onClick
   *     Click handler, given the menu button as the focus trigger.
   * className
   *     Extra CSS class names.
   *
   * Returns
   * -------
   * The button element.
   */
  const menuItem = (iconName, labelKey, onClick, className = "") => {
    const btn = el("button", `menu-item${className ? " " + className : ""}`);
    btn.type = "button";
    btn.appendChild(spriteIcon(iconName, 17));
    const span = el("span", "menu-item-label");
    bind(span, labelKey);
    btn.appendChild(span);
    btn.addEventListener("click", () => {
      closeMenu(false);
      onClick(menuBtn);
    });
    return btn;
  };

  /**
   * Make a labelled group of sheet rows.
   *
   * Parameters
   * ----------
   * titleKey
   *     Translation key for the group heading.
   * children
   *     Elements inside the group.
   *
   * Returns
   * -------
   * The group element.
   */
  const menuGroup = (titleKey, children) => {
    const group = el("div", "menu-group");
    group.setAttribute("role", "group");
    const title = el("p", "menu-group-title");
    bind(title, titleKey);
    bind(group, titleKey, {}, "aria-label");
    group.append(title, ...children);
    return group;
  };

  const selectRow = (iconName, select) => {
    const wrap = el("label", "menu-select");
    wrap.append(spriteIcon(iconName, 16), select, spriteIcon("chevron", 13, "chev"));
    return wrap;
  };

  const readingItem = menuItem("book", "action.reading", (trigger) => callbacks.onToggleReading?.(trigger), "primary");

  const loadTabs = [
    ["public", "load.tab.public", "globe"],
    ["token", "load.tab.token", "key"],
    ["file", "load.tab.file", "file"],
  ].filter(([id]) => !(onTokenPage && id === "public"));
  const loadItems = loadTabs.map(([id, key, ic]) => menuItem(ic, key, (trigger) => openLoadDrawer(id, trigger)));
  loadItems.push(
    menuItem("compare", "action.compare_profiles", (trigger) => openCompareModal(trigger)),
    menuItem("reset", "menu.reset_profile", () => callbacks.onResetProfile?.()),
  );

  const listItem = menuItem("list", "action.list_view", (trigger) => togglePanel("list", trigger));
  const journalItem = menuItem("journal", "action.journal", (trigger) => togglePanel("journal", trigger));
  const legendItem = menuItem("layers", "action.legend", (trigger) => togglePanel("legend", trigger));
  const shareItem = el("button", "menu-item");
  shareItem.type = "button";
  const shareLabel = el("span", "menu-item-label");
  bind(shareLabel, "action.copy_link");
  shareItem.append(spriteIcon("share", 17), shareLabel);
  // Share options: one line each. Private names are off by default and not remembered.
  const shareCheck = (key) => {
    const row = el("label", "menu-item check-row");
    const box = el("input");
    box.type = "checkbox";
    const text = el("span");
    bind(text, key);
    row.append(box, text);
    return { row, box };
  };
  const playOpt = shareCheck("share.play");
  const privateOpt = shareCheck("share.private");
  const shareNote = el("p", "muted-note share-note");
  shareNote.setAttribute("role", "status");
  shareNote.hidden = true;
  const shareOptions = () => ({ play: playOpt.box.checked, includePrivate: privateOpt.box.checked });
  const showShareNote = (key) => {
    shareNote.hidden = !key;
    if (key) bind(shareNote, key);
  };
  shareItem.addEventListener("click", async () => {
    let res = null;
    try {
      res = await callbacks.onShare?.(shareOptions());
    } catch {
      res = null;
    }
    if (typeof res === "string") res = { url: res };
    if (res?.tooLong) {
      showShareNote("share.too_long");
      downloadItem.hidden = false;
      return;
    }
    const shareUrl = res?.url || globalThis.location?.href || "";
    try {
      await globalThis.navigator?.clipboard?.writeText(shareUrl);
    } catch {
      // Clipboard may be unavailable in headless or restricted contexts
    }
    showShareNote(res?.snapshot ? "share.copy_note" : "");
    bind(shareLabel, "action.copied");
    setTimeout(() => bind(shareLabel, "action.copy_link"), 1800);
  });

  // Download snapshot: the whole city as a file, for profiles too big for a link.
  const downloadItem = el("button", "menu-item");
  downloadItem.type = "button";
  const downloadLabel = el("span", "menu-item-label");
  bind(downloadLabel, "share.download");
  downloadItem.append(spriteIcon("file", 17), downloadLabel);
  downloadItem.addEventListener("click", () => {
    const ok = Boolean(callbacks.onDownloadSnapshot?.(shareOptions()));
    showShareNote(ok ? "share.file_note" : "action.save_failed");
  });

  // Save image: a PNG of the current view, made in the browser.
  const imageItem = el("button", "menu-item");
  imageItem.type = "button";
  const imageLabel = el("span", "menu-item-label");
  bind(imageLabel, "action.save_image");
  imageItem.append(spriteIcon("image", 17), imageLabel);
  imageItem.addEventListener("click", async () => {
    closeMenu(false);
    let ok = false;
    try {
      ok = Boolean(await callbacks.onSaveImage?.());
    } catch {
      ok = false;
    }
    bind(imageLabel, ok ? "action.saved" : "action.save_failed");
    setTimeout(() => bind(imageLabel, "action.save_image"), 1800);
  });

  const themeBtn = el("button", "menu-item theme-btn");
  themeBtn.type = "button";
  const themeLabel = el("span", "menu-item-label");
  themeBtn.append(
    spriteIcon("system", 17, "i-system"),
    spriteIcon("light", 17, "i-light"),
    spriteIcon("dark", 17, "i-dark"),
    themeLabel,
  );
  themeBtn.addEventListener("click", () => callbacks.onCycleTheme?.());

  const langSelect = el("select", "menu-select-input");
  langSelect.id = "lang";
  bind(langSelect, "lang.label", {}, "aria-label");
  bind(langSelect, "lang.label", {}, "title");
  for (const [code, name] of LANGUAGES.filter(([c]) => isSupported(c))) {
    const opt = el("option", "", name);
    opt.value = code;
    opt.lang = code;
    langSelect.appendChild(opt);
  }
  langSelect.value = currentLang();
  langSelect.addEventListener("change", () => callbacks.onLangChange?.(langSelect.value));

  menu.append(
    menuGroup("action.load", loadItems),
    menuGroup("action.share", [shareItem, playOpt.row, privateOpt.row, downloadItem, shareNote, imageItem]),
    menuGroup("menu.settings", [themeBtn, selectRow("globe", langSelect)]),
  );

  menuBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.hidden) openMenu();
    else closeMenu();
  });

  /**
   * Open the action sheet and move focus to its first row.
   */
  function openMenu() {
    menu.hidden = false;
    menuBtn.setAttribute("aria-expanded", "true");
    hideHint();
    loadItems[0]?.focus?.();
  }

  /**
   * Close the action sheet.
   *
   * Parameters
   * ----------
   * restoreFocus
   *     Whether to move focus back to the menu button.
   */
  function closeMenu(restoreFocus = true) {
    if (menu.hidden) return;
    menu.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
    if (restoreFocus) menuBtn.focus?.();
  }

  // Footer: one thin line with the app, the loaded profile, and a few links.
  const footer = el("footer", "world-foot glass");
  const footApp = el("span", "foot-app", APP_NAME);
  const footWhere = el("span", "foot-where");
  const footLink = (href, key, className = "", external = false) => {
    const a = el("a", `foot-a${className ? " " + className : ""}`);
    a.href = href;
    if (external) {
      a.target = "_blank";
      a.rel = "noopener";
    }
    if (key) bind(a, key);
    return a;
  };
  // On a shared snapshot: a link to the live public profile instead.
  const footLive = footLink("#", "share.live", "foot-live");
  let lastShareAtlas = null;
  const footAuthor = footLink(AUTHOR_URL, "", "foot-author", true);
  footAuthor.rel = "author noopener";
  footAuthor.textContent = `© 2026 ${AUTHOR_NAME}`;
  footer.append(
    footApp,
    footWhere,
    footLink("how.html", "footer.how", "foot-page"),
    footLink("about.html", "footer.about", "foot-page"),
    footLink(DISCLAIMER_URL, "footer.disclaimer", "foot-page"),
    footAuthor,
  );

  // Bottom-center fading hint
  const hintEl = el("div", "hud-hint glass");
  hintEl.setAttribute("role", "status");
  const hintText = el("span");
  bind(hintText, isTouch ? "hint.touch" : "hint.explore");
  hintEl.appendChild(hintText);

  // Panel backdrop & slots
  const backdrop = el("div", "panel-backdrop");
  backdrop.hidden = true;
  backdrop.addEventListener("click", () => closePanel());

  const drawerHost = el("div", "panel-host");
  // Shared timeline control mounts here (src/ui/timeline.js).
  const timelineHost = el("div", "timeline-host");
  root.replaceChildren(menuBtn, resetBtn, menu, footer, hintEl, timelineHost, backdrop, drawerHost);

  // The hint shows on the first visit only, then fades on its own.
  const storage = (() => {
    try {
      return globalThis.localStorage || null;
    } catch {
      return null;
    }
  })();
  let hintTimer = null;
  if (storage?.getItem(HINT_SEEN_KEY)) {
    state.hintHidden = true;
    hintEl.classList.add("is-hidden");
    hintEl.hidden = true;
  } else {
    try {
      storage?.setItem(HINT_SEEN_KEY, "1");
    } catch {
      // Storage may be full or blocked
    }
    hintTimer = setTimeout(() => hideHint(), HINT_MS);
  }

  // ---------- Global dismissal & keyboard ----------
  const onDocClick = (e) => {
    if (!menu.contains(e.target) && !menuBtn.contains(e.target)) closeMenu(false);
  };
  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      if (!menu.hidden) closeMenu();
      else if (state.activePanel) closePanel();
      return;
    }
    const target = e.target;
    const typing = target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || "");
    if ((e.key === "m" || e.key === "M") && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (menu.hidden) openMenu();
      else closeMenu();
      return;
    }
    if ((e.key === "r" || e.key === "R") && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      callbacks.onResetView?.();
    }
  };
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onKeyDown);

  /**
   * Update the footer line, sheet select values, and theme label.
   */
  function updateHud() {
    const snap = state.snapshot;
    if (snap) {
      bind(footWhere, "share.banner", { profile: state.profile || "", date: () => shareDate(snap.sharedAt) });
    } else {
      bind(footWhere, "footer.where", { profile: state.profile || "DoHaiSon" });
    }
    if (snap && state.liveUrl) {
      footLive.href = state.liveUrl;
      if (!footLive.isConnected) footWhere.after(footLive);
    } else {
      footLive.remove();
    }
    // Share options follow the loaded profile.
    const sharesCopy = state.source && state.source !== "sample";
    playOpt.row.hidden = !sharesCopy;
    downloadItem.hidden = !sharesCopy;
    privateOpt.row.hidden = !state.hasPrivate;
    if (state.atlas !== lastShareAtlas) {
      lastShareAtlas = state.atlas;
      privateOpt.box.checked = false;
      showShareNote("");
    }
    langSelect.value = currentLang();
    themeBtn.dataset.mode = state.theme;
    bind(themeLabel, "theme.button", { mode: () => t(`theme.${state.theme}`) });
  }

  /**
   * Fade away the hint after the first interaction or a few seconds.
   */
  function hideHint() {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = null;
    if (state.hintHidden) return;
    state.hintHidden = true;
    hintEl.classList.add("is-hidden");
  }

  /**
   * Build a consistent drawer or modal shell with header and close button.
   *
   * Parameters
   * ----------
   * className
   *     Panel variant class (``drawer``, ``drawer drawer-wide``, or ``modal``).
   * titleKey
   *     Translation key for the panel heading.
   * subtitleKey
   *     Optional translation key for a one-line subtitle.
   *
   * Returns
   * -------
   * Object with ``panel`` and ``body`` container elements.
   */
  function createPanelShell(className, titleKey, subtitleKey = "") {
    const panel = el("section", `${className} glass`);
    panel.setAttribute("role", className.includes("modal") ? "dialog" : "complementary");
    if (className.includes("modal")) panel.setAttribute("aria-modal", "true");
    bind(panel, titleKey, {}, "aria-label");

    const head = el("div", "panel-head");
    const titles = el("div", "panel-titles");
    const heading = el("h2", "panel-title");
    bind(heading, titleKey);
    titles.appendChild(heading);
    if (subtitleKey) {
      const sub = el("p", "panel-subtitle");
      bind(sub, subtitleKey);
      titles.appendChild(sub);
    }

    const closeBtn = el("button", "icon-btn panel-close");
    closeBtn.type = "button";
    bind(closeBtn, "action.close", {}, "aria-label");
    bind(closeBtn, "action.close", {}, "title");
    closeBtn.appendChild(spriteIcon("close", 20));
    closeBtn.addEventListener("click", () => closePanel());

    head.append(titles, closeBtn);
    const body = el("div", "panel-body");
    panel.append(head, body);
    return { panel, body };
  }

  /**
   * Close any open drawer or modal and restore keyboard focus to its trigger.
   */
  function closePanel() {
    state.activePanel = null;
    backdrop.hidden = true;
    drawerHost.replaceChildren();
    if (lastTriggerEl && typeof lastTriggerEl.focus === "function" && lastTriggerEl.isConnected) {
      lastTriggerEl.focus();
    }
    lastTriggerEl = null;
  }

  /**
   * Toggle a named panel open or closed.
   *
   * Parameters
   * ----------
   * name
   *     Panel identifier (``load``, ``inspector``, ``journal``, ``list``, ``compare``).
   * trigger
   *     Element that triggered opening, for focus restoration.
   */
  function togglePanel(name, trigger = null) {
    if (state.activePanel === name) {
      closePanel();
      return;
    }
    if (trigger) lastTriggerEl = trigger;
    state.activePanel = name;
    renderActivePanel();
  }

  /**
   * Open the Load profile drawer on a specific tab.
   *
   * Parameters
   * ----------
   * tab
   *     Tab id (``public``, ``token``, or ``file``).
   * trigger
   *     Optional element that triggered opening.
   */
  function openLoadDrawer(tab = defaultLoadTab, trigger = null) {
    if (trigger) lastTriggerEl = trigger;
    // Public mode needs hosts that the token page's CSP blocks.
    state.activeLoadTab = onTokenPage && tab === "public" ? "token" : tab;
    state.activePanel = "load";
    renderActivePanel();
  }

  /**
   * Open the 2-profile Compare modal.
   *
   * Parameters
   * ----------
   * trigger
   *     Optional element that triggered opening.
   */
  function openCompareModal(trigger = null) {
    if (trigger) lastTriggerEl = trigger;
    state.compareA = state.profile || "DoHaiSon";
    if (state.compareB === state.compareA) {
      state.compareB = SAMPLE_PROFILES.find((p) => p !== state.compareA) || "karpathy";
    }
    state.activePanel = "compare";
    renderActivePanel();
  }

  /**
   * Render the ProfileStats card inside the Read verb tab.
   *
   * Parameters
   * ----------
   * stats
   *     ``atlas.stats`` object produced by ``buildProfileStats``.
   *
   * Returns
   * -------
   * Section element displaying rank, core stats, provenance, and language bar.
   */
  function renderProfileStatsCard(stats) {
    const card = el("section", "stats-card");
    const head = el("div", "stats-head");
    const title = el("h3", "section-subhead");
    bind(title, "stats.heading");
    head.appendChild(title);

    const rankBadge = el("span", "badge rank-badge");
    if (stats?.rank?.available && stats.rank.level) {
      rankBadge.dataset.tone = "accent";
      rankBadge.textContent = `${t("stats.rank_label")} ${stats.rank.level}`;
    } else {
      rankBadge.dataset.tone = "muted";
      bind(rankBadge, "stats.rank_unavailable");
    }
    head.appendChild(rankBadge);
    card.appendChild(head);

    const grid = el("dl", "stats-grid");
    const entries = [
      ["stats.stars", stats?.totalStars],
      ["stats.forks", stats?.totalForks],
      ["stats.followers", stats?.followers],
      ["stats.repos", stats?.publicRepos ?? stats?.repoCount],
      ["stats.commits", stats?.totalCommits],
      ["stats.prs", stats?.totalPRs],
      ["stats.issues", stats?.totalIssues],
      ["stats.streak", stats?.longestStreak],
    ];
    for (const [labelKey, field] of entries) {
      if (!field || field.value === null || field.value === undefined) continue;
      const cell = el("div", "stat-cell");
      const dt = el("dt", "stat-label");
      bind(dt, labelKey);
      const dd = el("dd", "stat-val", formatMetric(field.value));
      cell.append(dt, dd);
      if (field.source && field.source !== "unavailable") {
        const src = el("span", "stat-src", field.complete ? field.source : `${field.source}*`);
        cell.appendChild(src);
      }
      grid.appendChild(cell);
    }
    card.appendChild(grid);

    const hasIncomplete = entries.some(([, field]) => field && field.value !== null && !field.complete);
    if (hasIncomplete) {
      const note = el("p", "muted-note");
      bind(note, "stats.partial_note");
      card.appendChild(note);
    }

    const langTitle = el("h4", "mini-heading");
    bind(langTitle, "stats.languages");
    card.append(langTitle, renderLanguageBar(stats?.topLanguages || []));
    return card;
  }

  /**
   * Render a compact statistics card for a single repository node.
   *
   * Parameters
   * ----------
   * node
   *     Single repository node from ``atlas.nodes``.
   *
   * Returns
   * -------
   * Section element displaying only that repository's own metrics.
   */
  function renderSingleRepoStatsCard(node) {
    const card = el("section", "stats-card");
    const head = el("div", "stats-head");
    const title = el("h3", "section-subhead");
    bind(title, "read.repo_stats_heading");
    head.appendChild(title);

    if (node.isPrivate || node.fork) {
      const badgeRow = el("div", "badge-row");
      if (node.isPrivate) {
        const privBadge = el("span", "badge");
        privBadge.dataset.tone = "muted";
        bind(privBadge, "card.private");
        badgeRow.appendChild(privBadge);
      }
      if (node.fork) {
        const forkBadge = el("span", "badge");
        forkBadge.dataset.tone = "muted";
        bind(forkBadge, "card.fork");
        badgeRow.appendChild(forkBadge);
      }
      head.appendChild(badgeRow);
    }
    card.appendChild(head);

    const grid = el("dl", "stats-grid");
    const sizeText = Number.isFinite(node.size)
      ? (node.size >= 1024 ? `${(node.size / 1024).toFixed(1)} MB` : `${Number.isInteger(node.size) ? node.size : node.size.toFixed(1)} KB`)
      : null;
    const entries = [
      ["card.stat.stars", formatMetric(node.stars ?? 0)],
      ["card.stat.forks", formatMetric(node.forks ?? 0)],
      ["card.stat.commits", typeof node.commitCount === "number" ? formatMetric(node.commitCount) : null],
      ["card.stat.issues", typeof node.openIssues === "number" ? formatMetric(node.openIssues) : null],
      ["card.stat.language", node.language || "—"],
      ["card.stat.size", sizeText],
      ["card.stat.created", node.createdAt ? shortDate(node.createdAt) : null],
      ["card.stat.updated", node.pushedAt ? shortDate(node.pushedAt) : null],
      ["card.stat.license", node.license || null],
    ];
    for (const [labelKey, value] of entries) {
      if (value === null || value === undefined || value === "") continue;
      const cell = el("div", "stat-cell");
      const dt = el("dt", "stat-label");
      bind(dt, labelKey);
      const dd = el("dd", "stat-val", String(value));
      cell.append(dt, dd);
      grid.appendChild(cell);
    }
    card.appendChild(grid);
    return card;
  }

  /**
   * Look up a cluster object by id inside the current atlas.
   *
   * Parameters
   * ----------
   * clusterId
   *     Numeric cluster identifier.
   *
   * Returns
   * -------
   * Matching cluster record or null.
   */
  function findCluster(clusterId) {
    return (state.atlas?.clusters || []).find((c) => Number(c.id) === Number(clusterId)) || null;
  }

  /**
   * Look up a node object by repo name inside the current atlas.
   *
   * Parameters
   * ----------
   * repoName
   *     Repository name string.
   *
   * Returns
   * -------
   * Matching node record or null.
   */
  function findNode(repoName) {
    return (state.atlas?.nodes || []).find((n) => n.repoName === repoName) || null;
  }

  /**
   * Compute display name for a cluster.
   *
   * Parameters
   * ----------
   * cluster
   *     Cluster object.
   *
   * Returns
   * -------
   * Readable label string.
   */
  function clusterLabel(cluster) {
    if (!cluster) return "—";
    return cluster.label || (cluster.keywords || []).slice(0, 3).join(", ") || `${t("clusters.item_title", { id: Number(cluster.id) + 1 })}`;
  }

  /**
   * Render the 3-tab Load profile drawer body.
   *
   * Parameters
   * ----------
   * body
   *     Drawer content element.
   */
  function renderLoadBody(body) {
    // Sample chips
    const sampleWrap = el("div", "sample-strip");
    const sampleLabel = el("p", "mini-heading");
    bind(sampleLabel, "load.samples_label");
    const chipRow = el("div", "chip-row");
    for (const user of SAMPLE_PROFILES) {
      const chip = el("button", "sample-chip");
      chip.type = "button";
      if (state.source === "sample" && state.profile === user) chip.classList.add("is-active");
      chip.textContent = `@${user}`;
      chip.addEventListener("click", () => {
        closePanel();
        callbacks.onLoadProfile?.({ mode: "sample", username: user });
      });
      chipRow.appendChild(chip);
    }
    sampleWrap.append(sampleLabel, chipRow);
    body.appendChild(sampleWrap);

    // Tabs
    const tabList = el("div", "tab-row");
    tabList.setAttribute("role", "tablist");
    const tabs = [
      ["public", "load.tab.public", "globe"],
      ["token", "load.tab.token", "key"],
      ["file", "load.tab.file", "file"],
    ].filter(([id]) => !(onTokenPage && id === "public"));
    for (const [id, key, ic] of tabs) {
      const btn = el("button", "tab-btn");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      const active = state.activeLoadTab === id;
      btn.setAttribute("aria-selected", String(active));
      if (active) btn.classList.add("is-active");
      btn.appendChild(spriteIcon(ic, 15));
      const sp = el("span");
      bind(sp, key);
      btn.appendChild(sp);
      btn.addEventListener("click", () => {
        state.activeLoadTab = id;
        renderActivePanel();
      });
      tabList.appendChild(btn);
    }
    body.appendChild(tabList);

    const panel = el("div", "tab-panel");
    panel.setAttribute("role", "tabpanel");

    if (state.activeLoadTab === "public") {
      const form = el("form", "drawer-form");
      const userLabel = el("label", "field-label");
      const userTitle = el("span");
      bind(userTitle, "load.username_label");
      const userInput = el("input", "text-input");
      userInput.type = "text";
      userInput.required = true;
      userInput.autocomplete = "username";
      userInput.spellcheck = false;
      userInput.value = state.profile || "";
      bind(userInput, "load.username_placeholder", {}, "placeholder");
      userLabel.append(userTitle, userInput);

      const forksRow = el("label", "check-row");
      const forksCheck = el("input");
      forksCheck.type = "checkbox";
      forksCheck.checked = true;
      const forksText = el("span");
      bind(forksText, "load.forks_label");
      forksRow.append(forksCheck, forksText);

      const capNote = el("p", "muted-note");
      bind(capNote, "load.cap_note");

      const rateNote = el("p", "rate-pill");
      if (state.rateLimit && Number.isFinite(state.rateLimit.remaining) && Number.isFinite(state.rateLimit.limit)) {
        bind(rateNote, "load.rate_remaining", {
          remaining: state.rateLimit.remaining,
          limit: state.rateLimit.limit,
        });
      } else {
        bind(rateNote, "load.rate_unknown");
      }

      const submit = el("button", "btn primary");
      submit.type = "submit";
      bind(submit, "load.submit_public");

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const username = userInput.value.trim();
        if (!username) return;
        closePanel();
        callbacks.onLoadProfile?.({
          mode: "public",
          username,
          includeForks: forksCheck.checked,
        });
      });

      form.append(userLabel, forksRow, capNote, rateNote, submit);
      panel.appendChild(form);
    } else if (state.activeLoadTab === "token" && !onTokenPage) {
      const note = el("p", "muted-note");
      bind(note, "load.token_moved");
      const openLink = el("a", "btn primary btn-link");
      openLink.href = "private.html";
      openLink.appendChild(spriteIcon("key", 15));
      const openLabel = el("span");
      bind(openLabel, "load.token_open");
      openLink.appendChild(openLabel);
      const wrap = el("div", "drawer-form");
      wrap.append(note, openLink);
      panel.appendChild(wrap);
    } else if (state.activeLoadTab === "token") {
      const form = el("form", "drawer-form");

      const createLink = el("a", "btn btn-link");
      createLink.href = buildTokenCreationUrl();
      createLink.target = "_blank";
      createLink.rel = "noopener noreferrer";
      createLink.appendChild(spriteIcon("key", 15));
      const linkLabel = el("span");
      bind(linkLabel, "load.token_create");
      createLink.append(linkLabel, spriteIcon("external", 14));
      const allReposNote = el("p", "muted-note");
      bind(allReposNote, "load.token_all_repos");

      const tokLabel = el("label", "field-label");
      const tokTitle = el("span");
      bind(tokTitle, "load.token_label");
      const tokInput = el("input", "text-input");
      tokInput.type = "password";
      tokInput.required = !hasToken();
      tokInput.autocomplete = "off";
      tokInput.spellcheck = false;
      bind(tokInput, "load.token_placeholder", {}, "placeholder");
      tokLabel.append(tokTitle, tokInput);

      const forksRow = el("label", "check-row");
      const forksCheck = el("input");
      forksCheck.type = "checkbox";
      forksCheck.checked = true;
      const forksText = el("span");
      bind(forksText, "load.forks_label");
      forksRow.append(forksCheck, forksText);

      const memNote = el("p", "muted-note");
      bind(memNote, "load.token_note");
      const orgNote = el("p", "muted-note");
      bind(orgNote, "load.org_note");

      const submit = el("button", "btn primary");
      submit.type = "submit";
      bind(submit, "load.submit_token");

      const forgetBtn = el("button", "btn");
      forgetBtn.type = "button";
      forgetBtn.disabled = !hasToken();
      bind(forgetBtn, "load.token_forget");
      forgetBtn.addEventListener("click", () => {
        forgetToken();
        tokInput.value = "";
        tokInput.required = true;
        forgetBtn.disabled = true;
      });

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const typed = tokInput.value.trim();
        tokInput.value = "";
        if (typed) holdToken(typed);
        if (!hasToken()) return;
        closePanel();
        // The token stays in token-memory.js; the request carries none.
        callbacks.onLoadProfile?.({ mode: "token", includeForks: forksCheck.checked });
      });

      form.append(createLink, allReposNote, tokLabel, forksRow, memNote, orgNote, submit, forgetBtn);
      panel.appendChild(form);
    } else {
      let parsedFileData = null;
      const form = el("form", "drawer-form");

      const dropzone = el("label", "dropzone");
      const fileInput = el("input", "visually-hidden");
      fileInput.type = "file";
      fileInput.accept = ".json,application/json";
      const dropIcon = spriteIcon("file", 24);
      const dropText = el("span", "dropzone-text");
      bind(dropText, "load.file_drop");
      dropzone.append(fileInput, dropIcon, dropText);

      const validationBox = el("div", "validation-box");
      validationBox.hidden = true;

      const forksRow = el("label", "check-row");
      const forksCheck = el("input");
      forksCheck.type = "checkbox";
      forksCheck.checked = true;
      const forksText = el("span");
      bind(forksText, "load.forks_label");
      forksRow.append(forksCheck, forksText);

      const submit = el("button", "btn primary");
      submit.type = "submit";
      submit.disabled = true;
      bind(submit, "load.submit_file");

      const inspectFile = async (file) => {
        if (!file) return;
        validationBox.hidden = true;
        validationBox.replaceChildren();
        parsedFileData = null;
        submit.disabled = true;

        const check = readProfileFile(await file.text());
        if (!check.ok) {
          const msg = el("p", "validation-title", t("load.file_invalid"));
          const ul = el("ul", "validation-list");
          for (const errLine of check.errors) ul.appendChild(el("li", "", errLine));
          validationBox.append(msg, ul);
          validationBox.hidden = false;
          return;
        }
        if (check.warnings.length) {
          validationBox.append(el("p", "muted-note", check.warnings.join(" ")));
          validationBox.hidden = false;
        }

        parsedFileData = check.data;
        bind(dropText, "load.file_selected", { name: file.name });
        submit.disabled = false;
      };

      fileInput.addEventListener("change", () => void inspectFile(fileInput.files?.[0]));
      dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.classList.add("is-dragover");
      });
      dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
      dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.classList.remove("is-dragover");
        void inspectFile(e.dataTransfer?.files?.[0]);
      });

      const exportBox = el("div", "export-box");
      const exportHead = el("div", "export-head");
      const exportTitle = el("p", "mini-heading");
      bind(exportTitle, "load.export_title");
      const copyBtn = makeCopyButton(EXPORT_CMD, "load.export_copy", "load.export_copied");
      exportHead.append(exportTitle, copyBtn);
      const cmdLines = EXPORT_CMD.split("\n").map((line) => el("code", "export-cmd", line));
      const ghNote = el("p", "muted-note");
      bind(ghNote, "load.export_note");
      exportBox.append(exportHead, ...cmdLines, ghNote);

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!parsedFileData) return;
        closePanel();
        callbacks.onLoadProfile?.({
          mode: "file",
          fileData: parsedFileData,
          includeForks: forksCheck.checked,
        });
      });

      form.append(dropzone, validationBox, forksRow, submit, exportBox);
      panel.appendChild(form);
    }

    body.appendChild(panel);
  }

  /**
   * Render the 5-verb inspector drawer body (Read, Follow, Compare, Regroup, Journal).
   *
   * Parameters
   * ----------
   * body
   *     Drawer content element.
   */
  function renderInspectorBody(body) {
    const tabList = el("div", "tab-row verb-tabs");
    tabList.setAttribute("role", "tablist");
    const icons = { read: "book", follow: "move", compare: "compare", regroup: "layers", journal: "journal" };
    for (const verb of VERBS) {
      const btn = el("button", "tab-btn");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      const active = state.activeVerb === verb;
      btn.setAttribute("aria-selected", String(active));
      if (active) btn.classList.add("is-active");
      btn.appendChild(spriteIcon(icons[verb], 14));
      const sp = el("span");
      bind(sp, `verb.${verb}`);
      btn.appendChild(sp);
      btn.addEventListener("click", () => {
        state.activeVerb = verb;
        renderActivePanel();
      });
      tabList.appendChild(btn);
    }
    body.appendChild(tabList);

    const panel = el("div", "tab-panel");
    panel.setAttribute("role", "tabpanel");

    const node = state.selectedRepo ? findNode(state.selectedRepo) : null;
    const cluster = node ? findCluster(node.clusterId) : null;

    if (state.activeVerb === "read") {
      if (node) {
        const repoCard = el("section", "evidence-card");
        const repoTitle = el("h3", "evidence-title", node.repoName);
        repoCard.appendChild(repoTitle);

        const badgeRow = el("div", "badge-row");
        const areaName = areaNameOf(state.answers, node.repoName);
        if (areaName || cluster) {
          const gBadge = el("span", "badge");
          gBadge.dataset.tone = "accent";
          bind(gBadge, "read.area_label", { name: areaName || clusterLabel(cluster) });
          badgeRow.appendChild(gBadge);
        }
        if (node.typeLabel) {
          const kBadge = el("span", "badge");
          kBadge.dataset.tone = "region";
          bind(kBadge, "read.kind_label", { kind: node.typeLabel });
          badgeRow.appendChild(kBadge);
        }
        if (node.isUncertain) {
          const uBadge = el("span", "badge");
          uBadge.dataset.tone = "partial";
          bind(uBadge, "read.uncertain");
          badgeRow.appendChild(uBadge);
        }
        if (cluster?.isDormant || node.archived) {
          const dBadge = el("span", "badge");
          dBadge.dataset.tone = "muted";
          bind(dBadge, "read.dormant");
          badgeRow.appendChild(dBadge);
        }
        repoCard.appendChild(badgeRow);

        if (node.description) {
          repoCard.appendChild(el("p", "evidence-desc", node.description));
        }

        if (Array.isArray(node.typeEvidence) && node.typeEvidence.length > 0) {
          const h = el("h4", "mini-heading");
          bind(h, "read.evidence_heading");
          const ul = el("ul", "plain-list");
          for (const ev of node.typeEvidence) ul.appendChild(el("li", "", ev));
          repoCard.append(h, ul);
        }

        if (Array.isArray(node.topTerms) && node.topTerms.length > 0) {
          const h = el("h4", "mini-heading");
          bind(h, "read.terms_heading");
          const pills = el("ul", "pill-list");
          for (const term of node.topTerms.slice(0, 8)) pills.appendChild(el("li", "keyword-pill", term));
          repoCard.append(h, pills);
        }

        if (Array.isArray(node.dependencies) && node.dependencies.length > 0) {
          const h = el("h4", "mini-heading");
          bind(h, "read.deps_heading");
          const pills = el("ul", "pill-list");
          for (const dep of node.dependencies.slice(0, 10)) pills.appendChild(el("li", "repo-pill", dep));
          repoCard.append(h, pills);
        }

        const rHead = el("h4", "mini-heading");
        bind(rHead, "read.readme_heading");
        const readme = node.readmeExcerpt
          ? el("p", "readme-excerpt", node.readmeExcerpt)
          : (() => {
            const p = el("p", "muted-note");
            bind(p, "read.no_readme");
            return p;
          })();
        repoCard.append(rHead, readme);

        if (typeof node.htmlUrl === "string" && /^https:\/\/github\.com\//.test(node.htmlUrl)) {
          const link = el("a", "btn btn-sm");
          link.href = node.htmlUrl;
          link.target = "_blank";
          link.rel = "noopener";
          const sp = el("span");
          bind(sp, "read.open_github");
          link.append(sp, spriteIcon("external", 14));
          repoCard.appendChild(link);
        }

        panel.appendChild(repoCard);
        panel.appendChild(renderSingleRepoStatsCard(node));
      } else {
        const empty = el("p", "muted-note");
        bind(empty, "read.empty");
        panel.appendChild(empty);
        if (state.atlas?.stats) {
          panel.appendChild(renderProfileStatsCard(state.atlas.stats));
        }
      }

      // Details disclosure is the sole place on / for technical method notes
      const details = el("details", "details-box");
      const summary = el("summary", "details-summary");
      bind(summary, "read.details_heading");
      const methodP = el("p", "muted-note");
      bind(methodP, "read.method_label", {
        method: () => t(state.atlas?.usedEmbeddings ? "read.method_semantic" : "read.method_keywords"),
      });
      details.append(summary, methodP);
      if (state.atlas?.embeddingModel) {
        const modelP = el("p", "muted-note mono-note");
        bind(modelP, "read.model_label", { model: state.atlas.embeddingModel });
        details.appendChild(modelP);
      }
      const discP = el("p", "muted-note");
      bind(discP, "read.disclaimer");
      details.appendChild(discP);
      panel.appendChild(details);
    } else if (state.activeVerb === "follow") {
      const h = el("h3", "section-subhead");
      bind(h, "follow.heading");
      panel.appendChild(h);
      if (!node || !state.atlas) {
        const empty = el("p", "muted-note");
        bind(empty, "follow.empty");
        panel.appendChild(empty);
      } else {
        const related = callbacks.getRelatedRepos?.(state.atlas, node.repoName, 6) || [];
        const list = el("ul", "related-list");
        for (const rel of related) {
          const li = el("li", "related-item");
          const info = el("div", "related-meta");
          info.appendChild(el("strong", "related-name", rel.repoName));
          const statsLine = el("span", "muted-note");
          const simText = t("follow.similarity", { pct: toPct(rel.similarity || 0) });
          const depsText = (rel.sharedDeps || []).length > 0 ? ` · ${t("follow.shared_deps", { n: rel.sharedDeps.length })}` : "";
          statsLine.textContent = simText + depsText;
          info.appendChild(statsLine);

          const goBtn = el("button", "btn btn-sm primary");
          goBtn.type = "button";
          bind(goBtn, "follow.go_btn");
          goBtn.addEventListener("click", () => callbacks.onFollowRepo?.(node.repoName, rel.repoName, related));
          li.append(info, goBtn);
          list.appendChild(li);
        }
        panel.appendChild(list);
      }
    } else if (state.activeVerb === "compare") {
      const h = el("h3", "section-subhead");
      bind(h, "compare.heading");
      panel.appendChild(h);

      const nodes = state.atlas?.nodes || [];
      if (node && nodes.length >= 2) {
        if (!state.compareRepoB || state.compareRepoB === node.repoName) {
          state.compareRepoB = nodes.find((n) => n.repoName !== node.repoName)?.repoName || "";
        }
        const pickLabel = el("label", "field-label");
        const pickTitle = el("span");
        bind(pickTitle, "compare.pick_second");
        const sel = el("select", "text-input");
        for (const cand of nodes) {
          if (cand.repoName === node.repoName) continue;
          const opt = el("option", "", cand.repoName);
          opt.value = cand.repoName;
          sel.appendChild(opt);
        }
        sel.value = state.compareRepoB;
        sel.addEventListener("change", () => {
          state.compareRepoB = sel.value;
          renderActivePanel();
        });
        pickLabel.append(pickTitle, sel);
        panel.appendChild(pickLabel);

        const cmp = callbacks.compareTwoRepos?.(state.atlas, node.repoName, state.compareRepoB);
        if (cmp) {
          const scoreP = el("p", "compare-score");
          bind(scoreP, "compare.similarity", { pct: toPct(cmp.similarity || 0) });
          panel.appendChild(scoreP);

          const side = el("div", "compare-grid");
          for (const sideNode of [node, findNode(state.compareRepoB)].filter(Boolean)) {
            const box = el("div", "compare-box");
            box.appendChild(el("strong", "compare-name", sideNode.repoName));
            box.appendChild(el("p", "muted-note", [sideNode.language || "—", sideNode.typeLabel || "—", shortDate(sideNode.pushedAt)].filter(Boolean).join(" · ")));
            side.appendChild(box);
          }
          panel.appendChild(side);

          const addShared = (key, items) => {
            const sh = el("h4", "mini-heading");
            bind(sh, key);
            panel.appendChild(sh);
            if (Array.isArray(items) && items.length > 0) {
              const ul = el("ul", "pill-list");
              for (const item of items.slice(0, 12)) ul.appendChild(el("li", "keyword-pill", item));
              panel.appendChild(ul);
            } else {
              const none = el("p", "muted-note");
              bind(none, "compare.none");
              panel.appendChild(none);
            }
          };
          addShared("compare.shared_words", cmp.sharedTerms || cmp.sharedKeywords || []);
          addShared("compare.shared_deps", cmp.sharedDeps || []);
        }
      } else {
        const empty = el("p", "muted-note");
        bind(empty, "read.empty");
        panel.appendChild(empty);
      }

      const profBtn = el("button", "btn btn-sm");
      profBtn.type = "button";
      profBtn.appendChild(spriteIcon("compare", 14));
      const profSpan = el("span");
      bind(profSpan, "action.compare_profiles");
      profBtn.appendChild(profSpan);
      profBtn.addEventListener("click", (e) => openCompareModal(e.currentTarget));
      panel.appendChild(profBtn);
    } else if (state.activeVerb === "regroup") {
      const h = el("h3", "section-subhead");
      bind(h, "regroup.heading");
      const note = el("p", "muted-note");
      bind(note, "regroup.local_note");
      panel.append(h, note);

      const clusters = state.atlas?.clusters || [];
      if (cluster) {
        const renForm = el("form", "drawer-form");
        const rLabel = el("label", "field-label");
        const rTitle = el("span");
        bind(rTitle, "regroup.rename_label");
        const rInput = el("input", "text-input");
        rInput.type = "text";
        rInput.value = clusterLabel(cluster);
        rLabel.append(rTitle, rInput);
        const rBtn = el("button", "btn btn-sm primary");
        rBtn.type = "submit";
        bind(rBtn, "regroup.rename_btn");
        renForm.addEventListener("submit", (e) => {
          e.preventDefault();
          const val = rInput.value.trim();
          if (val) callbacks.onRenameCluster?.(cluster.id, val);
        });
        renForm.append(rLabel, rBtn);
        panel.appendChild(renForm);
      }

      if (node && clusters.length > 1) {
        const moveForm = el("form", "drawer-form");
        const mLabel = el("label", "field-label");
        const mTitle = el("span");
        bind(mTitle, "regroup.move_label");
        const mSel = el("select", "text-input");
        for (const c of clusters) {
          const opt = el("option", "", clusterLabel(c));
          opt.value = String(c.id);
          if (Number(c.id) === Number(node.clusterId)) opt.selected = true;
          mSel.appendChild(opt);
        }
        mLabel.append(mTitle, mSel);
        const mBtn = el("button", "btn btn-sm");
        mBtn.type = "submit";
        bind(mBtn, "regroup.move_btn");
        moveForm.addEventListener("submit", (e) => {
          e.preventDefault();
          callbacks.onMoveRepo?.(node.repoName, Number(mSel.value));
        });
        moveForm.append(mLabel, mBtn);
        panel.appendChild(moveForm);
      }

      const actRow = el("div", "btn-row");
      const undoBtn = el("button", "btn btn-sm");
      undoBtn.type = "button";
      undoBtn.appendChild(spriteIcon("undo", 14));
      const undoSp = el("span");
      bind(undoSp, "regroup.undo");
      undoBtn.appendChild(undoSp);
      undoBtn.addEventListener("click", () => callbacks.onUndoRegroup?.());

      const resetBtn = el("button", "btn btn-sm");
      resetBtn.type = "button";
      resetBtn.appendChild(spriteIcon("reset", 14));
      const resetSp = el("span");
      bind(resetSp, "regroup.reset");
      resetBtn.appendChild(resetSp);
      resetBtn.addEventListener("click", () => callbacks.onResetRegroups?.());

      actRow.append(undoBtn, resetBtn);
      panel.appendChild(actRow);
    } else {
      renderJournalFormAndNotes(panel, node ? node.repoName : "", node ? "repo" : "profile");
    }

    body.appendChild(panel);
  }

  /**
   * Append a quick note form and saved notes list to a container.
   *
   * Parameters
   * ----------
   * container
   *     Target element.
   * targetId
   *     Default repo or profile identifier for new notes.
   * targetType
   *     Target kind (``repo`` or ``profile``).
   */
  function renderJournalFormAndNotes(container, targetId = "", targetType = "repo") {
    const form = el("form", "drawer-form");
    const label = el("label", "field-label");
    const title = el("span");
    bind(title, "journal.note_label");
    const textarea = el("textarea", "text-input note-area");
    textarea.rows = 3;
    textarea.required = true;
    bind(textarea, "journal.note_placeholder", {}, "placeholder");
    label.append(title, textarea);

    const saveBtn = el("button", "btn btn-sm primary");
    saveBtn.type = "submit";
    bind(saveBtn, "journal.save_btn");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const textVal = textarea.value.trim();
      if (!textVal) return;
      textarea.value = "";
      const labelTarget = targetId || state.profile;
      const nodeObj = targetType === "repo" && labelTarget ? findNode(labelTarget) : null;
      callbacks.onAddNote?.({
        kind: "note",
        title: labelTarget,
        note: textVal,
        repoNames: targetType === "repo" && labelTarget ? [labelTarget] : [],
        clusterIds: nodeObj && nodeObj.clusterId !== undefined ? [nodeObj.clusterId] : [],
      });
    });
    form.append(label, saveBtn);
    container.appendChild(form);

    const savedHead = el("h4", "mini-heading");
    bind(savedHead, "journal.saved_heading");
    container.appendChild(savedHead);

    if (!Array.isArray(state.journal) || state.journal.length === 0) {
      const empty = el("p", "muted-note");
      bind(empty, "journal.empty_notes");
      container.appendChild(empty);
      return;
    }

    const list = el("ul", "note-list");
    for (const entry of state.journal) {
      const li = el("li", "note-card");
      const meta = el("div", "note-meta");
      const tagText = (Array.isArray(entry.repoNames) && entry.repoNames[0]) || entry.title || entry.targetId || state.profile;
      meta.appendChild(el("span", "repo-pill", tagText));
      if (entry.createdAt) meta.appendChild(el("span", "muted-note", shortDate(entry.createdAt)));
      const delBtn = el("button", "icon-btn note-del");
      delBtn.type = "button";
      bind(delBtn, "journal.delete", {}, "aria-label");
      delBtn.appendChild(spriteIcon("trash", 15));
      delBtn.addEventListener("click", () => callbacks.onRemoveNote?.(entry.id));
      meta.appendChild(delBtn);

      const textP = el("p", "note-text", entry.note || entry.text || "");
      li.append(meta, textP);
      list.appendChild(li);
    }
    container.appendChild(list);
  }

  /**
   * Render the Journal and Missions drawer body.
   *
   * Parameters
   * ----------
   * body
   *     Drawer content element.
   */
  function renderJournalBody(body) {
    const mHead = el("h3", "section-subhead");
    bind(mHead, "journal.missions_heading");
    body.appendChild(mHead);

    const mList = el("ul", "mission-list");
    for (const mission of state.missions || []) {
      const done = state.completedMissions.has(mission.id) || Boolean(mission.done);
      const li = el("li", done ? "mission-item is-done" : "mission-item");
      const statusIcon = spriteIcon(done ? "check" : "compass", 16);
      const info = el("div", "mission-meta");
      info.appendChild(el("span", "mission-title", mission.title || mission.id));
      if (mission.description) info.appendChild(el("span", "muted-note", mission.description));

      const goBtn = el("button", done ? "btn btn-sm" : "btn btn-sm primary");
      goBtn.type = "button";
      bind(goBtn, done ? "journal.done" : "journal.go");
      goBtn.addEventListener("click", () => callbacks.onGoMission?.(mission));

      li.append(statusIcon, info, goBtn);
      mList.appendChild(li);
    }
    body.appendChild(mList);

    renderJournalFormAndNotes(body, state.selectedRepo || state.profile, state.selectedRepo ? "repo" : "profile");
  }

  /**
   * Render the keyboard-friendly List view drawer body with live search.
   *
   * Parameters
   * ----------
   * body
   *     Drawer content element.
   */
  function renderListBody(body) {
    const searchWrap = el("label", "search-box");
    searchWrap.appendChild(spriteIcon("search", 16));
    const searchInput = el("input", "search-input");
    searchInput.type = "search";
    searchInput.value = state.searchQuery;
    bind(searchInput, "action.search_placeholder", {}, "placeholder");
    bind(searchInput, "action.search_placeholder", {}, "aria-label");
    searchInput.addEventListener("input", () => {
      state.searchQuery = searchInput.value;
      callbacks.onSearch?.(state.searchQuery);
      renderListResults(resultsWrap);
    });
    searchWrap.appendChild(searchInput);

    const resultsWrap = el("div", "list-results");
    body.append(searchWrap, resultsWrap);
    renderListResults(resultsWrap);
  }

  /**
   * Fill the filtered repository groups inside List view.
   *
   * Parameters
   * ----------
   * container
   *     Target results element.
   */
  function renderListResults(container) {
    const q = state.searchQuery.trim().toLowerCase();
    const clusters = state.atlas?.clusters || [];
    const nodes = state.atlas?.nodes || [];
    const filtered = q
      ? nodes.filter((n) => {
        const c = findCluster(n.clusterId);
        const hay = [
          n.repoName,
          n.description,
          n.language,
          n.typeLabel,
          ...(n.topTerms || []),
          c ? clusterLabel(c) : "",
        ].join(" ").toLowerCase();
        return hay.includes(q);
      })
      : nodes;

    const countP = el("p", "muted-note");
    bind(countP, "list.count", { repos: filtered.length, groups: clusters.length });

    if (filtered.length === 0) {
      const empty = el("p", "muted-note");
      bind(empty, "list.empty");
      container.replaceChildren(countP, empty);
      return;
    }

    const frag = document.createDocumentFragment();
    frag.appendChild(countP);

    const byCluster = new Map();
    for (const n of filtered) {
      const cid = n.clusterId;
      if (!byCluster.has(cid)) byCluster.set(cid, []);
      byCluster.get(cid).push(n);
    }

    for (const [cid, items] of byCluster.entries()) {
      const c = findCluster(cid);
      const sec = el("section", "list-group");
      const h = el("h3", "list-group-title", c ? clusterLabel(c) : `${t("clusters.item_title", { id: Number(cid) + 1 })}`);
      sec.appendChild(h);

      const ul = el("ul", "list-repo-ul");
      for (const n of items) {
        const li = el("li", "list-repo-row");
        const meta = el("div", "list-repo-meta");
        meta.appendChild(el("strong", "", n.repoName));
        const sub = [n.language, n.typeLabel, typeof n.stars === "number" ? `★ ${n.stars}` : ""].filter(Boolean).join(" · ");
        if (sub) meta.appendChild(el("span", "muted-note", sub));

        const inspectBtn = el("button", "btn btn-sm");
        inspectBtn.type = "button";
        bind(inspectBtn, "list.inspect");
        inspectBtn.addEventListener("click", () => callbacks.onSelectFromList?.(n.repoName));
        li.append(meta, inspectBtn);
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      frag.appendChild(sec);
    }

    container.replaceChildren(frag);
  }

  /**
   * Render the 2-profile Compare modal body.
   *
   * Parameters
   * ----------
   * body
   *     Modal content element.
   */
  function renderCompareModalBody(body) {
    const form = el("form", "compare-modal-form");
    const row = el("div", "compare-inputs");

    const mkField = (key, initial) => {
      const label = el("label", "field-label");
      const sp = el("span");
      bind(sp, key);
      const inp = el("input", "text-input");
      inp.type = "text";
      inp.required = true;
      inp.value = initial;
      inp.setAttribute("list", "atlas-sample-profiles");
      label.append(sp, inp);
      return { label, inp };
    };

    const datalist = el("datalist");
    datalist.id = "atlas-sample-profiles";
    for (const p of SAMPLE_PROFILES) {
      const opt = el("option");
      opt.value = p;
      datalist.appendChild(opt);
    }

    const fieldA = mkField("pcompare.profile_a", state.compareA);
    const fieldB = mkField("pcompare.profile_b", state.compareB);
    row.append(fieldA.label, fieldB.label, datalist);

    const runBtn = el("button", "btn primary");
    runBtn.type = "submit";
    bind(runBtn, "pcompare.run");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      state.compareA = fieldA.inp.value.trim();
      state.compareB = fieldB.inp.value.trim();
      if (!state.compareA || !state.compareB) return;
      callbacks.onCompareProfiles?.(state.compareA, state.compareB);
    });

    form.append(row, runBtn);
    body.appendChild(form);

    if (state.comparisonLoading) {
      const p = el("p", "muted-note");
      bind(p, "pcompare.loading");
      body.appendChild(p);
      return;
    }

    if (state.comparisonError) {
      const p = el("p", "validation-title", state.comparisonError);
      body.appendChild(p);
      return;
    }

    const res = state.comparisonResult;
    if (!res) return;

    body.appendChild(el("p", "compare-score", res.summary));

    const sharedHead = el("h3", "section-subhead");
    bind(sharedHead, "pcompare.shared");
    body.appendChild(sharedHead);

    if (res.sharedMatches.length === 0) {
      const none = el("p", "muted-note");
      bind(none, "pcompare.no_shared");
      body.appendChild(none);
    } else {
      const ul = el("ul", "related-list");
      for (const m of res.sharedMatches) {
        const li = el("li", "related-item");
        const meta = el("div", "related-meta");
        meta.appendChild(el("strong", "", `${m.clusterALabel} ↔ ${m.clusterBLabel}`));
        meta.appendChild(el("span", "muted-note", `${toPct(m.similarity)}% · ${m.sharedKeywords.join(", ")}`));
        li.appendChild(meta);
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }

    const cols = el("div", "compare-grid");
    const addUnique = (key, user, list) => {
      const box = el("div", "compare-box");
      const h = el("h4", "mini-heading");
      bind(h, key, { user });
      box.appendChild(h);
      const ul = el("ul", "plain-list");
      for (const c of list || []) ul.appendChild(el("li", "", clusterLabel(c)));
      box.appendChild(ul);
      cols.appendChild(box);
    };
    addUnique("pcompare.unique_a", res.userA, res.uniqueToA);
    addUnique("pcompare.unique_b", res.userB, res.uniqueToB);
    body.appendChild(cols);
  }

  /**
   * Render the scrollable Group Analysis drawer body for the selected area.
   *
   * Parameters
   * ----------
   * body
   *     Drawer content element.
   */
  function renderAreaBody(body) {
    const data = state.selectedArea
      ? cardData({ id: state.selectedArea, kind: "area" }, state.atlas, state.answers)
      : null;
    if (!data) {
      const empty = el("p", "muted-note");
      bind(empty, "read.empty");
      body.appendChild(empty);
      return;
    }

    const analysis = data.analysis || {};
    const summaryCard = el("section", "evidence-card");
    summaryCard.appendChild(el("h3", "evidence-title", data.title));

    const badgeRow = el("div", "badge-row");
    const methodBadge = el("span", "badge");
    methodBadge.dataset.tone = "accent";
    bind(methodBadge, "card.method", { method: methodLabel(analysis.method) });
    badgeRow.appendChild(methodBadge);
    if (analysis.confidence !== null && analysis.confidence !== undefined) {
      const confBadge = el("span", "badge");
      confBadge.dataset.tone = analysis.confidence >= 0.5 ? "ok" : "muted";
      bind(confBadge, "card.confidence", { pct: toPct(analysis.confidence) });
      badgeRow.appendChild(confBadge);
    }
    if (data.count !== null && data.count !== undefined) {
      const countBadge = el("span", "badge");
      bind(countBadge, "card.repos", { n: data.count });
      badgeRow.appendChild(countBadge);
    }
    summaryCard.appendChild(badgeRow);

    if (data.description) {
      summaryCard.appendChild(el("p", "evidence-desc", data.description));
    }

    if (Array.isArray(analysis.keywords) && analysis.keywords.length > 0) {
      const kwHead = el("h4", "mini-heading");
      bind(kwHead, "card.keywords");
      const kwList = el("ul", "pill-list");
      for (const kw of analysis.keywords) {
        kwList.appendChild(el("li", "keyword-pill", kw));
      }
      summaryCard.append(kwHead, kwList);
    }

    if (Array.isArray(analysis.typeBreakdown) && analysis.typeBreakdown.length > 0) {
      const kindHead = el("h4", "mini-heading");
      bind(kindHead, "card.kinds");
      const kindList = el("ul", "pill-list");
      for (const item of analysis.typeBreakdown) {
        kindList.appendChild(el("li", "repo-pill", `${item.typeId}: ${item.count}`));
      }
      summaryCard.append(kindHead, kindList);
    }

    if (Array.isArray(analysis.bridges) && analysis.bridges.length > 0) {
      const brHead = el("h4", "mini-heading");
      bind(brHead, "card.bridges");
      const brList = el("ul", "pill-list");
      for (const name of analysis.bridges) {
        const li = el("li");
        const btn = el("button", "repo-pill bridge-pill", name);
        btn.type = "button";
        btn.addEventListener("click", () => callbacks.onSelectFromList?.(name));
        li.appendChild(btn);
        brList.appendChild(li);
      }
      summaryCard.append(brHead, brList);
    }

    body.appendChild(summaryCard);

    if (data.stats) {
      const statsCard = el("section", "stats-card");
      const grid = el("dl", "stats-grid");
      const formatSize = (kb) => {
        if (!Number.isFinite(kb)) return "—";
        if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
        return Number.isInteger(kb) ? `${kb} KB` : `${kb.toFixed(1)} KB`;
      };
      const statEntries = [
        ["card.stat.repos", formatMetric(data.stats.repos)],
        ["card.stat.stars", formatMetric(data.stats.stars)],
        ["card.stat.forks", formatMetric(data.stats.forks)],
        data.stats.commits !== null ? ["card.stat.commits", formatMetric(data.stats.commits)] : null,
        ["card.stat.active", formatMetric(data.stats.activeCount)],
        ["card.stat.size", formatSize(data.stats.sizeKb)],
      ].filter(Boolean);
      for (const [labelKey, val] of statEntries) {
        const cell = el("div", "stat-cell");
        const dt = el("dt", "stat-label");
        bind(dt, labelKey);
        const dd = el("dd", "stat-val", val);
        cell.append(dt, dd);
        grid.appendChild(cell);
      }
      statsCard.appendChild(grid);
      if (Array.isArray(data.stats.topLanguages) && data.stats.topLanguages.length > 0) {
        const lHead = el("h4", "mini-heading");
        bind(lHead, "card.stat.languages");
        statsCard.append(lHead, el("p", "muted-note", data.stats.topLanguages.join(", ")));
      }
      body.appendChild(statsCard);
    }

    const timeline = Array.isArray(analysis.timeline) ? analysis.timeline : [];
    if (timeline.length > 0) {
      const tlHead = el("h3", "section-subhead");
      bind(tlHead, "card.timeline");
      const tlList = el("ul", "area-timeline-list");
      for (const entry of timeline) {
        const li = el("li", "area-timeline-item");
        const meta = el("div", "area-timeline-meta");
        meta.appendChild(el("span", "tl-date", entry.created || "—"));
        const nameBtn = el("button", "area-timeline-repo", entry.repo);
        nameBtn.type = "button";
        nameBtn.addEventListener("click", () => callbacks.onSelectFromList?.(entry.repo));
        meta.appendChild(nameBtn);
        const details = [
          entry.language || "",
          `★ ${entry.stars ?? 0}`,
          entry.forks ? `⑂ ${entry.forks}` : "",
          entry.pushed ? `↻ ${entry.pushed}` : "",
          entry.dormant ? t("read.dormant") : "",
          entry.isFork ? t("card.fork") : "",
        ].filter(Boolean).join(" · ");
        if (details) meta.appendChild(el("span", "muted-note", details));
        li.appendChild(meta);
        tlList.appendChild(li);
      }
      body.append(tlHead, tlList);
    }
  }

  /**
   * Render whichever drawer or modal is currently active.
   */
  function renderActivePanel() {
    if (!state.activePanel) {
      backdrop.hidden = true;
      drawerHost.replaceChildren();
      return;
    }

    backdrop.hidden = false;
    let shell;
    if (state.activePanel === "load") {
      shell = createPanelShell("drawer", "load.title", "load.subtitle");
      renderLoadBody(shell.body);
    } else if (state.activePanel === "inspector") {
      shell = createPanelShell("drawer", "drawer.verbs_label");
      renderInspectorBody(shell.body);
    } else if (state.activePanel === "area") {
      shell = createPanelShell("drawer drawer-wide", "card.analysis");
      renderAreaBody(shell.body);
    } else if (state.activePanel === "journal") {
      shell = createPanelShell("drawer", "action.journal");
      renderJournalBody(shell.body);
    } else if (state.activePanel === "list") {
      shell = createPanelShell("drawer drawer-wide", "list.title", "list.subtitle");
      renderListBody(shell.body);
    } else if (state.activePanel === "compare") {
      shell = createPanelShell("modal", "pcompare.title");
      renderCompareModalBody(shell.body);
    } else if (state.activePanel === "legend") {
      shell = createPanelShell("drawer", "action.legend");
      renderLegend(shell.body);
    }

    if (shell) {
      drawerHost.replaceChildren(shell.panel);
      const firstFocus = shell.panel.querySelector("button, input, select, textarea, a");
      if (firstFocus && typeof firstFocus.focus === "function") {
        firstFocus.focus({ preventScroll: true });
      }
    }
  }

  /**
   * Update overlay state and refresh only affected DOM nodes.
   *
   * Parameters
   * ----------
   * patch
   *     Partial state object to merge into overlay state.
   */
  function update(patch = {}) {
    Object.assign(state, patch);
    updateHud();
    if (state.activePanel) renderActivePanel();
  }

  /**
   * Select a repository and open the 5-verb inspector drawer on the Read tab.
   *
   * Parameters
   * ----------
   * repoName
   *     Repository name to inspect.
   * verb
   *     Initial verb tab (defaults to ``read``).
   */
  function openRepo(repoName, verb = "read") {
    state.selectedRepo = repoName;
    state.activeVerb = verb;
    state.activePanel = "inspector";
    hideHint();
    renderActivePanel();
  }

  /**
   * Select an area and open the scrollable Group Analysis drawer.
   *
   * Parameters
   * ----------
   * areaId
   *     Area identifier to inspect.
   */
  function openArea(areaId) {
    state.selectedArea = areaId;
    state.activePanel = "area";
    hideHint();
    renderActivePanel();
  }

  /**
   * Update profile comparison modal state and re-render if visible.
   *
   * Parameters
   * ----------
   * patch
   *     Object containing ``loading``, ``result``, ``error``, ``compareA``, or ``compareB``.
   */
  function setComparison(patch = {}) {
    if ("loading" in patch) state.comparisonLoading = Boolean(patch.loading);
    if ("result" in patch) state.comparisonResult = patch.result;
    if ("error" in patch) state.comparisonError = patch.error;
    if ("compareA" in patch) state.compareA = patch.compareA;
    if ("compareB" in patch) state.compareB = patch.compareB;
    if (state.activePanel === "compare") renderActivePanel();
  }

  /**
   * Tear down global listeners owned by the overlay controller.
   */
  function destroy() {
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("keydown", onKeyDown);
    if (hintTimer) clearTimeout(hintTimer);
    if (unsubLang) unsubLang();
  }

  unsubLang = onLangChange(() => {
    updateHud();
    bind(hintText, isTouch ? "hint.touch" : "hint.explore");
    if (state.activePanel) renderActivePanel();
  });

  updateHud();

  return {
    update,
    openLoadDrawer,
    openCompareModal,
    openRepo,
    openArea,
    closePanel,
    hideHint,
    setComparison,
    destroy,
    timelineHost,
  };
}
