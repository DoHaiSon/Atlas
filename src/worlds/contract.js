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
 * - focusRepo(name), highlightFollowPath(names), setSearchFilter(query),
 *   updateQuality(tier), getStats(): older optional methods, unchanged.
 */
export const OPTIONAL_MODULE_METHODS = Object.freeze([
  "setAnswers",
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
