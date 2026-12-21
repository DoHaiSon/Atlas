/**
 * The page shell as static HTML.
 *
 * On ``page === "atlas"`` (``/``) Vite writes only the full-bleed stage,
 * overlay root, and static themed staged loading screen with a ``<noscript>``
 * fallback so the world owns the entire viewport. Secondary links live in the
 * overlay Info menu.
 *
 * On ``how.html`` and ``about.html`` Vite keeps the full static header,
 * navigation bar, content sections, footer pills, and phone tab bar.
 */
import {
  ArrowUp, BookOpen, Check, ChevronDown, Code2, Compass, Copy, Copyright, Cpu,
  Dices, ExternalLink, FileJson, FolderGit2, GitBranch, GitCompare, Github, Globe,
  Info, KeyRound, Layers, List, Lock, Monitor, Moon, Move, Network, NotebookPen,
  RefreshCw, RotateCcw, Scale, Search, Share2, Shield, SlidersHorizontal, Sparkles,
  Sun, Tag, Trash2, TriangleAlert, Undo2, Upload, X,
} from "lucide";
import { APP_NAME, AUTHOR_NAME, AUTHOR_URL, DISCLAIMER_URL, REPO_URL } from "./config.js";
import en from "./i18n/en.js";
import { LANGUAGES, isSupported } from "./i18n/index.js";
import { aboutContentHtml, howContentHtml } from "./pages-content.js";

export { AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL };

/** The three pages: id, link, translation key of the label, icon. */
export const PAGES = [
  ["atlas", "./", "nav.atlas", "atlas"],
  ["how", "how.html", "nav.how", "how"],
  ["about", "about.html", "nav.about", "about"],
];

/** Staged loading step identifiers rendered in the static Atlas loader. */
export const LOADER_STAGES = [
  ["repos", "loader.stage.repos"],
  ["readmes", "loader.stage.readmes"],
  ["grouping", "loader.stage.grouping"],
  ["world", "loader.stage.world"],
];

const ICONS = {
  up: ArrowUp,
  how: BookOpen,
  chevron: ChevronDown,
  code: Code2,
  compass: Compass,
  atlas: Compass,
  copyright: Copyright,
  cpu: Cpu,
  external: ExternalLink,
  git: GitBranch,
  github: Github,
  globe: Globe,
  about: Info,
  info: Info,
  layers: Layers,
  lock: Lock,
  system: Monitor,
  dark: Moon,
  network: Network,
  scale: Scale,
  shield: Shield,
  sparkles: Sparkles,
  light: Sun,
  tag: Tag,
};

/** Runtime icons kept as a hidden SVG sprite so client code loads no icon library. */
export const SPRITE = {
  book: BookOpen,
  check: Check,
  chevron: ChevronDown,
  compass: Compass,
  copy: Copy,
  dices: Dices,
  external: ExternalLink,
  file: FileJson,
  folder: FolderGit2,
  git: GitBranch,
  compare: GitCompare,
  globe: Globe,
  info: Info,
  key: KeyRound,
  layers: Layers,
  list: List,
  lock: Lock,
  dark: Moon,
  move: Move,
  network: Network,
  journal: NotebookPen,
  refresh: RefreshCw,
  reset: RotateCcw,
  scale: Scale,
  search: Search,
  share: Share2,
  sliders: SlidersHorizontal,
  sparkles: Sparkles,
  light: Sun,
  system: Monitor,
  tag: Tag,
  trash: Trash2,
  undo: Undo2,
  upload: Upload,
  warn: TriangleAlert,
  close: X,
  github: Github,
};

/**
 * Escape text for safe inclusion in HTML markup and attributes.
 *
 * Parameters
 * ----------
 * value
 *     Text or number value.
 *
 * Returns
 * -------
 * The value with &, <, >, " and ' escaped.
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/**
 * Normalize a page identifier from ``data-page``.
 *
 * Parameters
 * ----------
 * value
 *     The ``data-page`` attribute on ``<html>``.
 *
 * Returns
 * -------
 * One of the page ids in ``PAGES``, defaulting to "atlas".
 */
export function pageName(value) {
  return PAGES.some(([id]) => id === value) ? value : "atlas";
}

/**
 * Render one Lucide icon as an SVG string.
 *
 * Parameters
 * ----------
 * name
 *     Key in ``ICONS``.
 * size
 *     Width and height in CSS pixels.
 * extraClass
 *     Additional CSS class names, or an empty string.
 *
 * Returns
 * -------
 * SVG markup hidden from screen readers.
 */
export function icon(name, size = 20, extraClass = "") {
  const inner = iconInner(ICONS[name]);
  return `<svg class="icon${extraClass ? " " + extraClass : ""}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

/**
 * Convert a Lucide icon definition into inner SVG element markup.
 *
 * Parameters
 * ----------
 * node
 *     Lucide icon node list of tag and attribute pairs.
 *
 * Returns
 * -------
 * Serialized child SVG elements.
 */
function iconInner(node) {
  return node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(" ")}/>`).join("");
}

