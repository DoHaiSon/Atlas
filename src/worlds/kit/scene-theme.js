import * as THREE from "three";

/**
 * Light or dark scene lighting, following the page theme.
 *
 * Worlds keep a day look and a night look (sky, fog, light colors and
 * strengths). A theme switch only retints the existing lights and fog; it never
 * rebuilds the scene or its data.
 */

/**
 * Report whether the page currently shows dark colors.
 *
 * Parameters
 * ----------
 * doc
 *     Document whose root carries ``data-theme``; defaults to ``document``.
 * win
 *     Window used for ``prefers-color-scheme``; defaults to ``window``.
 *
 * Returns
 * -------
 * True for an explicit dark theme, or for "system" on a dark device.
 */
export function pageIsDark(doc = globalThis.document, win = globalThis.window) {
  const theme = doc?.documentElement?.getAttribute?.("data-theme");
  if (theme === "dark") return true;
  if (theme === "light") return false;
  try {
    return Boolean(win?.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  } catch {
    return false;
  }
}

/**
 * Call back whenever the page theme flips between light and dark.
 *
 * Parameters
 * ----------
 * onChange
 *     Called with ``true`` for dark, ``false`` for light.
 * doc, win
 *     Document and window to watch.
 *
 * Returns
 * -------
 * stop
 *     Function that removes the watchers.
 */
export function watchPageTheme(onChange, doc = globalThis.document, win = globalThis.window) {
  let last = pageIsDark(doc, win);
  const check = () => {
    const now = pageIsDark(doc, win);
    if (now !== last) {
      last = now;
      onChange(now);
    }
  };
  let observer = null;
  if (doc?.documentElement && typeof globalThis.MutationObserver === "function") {
    observer = new globalThis.MutationObserver(check);
    observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }
  let query = null;
  try {
    query = win?.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
  } catch {
    query = null;
  }
  query?.addEventListener?.("change", check);
  return () => {
    observer?.disconnect();
    query?.removeEventListener?.("change", check);
  };
}

/**
 * Pick the day or night look.
 *
 * Parameters
 * ----------
 * day
 *     Object of look values (colors and numbers).
 * night
 *     Partial object; its keys replace the day values when dark.
 * dark
 *     Whether dark colors are active.
 *
 * Returns
 * -------
 * A new object with every day key, night values applied when dark.
 */
export function sceneLook(day, night, dark) {
  return dark ? { ...day, ...(night ?? {}) } : { ...day };
}

/**
 * Apply a look to existing scene objects without rebuilding them.
 *
 * Parameters
 * ----------
 * scene
 *     THREE.Scene whose background and fog are retinted.
 * targets
 *     Map of look key prefix to light, e.g. ``{ hemi, sun }``. For a light
 *     named ``sun`` the look keys ``sunColor`` and ``sunIntensity`` are used;
 *     hemisphere lights also read ``<name>Ground``.
 * look
 *     Result of ``sceneLook``; ``background``, ``fogColor`` and optional
 *     ``fogDensity`` apply to the scene.
 */
export function applySceneLook(scene, targets, look) {
  if (!scene || !look) return;
  if (look.background) {
    if (scene.background?.isColor) scene.background.set(look.background);
    else scene.background = new THREE.Color(look.background);
  }
  if (scene.fog && look.fogColor) scene.fog.color.set(look.fogColor);
  if (scene.fog && typeof look.fogDensity === "number" && "density" in scene.fog) {
    scene.fog.density = look.fogDensity;
  }
  for (const [name, light] of Object.entries(targets ?? {})) {
    if (!light) continue;
    const color = look[`${name}Color`];
    const intensity = look[`${name}Intensity`];
    const ground = look[`${name}Ground`];
    if (color && light.color) light.color.set(color);
    if (typeof intensity === "number") light.intensity = intensity;
    if (ground && light.groundColor) light.groundColor.set(ground);
  }
}
