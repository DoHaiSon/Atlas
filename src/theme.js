/**
 * Light, dark or system theme handling.
 *
 * The choice is kept in ``localStorage`` under ``atlas.theme``. With nothing
 * saved the page is light. "system" removes the ``data-theme`` attribute, so
 * the ``prefers-color-scheme`` rules in the CSS apply and follow the device.
 * ``public/theme.js`` applies the theme before the first paint.
 */

export const THEME_KEY = "atlas.theme";
export const THEMES = ["system", "light", "dark"];

/** Theme used when nothing valid is saved. */
export const DEFAULT_THEME = "light";

/** Browser bar colors, matching the page background and public/theme.js. */
export const THEME_COLORS = { light: "#f2f2f7", dark: "#000000" };

/**
 * Return the theme that follows the current one when cycled.
 *
 * Parameters
 * ----------
 * current
 *     Current theme, one of ``THEMES``.
 *
 * Returns
 * -------
 * The next theme in the cycle system, light, dark.
 */
export function nextTheme(current) {
  const index = THEMES.indexOf(current);
  return THEMES[(index + 1) % THEMES.length];
}

/**
 * Read the theme stored by the user.
 *
 * Parameters
 * ----------
 * storage
 *     Object with ``getItem``, usually ``window.localStorage``.
 *
 * Returns
 * -------
 * One of ``THEMES``, or ``DEFAULT_THEME`` when nothing valid is stored.
 */
export function storedTheme(storage) {
  try {
    const value = storage && storage.getItem(THEME_KEY);
    return THEMES.includes(value) ? value : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/**
 * Report whether dark colors are currently active.
 *
 * Parameters
 * ----------
 * theme
 *     One of ``THEMES``.
 * prefersDark
 *     Whether the device prefers dark colors.
 *
 * Returns
 * -------
 * True when dark colors are in use.
 */
export function isDark(theme, prefersDark) {
  return theme === "dark" || (theme === "system" && Boolean(prefersDark));
}

/**
 * Compute colors for the two ``theme-color`` meta tags.
 *
 * Parameters
 * ----------
 * theme
 *     One of ``THEMES``.
 *
 * Returns
 * -------
 * Pair of colors for the light-scheme and dark-scheme tags. A forced theme
 * gives both tags its own color, while "system" keeps each scheme color.
 */
export function themeColors(theme) {
  if (theme === "light" || theme === "dark") return [THEME_COLORS[theme], THEME_COLORS[theme]];
  return [THEME_COLORS.light, THEME_COLORS.dark];
}

/**
 * Apply a theme to the document and persist it when storage is available.
 *
 * Parameters
 * ----------
 * theme
 *     One of ``THEMES``.
 * doc
 *     The document object.
 * storage
 *     Object with ``setItem``, or null to skip saving.
 */
export function applyTheme(theme, doc, storage) {
  const root = doc.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  const colors = themeColors(theme);
  doc.querySelectorAll('meta[name="theme-color"]').forEach((meta, index) => meta.setAttribute("content", colors[Math.min(index, 1)]));
  if (!storage) return;
  try {
    storage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked. The theme still applies for this visit.
  }
}