/**
 * Render runtime icons as one hidden ``<symbol>`` sprite.
 *
 * Returns
 * -------
 * Hidden SVG sprite markup.
 */
export function spriteHtml() {
  return '<svg class="sprite" width="0" height="0" aria-hidden="true" focusable="false">'
    + Object.entries(SPRITE).map(([name, node]) => `<symbol id="i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconInner(node)}</symbol>`).join("")
    + "</svg>";
}

/**
 * Render the Atlas compass and constellation mark matching ``public/favicon.svg``.
 *
 * Parameters
 * ----------
 * size
 *     Width and height in CSS pixels.
 *
 * Returns
 * -------
 * Inline SVG markup hidden from screen readers.
 */
export function logo(size = 28) {
  return `<svg class="logo" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true" focusable="false">`
    + '<rect class="logo-plate" width="32" height="32" rx="8"/>'
    + '<rect class="logo-rim" x=".5" y=".5" width="31" height="31" rx="7.5"/>'
    + '<path class="logo-ink" d="M9 22.5L16 8.5L23 22.5"/>'
    + '<path class="logo-accent-stroke" d="M11.8 17.5h8.4"/>'
    + '<circle class="logo-accent" cx="16" cy="8.5" r="2.8"/>'
    + '<circle class="logo-ink-fill" cx="9" cy="22.5" r="2.3"/>'
    + '<circle class="logo-accent" cx="23" cy="22.5" r="2.3"/></svg>';
}

/**
 * Render an element whose English text is bound to a translation key.
 *
 * Parameters
 * ----------
 * tag
 *     HTML or SVG tag name.
 * key
 *     Translation key in ``src/i18n/en.js``.
 * attrs
 *     Additional serialized attributes, or an empty string.
 *
 * Returns
 * -------
 * Element markup with ``data-i18n``.
 */
function text(tag, key, attrs = "") {
  return `<${tag}${attrs ? " " + attrs : ""} data-i18n="${key}">${escapeHtml(en[key])}</${tag}>`;
}

/**
 * Serialize attributes bound to translation keys.
 *
 * Parameters
 * ----------
 * pairs
 *     Map of attribute names to translation keys.
 *
 * Returns
 * -------
 * English attribute values paired with ``data-i18n-attr``.
 */
function attrs(pairs) {
  const list = Object.entries(pairs);
  return list.map(([name, key]) => `${name}="${escapeHtml(en[key])}"`).join(" ")
    + ` data-i18n-attr="${list.map(([name, key]) => `${name}=${key}`).join(" ")}"`;
}

/**
 * Render navigation links to the three pages.
 *
 * Parameters
 * ----------
 * page
 *     Current page identifier.
 * className
 *     CSS class for each link.
 * withIcon
 *     Whether to include each page icon.
 *
 * Returns
 * -------
 * Concatenated anchor markup.
 */
function pageLinks(page, className, withIcon) {
  return PAGES.map(([id, href, key, ic]) => {
    const current = id === page;
    return `<a href="${href}" class="${className}${current ? " active" : ""}"${current ? ' aria-current="page"' : ""}>`
      + (withIcon ? icon(ic, 22) : "") + text("span", key) + "</a>";
  }).join("");
}

/**
 * Render the static themed loading screen for ``/`` before scripts hydrate.
 *
 * Returns
 * -------
 * Markup for ``#atlas-loader`` with logo, 4 stages, progress bar, and noscript fallback.
 */
export function loaderHtml() {
  const stages = LOADER_STAGES.map(([id, key]) => (
    `<li class="loader-stage" data-stage="${id}" data-status="pending">`
    + '<span class="loader-stage-dot" aria-hidden="true"></span>'
    + text("span", key, 'class="loader-stage-label"')
    + '<span class="loader-stage-detail" data-role="detail"></span>'
    + "</li>"
  )).join("");

  return (
    '<div id="atlas-loader" class="atlas-loader" role="status" aria-live="polite" data-state="loading">'
    + '<div class="loader-card glass">'
    + `<div class="loader-brand">${logo(44)}<div class="loader-titles">`
    + `<p class="loader-app">${escapeHtml(APP_NAME)}</p>`
    + text("h1", "atlas.title", 'class="loader-title" data-role="heading"')
    + text("p", "atlas.lead", 'class="loader-sub"')
    + "</div></div>"
    + `<ol class="loader-stages">${stages}</ol>`
    + '<div class="loader-progress-wrap">'
    + '<progress class="loader-progress" max="100" value="8" data-role="progress"></progress>'
    + '<span class="loader-pct" data-role="pct">8%</span>'
    + "</div>"
    + '<p class="loader-rate" data-role="rate" hidden></p>'
    + '<div class="loader-actions" data-role="actions">'
    + `<button type="button" class="btn loader-cancel" data-role="cancel">${escapeHtml(en["action.cancel"])}</button>`
    + "</div>"
    + '<div class="loader-error" data-role="error" hidden role="alert"></div>'
    + `<noscript><p class="loader-noscript">${escapeHtml(en["noscript.message"])}</p></noscript>`
    + "</div></div>"
  );
}

