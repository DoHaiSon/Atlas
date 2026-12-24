/**
 * Which look each Observatory star and constellation gets from the five answers.
 * Plain functions, no three.js, so the mapping is unit-tested on its own.
 *
 * Mapping (PLAN.md section 1):
 * - areas = constellations named with the plain area name
 * - start here = the brightest stars (bloom only reaches these)
 * - active = twinkling, slowing = steady, dormant = dim
 * - needs tidying = a faint unnamed companion star next to the star
 */

import { buildRepoHints } from "../kit/answer-hints.js";

/** Brightness, halo and twinkle per activity state. */
export const ACTIVITY_LOOKS = Object.freeze({
  active: Object.freeze({ intensity: 0.85, halo: 1.0, twinkle: 0.55, twinkleSpeed: 2.4 }),
  slowing: Object.freeze({ intensity: 0.62, halo: 0.7, twinkle: 0, twinkleSpeed: 1 }),
  dormant: Object.freeze({ intensity: 0.18, halo: 0.22, twinkle: 0, twinkleSpeed: 1 }),
  unknown: Object.freeze({ intensity: 0.62, halo: 0.7, twinkle: 0, twinkleSpeed: 1 }),
});

/** Start-here stars are the brightest whatever their activity. */
export const START_HERE_LOOK = Object.freeze({ intensity: 2.4, halo: 1.9, scale: 1.28 });

/** Twinkle before answers arrive (the old gentle look). */
export const DEFAULT_TWINKLE = 0.24;

/**
 * Look for one star.
 *
 * Parameters
 * ----------
 * hint
 *     One entry of buildRepoHints(), or undefined for a repo the answers skip.
 *
 * Returns
 * -------
 * look
 *     { activity, startHere, tidy, intensity, halo, twinkle, twinkleSpeed, scale }.
 *     intensity and halo multiply the star's base glow; twinkle is the fraction
 *     the glow dips (0 = steady); scale multiplies the star size.
 */
export function starLook(hint) {
  const activity = ACTIVITY_LOOKS[hint?.activity] ? hint.activity : "unknown";
  const base = ACTIVITY_LOOKS[activity];
  const startHere = Boolean(hint?.isStartHere);
  return {
    activity,
    startHere,
    tidy: Number(hint?.tidyCount ?? 0) > 0,
    intensity: startHere ? START_HERE_LOOK.intensity : base.intensity,
    halo: startHere ? START_HERE_LOOK.halo : base.halo,
    twinkle: base.twinkle,
    twinkleSpeed: base.twinkleSpeed,
    scale: startHere ? START_HERE_LOOK.scale : 1,
  };
}

/**
 * Looks for every repo the world shows.
 *
 * Parameters
 * ----------
 * answers
 *     buildAnswers() result, or null.
 * repoNames
 *     Names of the stars in the world.
 *
 * Returns
 * -------
 * looks
 *     Map repo name -> starLook().
 */
export function starLooks(answers, repoNames) {
  const hints = buildRepoHints(answers);
  const looks = new Map();
  for (const name of repoNames ?? []) looks.set(name, starLook(hints.get(name)));
  return looks;
}

/**
 * Constellations to draw: one per area, keeping only stars the world has.
 *
 * Parameters
 * ----------
 * answers
 *     buildAnswers() result, or null.
 * repoNames
 *     Names of the stars in the world (Set or array).
 *
 * Returns
 * -------
 * constellations
 *     [{ areaId, name, repos }] in answer order, areas with no star left out.
 */
export function constellationsFor(answers, repoNames) {
  const known = repoNames instanceof Set ? repoNames : new Set(repoNames ?? []);
  const out = [];
  for (const area of answers?.areas ?? []) {
    const repos = (area.repos ?? []).filter((name) => known.has(name));
    if (repos.length === 0) continue;
    out.push({ areaId: area.id, name: String(area.name ?? "").trim(), repos });
  }
  return out;
}

/**
 * Centre and camera spot that frames a set of star positions.
 *
 * The camera stands outside the constellation, on the line from the deck
 * centre through it, raised a little, so the stars fill the view.
 *
 * Parameters
 * ----------
 * points
 *     Array of { x, y, z }.
 *
 * Returns
 * -------
 * view
 *     { target, camera, radius } with plain { x, y, z } objects, or null when
 *     points is empty.
 */
export function areaView(points) {
  if (!Array.isArray(points) || points.length === 0) return null;
  const target = { x: 0, y: 0, z: 0 };
  for (const p of points) {
    target.x += p.x;
    target.y += p.y;
    target.z += p.z;
  }
  target.x /= points.length;
  target.y /= points.length;
  target.z /= points.length;

  let radius = 0;
  for (const p of points) {
    radius = Math.max(radius, Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z));
  }

  const flat = Math.hypot(target.x, target.z);
  const dirX = flat > 0.5 ? target.x / flat : 0;
  const dirZ = flat > 0.5 ? target.z / flat : 1;
  const dist = Math.min(26, Math.max(7, 6 + radius * 1.7));
  const camera = {
    x: target.x + dirX * dist,
    y: Math.max(1.5, target.y + dist * 0.45),
    z: target.z + dirZ * dist,
  };
  return { target, camera, radius };
}

/**
 * Where the faint tidy mark sits next to its star, in star units.
 *
 * Parameters
 * ----------
 * scale
 *     Star scale.
 *
 * Returns
 * -------
 * offset
 *     { x, y, z } offset from the star centre.
 */
export function tidyMarkOffset(scale) {
  const s = Math.max(0.4, Number(scale) || 1);
  return { x: 0.62 * s, y: -0.38 * s, z: 0.18 * s };
}
