/**
 * Wires up the static shell that Vite inserts into every page (src/shell.js):
 * translations, theme cycle button, language picker, and back-to-top links.
 * English renders immediately and another language swaps in place once loaded.
 */
import "./ui/style.css";
import { APP_NAME } from "./config.js";
import { bind, bindAll, currentLang, detectLang, onLangChange, setLang, t } from "./i18n/index.js";
import { applyTheme, nextTheme, storedTheme } from "./theme.js";

/**
 * Scroll smoothly to the top of the page, or jump when reduced motion is enabled.
 *
 * Parameters
 * ----------
 * event
 *     Click event whose default jump is cancelled.
 */
function toTop(event) {
  event.preventDefault();
  const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  globalThis.scrollTo?.({ top: 0, behavior: reduce ? "auto" : "smooth" });
  document.getElementById("main")?.focus({ preventScroll: true });
}

/**
 * Wire the theme toggle button to cycle System, Light, and Dark.
 *
 * Parameters
 * ----------
 * button
 *     The theme toggle button element.
 */
function wireTheme(button) {
  let theme = storedTheme(globalThis.localStorage);
  const label = () => {
    button.dataset.mode = theme;
    bind(button, "theme.button", { mode: () => t("theme." + theme) }, "aria-label");
    bind(button, "theme.button", { mode: () => t("theme." + theme) }, "title");
  };
  button.addEventListener("click", () => {
    theme = nextTheme(theme);
    applyTheme(theme, document, globalThis.localStorage);
    label();
  });
  label();
}

/**
 * Wire the language selector to switch language in place and persist the choice.
 *
 * Parameters
 * ----------
 * select
 *     The language ``<select>`` element.
 */
function wireLanguage(select) {
  select.value = currentLang();
  select.addEventListener("change", () => setLang(select.value, { save: true }));
  onLangChange((code) => { select.value = code; });
}

/**
 * Update document title and meta description for the active language.
 */
function updateMeta() {
  document.title = APP_NAME;
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("meta.description"));
}

/**
 * Initialize shell interactivity for the current document.
 *
 * Parameters
 * ----------
 * doc
 *     The document object.
 *
 * Returns
 * -------
 * Promise that settles once the starting language is applied.
 */
export function startShell(doc) {
  bindAll(doc);
  const button = doc.querySelector(".theme-btn");
  if (button) wireTheme(button);
  const select = doc.getElementById("lang");
  if (select) wireLanguage(select);
  const page = doc.documentElement.dataset.page || "atlas";
  doc.querySelectorAll(".foot-top").forEach((a) => a.addEventListener("click", toTop));
  if (page === "atlas") doc.querySelector("#site-header .brand")?.addEventListener("click", toTop);
  onLangChange(updateMeta);
  // English is already on screen. Another language swaps in once loaded.
  return setLang(detectLang());
}

if (typeof document !== "undefined" && document.getElementById("site-header")) startShell(document);