/**
 * Render the header bar with brand, navigation links, theme toggle, and language picker.
 *
 * Parameters
 * ----------
 * page
 *     Current page identifier.
 *
 * Returns
 * -------
 * Inner markup of ``#site-header``.
 */
export function headerHtml(page) {
  const options = LANGUAGES.filter(([code]) => isSupported(code))
    .map(([code, name]) => `<option value="${code}" lang="${code}">${escapeHtml(name)}</option>`).join("");
  return '<div class="bar glass">'
    + `<a href="./" class="brand" aria-label="${escapeHtml(APP_NAME)}">${logo(28)}<span class="brand-name">${escapeHtml(APP_NAME)}</span></a>`
    + `<nav class="mainnav" ${attrs({ "aria-label": "nav.label" })}>${pageLinks(page, "navlink", false)}</nav>`
    + '<div class="bar-tools">'
    // The icon shown follows <html data-theme> in CSS so it is right before any script runs.
    + `<button type="button" class="icon-btn theme-btn" aria-label="Theme: System" title="Theme: System">${icon("system", 20, "i-system")}${icon("light", 20, "i-light")}${icon("dark", 20, "i-dark")}</button>`
    + `<label class="langwrap">${icon("globe", 20)}<select id="lang" class="lang" ${attrs({ "aria-label": "lang.label", title: "lang.label" })}>${options}</select>${icon("chevron", 14, "chev")}</label>`
    + "</div></div>";
}

/**
 * Render the main content region.
 *
 * Parameters
 * ----------
 * page
 *     Current page identifier.
 *
 * Returns
 * -------
 * Inner markup of ``#main``.
 */
export function mainHtml(page) {
  if (page === "atlas") {
    return '<div id="world-stage" class="world-stage"></div>'
      + '<div id="world-overlay" class="world-overlay"></div>'
      + loaderHtml();
  }
  const helpers = { text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL };
  const content = page === "how" ? howContentHtml(helpers) : page === "about" ? aboutContentHtml(helpers) : "";
  return `<section class="wrap hero">${text("h1", page + ".title", 'class="page-title"')}${text("p", page + ".lead", 'class="page-lead"')}</section>`
    + content;
}

/**
 * Render the footer with brand mark, pill links, and back-to-top anchor.
 *
 * Returns
 * -------
 * Inner markup of ``#site-footer``.
 */
export function footerHtml() {
  const pill = (href, ic, label, rel) => `<a href="${href}" target="_blank" rel="${rel ? rel + " " : ""}noopener" class="foot-link">${icon(ic, 15)}${label}</a>`;
  return '<div class="wrap foot-line">'
    + `<a href="./" class="brand small">${logo(20)}<span>${escapeHtml(APP_NAME)}</span></a>`
    + '<div class="foot-links">'
    + pill(AUTHOR_URL, "copyright", `<span>2026 ${escapeHtml(AUTHOR_NAME)}</span>`, "author")
    + pill(REPO_URL, "github", text("span", "footer.source"))
    + pill(DISCLAIMER_URL, "scale", text("span", "footer.disclaimer"))
    + "</div>"
    + `<a href="#site-header" class="foot-top" ${attrs({ "aria-label": "footer.top", title: "footer.top" })}>${icon("up", 18)}</a>`
    + "</div>";
}

/**
 * Render the bottom tab bar shown on phone viewports on static pages.
 *
 * Parameters
 * ----------
 * page
 *     Current page identifier.
 *
 * Returns
 * -------
 * The ``<nav>`` markup.
 */
export function tabbarHtml(page) {
  return `<nav id="tabbar" class="tabbar glass" ${attrs({ "aria-label": "nav.label" })}>${pageLinks(page, "tab", true)}</nav>`;
}

/**
 * Inject the static shell into an HTML page template.
 *
 * Parameters
 * ----------
 * html
 *     Page HTML containing empty header, main, footer, and tabbar elements.
 *
 * Returns
 * -------
 * Complete HTML with shell markup inserted.
 */
export function renderShell(html) {
  const page = pageName((/<html[^>]*\sdata-page="([^"]*)"/.exec(html) || [])[1]);
  if (page === "atlas") {
    return html
      .replace('<header id="site-header"></header>', "")
      .replace('<main id="main"></main>', `<main id="main" class="atlas-main" tabindex="-1">${mainHtml(page)}</main>`)
      .replace('<footer id="site-footer"></footer>', "")
      .replace('<nav id="tabbar"></nav>', spriteHtml())
      .replace("<body>", `<body>\n  ${text("a", "skip", 'href="#main" class="skip-link"')}`);
  }
  return html
    .replace('<header id="site-header"></header>', `<header id="site-header">${headerHtml(page)}</header>`)
    .replace('<main id="main"></main>', `<main id="main" tabindex="-1">${mainHtml(page)}</main>`)
    .replace('<footer id="site-footer"></footer>', `<footer id="site-footer">${footerHtml()}</footer>`)
    .replace('<nav id="tabbar"></nav>', tabbarHtml(page))
    .replace("<body>", `<body>\n  ${text("a", "skip", 'href="#main" class="skip-link"')}`);
}
