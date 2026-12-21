/**
 * Runtime translation manager.
 *
 * English is built in and other languages load on demand. Bound elements keep
 * references to their keys so switching language updates text in place without
 * reloading the page. The choice is saved in ``localStorage`` under
 * ``atlas.lang``.
 */
import en from "./en.js";

/**
 * Planned languages in menu order as code, native name, and writing direction.
 * Only languages with a loader entry below appear in the selector.
 */
export const LANGUAGES = [
  ["en", "English", "ltr"],
  ["vi", "Tiếng Việt", "ltr"],
  ["zh", "简体中文", "ltr"],
  ["hi", "हिन्दी", "ltr"],
  ["es", "Español", "ltr"],
  ["ar", "العربية", "rtl"],
  ["fr", "Français", "ltr"],
  ["bn", "বাংলা", "ltr"],
];

const loaders = {
  vi: () => import("./vi.js"),
};

export const LANG_KEY = "atlas.lang";

let lang = "en";
let dict = en;
const bound = new Map();
const listeners = new Set();

/**
 * Return the active language code.
 *
 * Returns
 * -------
 * Language code such as "en".
 */
export function currentLang() {
  return lang;
}

/**
 * Check whether a language code is available in this build.
 *
 * Parameters
 * ----------
 * code
 *     Language code.
 *
 * Returns
 * -------
 * True for English and every language with a loader.
 */
export function isSupported(code) {
  return code === "en" || Object.hasOwn(loaders, code);
}

/**
 * Return the writing direction for a language code.
 *
 * Parameters
 * ----------
 * code
 *     Language code.
 *
 * Returns
 * -------
 * "rtl" for right-to-left languages, "ltr" otherwise.
 */
export function dirOf(code) {
  const entry = LANGUAGES.find(([item]) => item === code);
  return entry ? entry[2] : "ltr";
}

/**
 * Choose the initial language from storage or browser preferences.
 *
 * Parameters
 * ----------
 * list
 *     Browser languages in order of preference, such as ``navigator.languages``.
 * storage
 *     Object with ``getItem``, usually ``localStorage``, or null.
 *
 * Returns
 * -------
 * A supported language code, defaulting to "en".
 */
export function detectLang(
  list = globalThis.navigator?.languages || [globalThis.navigator?.language || "en"],
  storage = globalThis.localStorage,
) {
  try {
    const saved = storage?.getItem(LANG_KEY);
    if (saved && isSupported(saved)) return saved;
  } catch {
    // Storage can be blocked. Fall back to browser languages.
  }
  for (const item of list) {
    const base = String(item || "").toLowerCase().split("-")[0];
    if (isSupported(base)) return base;
  }
  return "en";
}

/**
 * Switch the active language and update all bound elements in place.
 *
 * Parameters
 * ----------
 * next
 *     Language code. Unsupported codes fall back to English.
 * options
 *     Options object with ``save`` flag to persist the choice.
 *
 * Returns
 * -------
 * Promise that resolves once the new language is applied.
 */
export async function setLang(next, { save = false } = {}) {
  if (!isSupported(next)) next = "en";
  dict = next === "en" ? en : (await loaders[next]()).default;
  lang = next;
  if (save) {
    try {
      globalThis.localStorage?.setItem(LANG_KEY, next);
    } catch {
      // Storage can be blocked. The language still applies for this visit.
    }
  }
  if (globalThis.document) {
    document.documentElement.lang = next;
    document.documentElement.dir = dirOf(next);
    for (const [el, bindings] of bound) {
      if (!el.isConnected) {
        bound.delete(el);
        continue;
      }
      for (const binding of bindings.values()) apply(el, binding);
    }
  }
  for (const listener of listeners) listener(next);
}

/**
 * Register a callback invoked after every language switch.
 *
 * Parameters
 * ----------
 * fn
 *     Callback receiving the new language code.
 *
 * Returns
 * -------
 * Cleanup function that removes the listener.
 */
export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Look up a translation key and interpolate named placeholders.
 *
 * Parameters
 * ----------
 * key
 *     Translation key.
 * params
 *     Values for ``{name}`` placeholders. Function values are called on each render.
 *
 * Returns
 * -------
 * Translated string, English fallback, or the key itself.
 */
export function t(key, params = {}) {
  const text = dict[key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => {
    const value = params[name];
    return value === undefined ? "" : String(typeof value === "function" ? value() : value);
  });
}

/**
 * Write a bound translation into an element or one of its attributes.
 *
 * Parameters
 * ----------
 * el
 *     Target element.
 * binding
 *     Object containing ``key``, ``params``, and ``attr``.
 */
function apply(el, { key, params, attr }) {
  const text = t(key, params);
  if (attr) el.setAttribute(attr, text);
  else el.textContent = text;
}

/**
 * Bind an element's text content or attribute to a translation key.
 *
 * Parameters
 * ----------
 * el
 *     Target element.
 * key
 *     Translation key.
 * params
 *     Placeholder values passed to ``t``.
 * attr
 *     Attribute name, or null for text content.
 *
 * Returns
 * -------
 * The bound element.
 */
export function bind(el, key, params = {}, attr = null) {
  if (!bound.has(el)) bound.set(el, new Map());
  const binding = { key, params, attr };
  bound.get(el).set(attr || "", binding);
  apply(el, binding);
  return el;
}

/**
 * Bind every descendant element marked with ``data-i18n`` or ``data-i18n-attr``.
 *
 * Parameters
 * ----------
 * root
 *     Element or document to scan.
 *
 * Returns
 * -------
 * Number of bindings created.
 */
export function bindAll(root) {
  let count = 0;
  for (const el of root.querySelectorAll("[data-i18n]")) {
    bind(el, el.dataset.i18n);
    count += 1;
  }
  for (const el of root.querySelectorAll("[data-i18n-attr]")) {
    for (const pair of el.dataset.i18nAttr.split(" ").filter(Boolean)) {
      const [attr, key] = pair.split("=");
      bind(el, key, {}, attr);
      count += 1;
    }
  }
  return count;
}
