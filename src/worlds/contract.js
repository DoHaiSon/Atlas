export const WORLD_IDS = Object.freeze(["observatory", "library", "zoning"]);

export const QUALITY_TIERS = Object.freeze(["low", "medium", "high"]);

const REQUIRED_MODULE_METHODS = Object.freeze(["init", "dispose"]);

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
 *     Object with boolean ok flag and missing array listing absent method names.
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
