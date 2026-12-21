/**
 * The page shell as static HTML: header, page content with its loading
 * state, footer and the phone tab bar. Vite writes it into each page at build
 * and dev time so the page renders before scripts run. ``src/page.js`` then
 * wires up interactivity.
 *
 * Text defaults to English and carries ``data-i18n`` keys so another language
 * swaps in place once loaded. Icons are Lucide (ISC license), inlined here so
 * the browser loads no icon runtime.
 */
import {
  ArrowUp, BookOpen, ChevronDown, Code2, Compass, Copyright, Cpu, ExternalLink,
  GitBranch, Github, Globe, Info, Layers, Lock, Monitor, Moon, Network, RefreshCw,
  Scale, Shield, Sparkles, Sun, Tag, TriangleAlert,
} from "lucide";
import { APP_NAME, AUTHOR_NAME, AUTHOR_URL, DISCLAIMER_URL, REPO_URL } from "./config.js";
import en from "./i18n/en.js";
import { LANGUAGES, isSupported } from "./i18n/index.js";
import { aboutContentHtml, heroChipsHtml, howContentHtml } from "./pages-content.js";

export { AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL };

/** The three pages: id, link, translation key of the label, icon. */
export const PAGES = [
  ["atlas", "./", "nav.atlas", "atlas"],
  ["how", "how.html", "nav.how", "how"],
  ["about", "about.html", "nav.about", "about"],
];

/** Sections of each page that fill in after the first paint. */
export const SECTIONS = { atlas: ["overview"], how: [], about: [] };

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
  external: ExternalLink,
  git: GitBranch,
  info: Info,
  layers: Layers,
  network: Network,
  refresh: RefreshCw,
  sparkles: Sparkles,
  tag: Tag,
  warn: TriangleAlert,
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
 * Render the Atlas compass/constellation mark matching ``public/favicon.svg``.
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
 * Render the main content region with placeholders for dynamic sections.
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
  const helpers = { text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL };
  const sections = SECTIONS[page].map((name) => `<section class="wrap panel" data-section="${name}" aria-busy="true">`
    + text("p", "loading", 'class="loading" role="status"') + "</section>").join("");
  if (page === "atlas") {
    return `<section class="wrap hero">${text("h1", "atlas.title", 'class="page-title"')}${text("p", "atlas.lead", 'class="page-lead"')}${heroChipsHtml(helpers)}</section>`
      + sections;
  }
  const content = page === "how" ? howContentHtml(helpers) : page === "about" ? aboutContentHtml(helpers) : "";
  return `<section class="wrap hero">${text("h1", page + ".title", 'class="page-title"')}${text("p", page + ".lead", 'class="page-lead"')}</section>`
    + content + sections;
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
 * Render the bottom tab bar shown on phone viewports.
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
  return html
    .replace('<header id="site-header"></header>', `<header id="site-header">${headerHtml(page)}</header>`)
    .replace('<main id="main"></main>', `<main id="main" tabindex="-1">${mainHtml(page)}</main>`)
    .replace('<footer id="site-footer"></footer>', `<footer id="site-footer">${footerHtml()}</footer>`)
    .replace('<nav id="tabbar"></nav>', tabbarHtml(page) + (page === "atlas" ? spriteHtml() : ""))
    .replace("<body>", `<body>\n  ${text("a", "skip", 'href="#main" class="skip-link"')}`);
}
