export const WORLD_IDS = Object.freeze(["observatory", "library", "zoning"]);

export const QUALITY_TIERS = Object.freeze(["low", "medium", "high"]);

const REQUIRED_MODULE_METHODS = Object.freeze(["init", "dispose"]);

/**
 * Optional world methods. A world may leave any of them out; callers check first.
 *
 * - setAnswers(answers): receives the buildAnswers() result after init and again
 *   when the profile changes. Worlds use it for plain area names, start-here
 *   landmarks, activity states and tidy marks (see kit/answer-hints.js).
 * - focusArea(areaId): move the camera to show one area (Area.id from answers).
 * - highlightRepo(name, { moveCamera }): highlight one repo; with moveCamera
 *   false only highlight (reduced motion, guided tour).
 * - pickables(): list of { id, object3D, kind } the kit can pick, kind
 *   "repo" (id = repo name) or "area" (id = Area.id). Optional fields:
 *   instanceId (one instance of an InstancedMesh), position ({ x, y, z } to fly
 *   to), distance (camera distance), element (a CSS2D label's DOM node, made
 *   clickable by the kit since rays miss DOM labels). Order = keyboard order. With it the kit
 *   handles hover tooltip, click, fly-to, arrows, Enter and Esc
 *   (kit/interaction.js); the world should then drop its own picking.
 * - onSelect(id): the kit opened an item (highlight it, show relations). To
 *   list related repos on the card, call kit.selectRepo(name, { related }).
 * - kit.regroupRepo(name, clusterId): drag to regroup, saved per profile.
 * - onHover(id | null): pointer or keyboard focus moved to an item, or off.
 * - setYear(year): show the world as it stood in that year (the shared timeline
 *   in ui/timeline.js calls it; worlds without it get no timeline).
 * - focusRepo(name), highlightFollowPath(names), setSearchFilter(query),
 *   updateQuality(tier), getStats(): older optional methods, unchanged.
 *
 * Reduced motion: update(dt) receives a slowed dt (kit REDUCED_MOTION_SCALE),
 * never 0, so ambient motion keeps going; skip camera flights and big moves
 * when kit.renderer.reducedMotion is true.
 */
export const OPTIONAL_MODULE_METHODS = Object.freeze([
  "setAnswers",
  "pickables",
  "onSelect",
  "onHover",
  "setYear",
  "focusArea",
  "highlightRepo",
  "focusRepo",
  "highlightFollowPath",
  "setSearchFilter",
  "updateQuality",
  "getStats",
]);

/**
 * Validate that a loaded world module satisfies the frozen contract.
 *
 * Parameters
 * ----------
 * mod
 *     Dynamic module namespace object imported for a world.
 *
 * Returns
 * -------
 * result
 *     Object with boolean ok flag and missing array listing absent required
 *     method names. Optional methods never fail validation.
 */
export function validateWorldModule(mod) {
  const missing = [];
  for (const methodName of REQUIRED_MODULE_METHODS) {
    if (typeof mod?.[methodName] !== "function") {
      missing.push(methodName);
    }
  }
  return {
    ok: missing.length === 0,
    missing,
  };
}

/**
 * Hand the five answers to a world if it supports them.
 *
 * Parameters
 * ----------
 * mod
 *     Active world module, or null.
 * answers
 *     buildAnswers() result, or null when none could be built.
 *
 * Returns
 * -------
 * handled
 *     True when the world took the answers.
 */
export function sendAnswersToWorld(mod, answers) {
  if (!answers || typeof mod?.setAnswers !== "function") return false;
  try {
    mod.setAnswers(answers);
    return true;
  } catch {
    return false;
  }
}
