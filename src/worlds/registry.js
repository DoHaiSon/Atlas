import { WORLD_IDS } from "./contract.js";

export const WORLD_META = Object.freeze({
  observatory: Object.freeze({
    id: "observatory",
    weight: 1,
    nameKey: "world.observatory.name",
    questionKey: "world.observatory.question",
    /**
     * Dynamically import the observatory world module.
     *
     * Returns
     * -------
     * modulePromise
     *     Promise resolving to the observatory world module namespace.
     */
    load: () => import("./observatory/index.js"),
  }),
  library: Object.freeze({
    id: "library",
    weight: 1,
    nameKey: "world.library.name",
    questionKey: "world.library.question",
    /**
     * Dynamically import the library world module.
     *
     * Returns
     * -------
     * modulePromise
     *     Promise resolving to the library world module namespace.
     */
    load: () => import("./library/index.js"),
  }),
  zoning: Object.freeze({
    id: "zoning",
    weight: 1,
    nameKey: "world.zoning.name",
    questionKey: "world.zoning.question",
    /**
     * Dynamically import the zoning world module.
     *
     * Returns
     * -------
     * modulePromise
     *     Promise resolving to the zoning world module namespace.
     */
    load: () => import("./zoning/index.js"),
  }),
});

/**
 * Generate an unsigned 32-bit random integer using Web Crypto when available.
 *
 * Falls back to Math.random only when no crypto implementation is present.
 *
 * Parameters
 * ----------
 * cryptoObj
 *     Optional crypto object exposing getRandomValues.
 *
 * Returns
 * -------
 * value
 *     Unsigned 32-bit integer in the range 0 to 4294967295.
 */
export function cryptoUint32(cryptoObj = globalThis.crypto) {
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const buffer = new Uint32Array(1);
    cryptoObj.getRandomValues(buffer);
    return buffer[0] >>> 0;
  }
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

/**
 * Format an unsigned 32-bit integer as an 8-character lowercase hex seed.
 *
 * Parameters
 * ----------
 * value
 *     Numeric unsigned 32-bit seed value.
 *
 * Returns
 * -------
 * seedHex
 *     Zero-padded 8-character hexadecimal string.
 */
function toSeedHex(value) {
  return (value >>> 0).toString(16).padStart(8, "0");
}

/**
 * Pick a world ID using weighted random selection over candidate IDs.
 *
 * Parameters
 * ----------
 * ids
 *     Array of candidate world IDs present in WORLD_META.
 * cryptoObj
 *     Optional crypto object for random sampling.
 *
 * Returns
 * -------
 * worldId
 *     Selected world identifier from ids.
 */
function pickWeightedWorld(ids, cryptoObj) {
  let totalWeight = 0;
  for (const id of ids) {
    totalWeight += Math.max(0, Number(WORLD_META[id]?.weight ?? 1));
  }
  if (totalWeight <= 0) {
    return ids[0];
  }
  const ratio = cryptoUint32(cryptoObj) / 0x100000000;
  let threshold = ratio * totalWeight;
  for (const id of ids) {
    const weight = Math.max(0, Number(WORLD_META[id]?.weight ?? 1));
    threshold -= weight;
    if (threshold < 0) {
      return id;
    }
  }
  return ids[ids.length - 1];
}

/**
 * Normalize a profile value supplied as a string or profile record object.
 *
 * Parameters
 * ----------
 * value
 *     Username string or object containing a username property.
 *
 * Returns
 * -------
 * username
 *     Trimmed username string, or null when empty.
 */
function extractProfileName(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (value && typeof value.username === "string") {
    const trimmed = value.username.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

/**
 * Parse Atlas URL hash parameters into a structured selection object.
 *
 * Supports #profile=<p>&world=<w>&seed=<hex>, legacy #u=<p>, and comparison
 * links formatted as #a=<u1>&b=<u2>.
 *
 * Parameters
 * ----------
 * hash
 *     Raw window location hash string with or without a leading hash mark.
 *
 * Returns
 * -------
 * parsed
 *     Object containing profile, world, seed, compareA, and compareB fields.
 */
export function parseAtlasHash(hash = "") {
  const empty = {
    profile: null,
    world: null,
    seed: null,
    compareA: null,
    compareB: null,
  };
  if (typeof hash !== "string" || hash.trim().length === 0) {
    return empty;
  }
  const cleaned = hash.trim().replace(/^#/, "").replace(/^\?/, "");
  if (!cleaned) {
    return empty;
  }
  const params = new URLSearchParams(cleaned);
  const rawProfile = params.get("profile") ?? params.get("u");
  const rawWorld = params.get("world");
  const rawSeed = params.get("seed");
  const rawCompareA = params.get("a");
  const rawCompareB = params.get("b");

  const profile = rawProfile && rawProfile.trim() ? rawProfile.trim() : null;
  const world = rawWorld && rawWorld.trim() ? rawWorld.trim().toLowerCase() : null;
  const seed = rawSeed && rawSeed.trim() ? rawSeed.trim() : null;
  const compareA = rawCompareA && rawCompareA.trim() ? rawCompareA.trim() : null;
  const compareB = rawCompareB && rawCompareB.trim() ? rawCompareB.trim() : null;

  return { profile, world, seed, compareA, compareB };
}

/**
 * Serialize Atlas selection state into a URL hash fragment.
 *
 * Parameters
 * ----------
 * state
 *     Object with optional profile, world, seed, compareA, and compareB fields.
 *
 * Returns
 * -------
 * hash
 *     Hash fragment prefixed with #, or an empty string when no fields are set.
 */
export function formatAtlasHash({
  profile = null,
  world = null,
  seed = null,
  compareA = null,
  compareB = null,
} = {}) {
  const params = new URLSearchParams();
  if (compareA && String(compareA).trim()) {
    params.set("a", String(compareA).trim());
  }
  if (compareB && String(compareB).trim()) {
    params.set("b", String(compareB).trim());
  }
  if (profile && String(profile).trim()) {
    params.set("profile", String(profile).trim());
  }
  if (world && String(world).trim()) {
    params.set("world", String(world).trim().toLowerCase());
  }
  if (seed !== null && seed !== undefined && String(seed).trim()) {
    params.set("seed", String(seed).trim());
  }
  const encoded = params.toString();
  return encoded ? `#${encoded}` : "";
}

/**
 * Choose the initial profile, world, and deterministic seed for page load.
 *
 * Hash parameters take precedence over lastProfile, and lastProfile takes
 * precedence over uniform random sampling from samples.
 *
 * Parameters
 * ----------
 * options
 *     Selection input with samples, lastProfile, hash, and optional cryptoObj.
 *
 * Returns
 * -------
 * selection
 *     Object containing profile, world, seed, seedInt, compareA, and compareB.
 */
export function pickInitialSelection({
  samples = [],
  lastProfile = null,
  hash = "",
  cryptoObj = globalThis.crypto,
} = {}) {
  const parsed = parseAtlasHash(hash);

  let profile = parsed.profile;
  if (!profile) {
    profile = extractProfileName(lastProfile);
  }
  if (!profile && Array.isArray(samples) && samples.length > 0) {
    const idx = cryptoUint32(cryptoObj) % samples.length;
    profile = extractProfileName(samples[idx]);
  }

  const world =
    parsed.world && WORLD_IDS.includes(parsed.world)
      ? parsed.world
      : pickWeightedWorld(WORLD_IDS, cryptoObj);

  let seed = parsed.seed;
  let seedInt;
  if (seed) {
    const parsedInt = parseInt(seed, 16);
    seedInt = Number.isFinite(parsedInt) ? parsedInt >>> 0 : 0;
  } else {
    const rand = cryptoUint32(cryptoObj);
    seed = toSeedHex(rand);
    seedInt = parseInt(seed, 16) >>> 0;
  }

  return {
    profile,
    world,
    seed,
    seedInt,
    compareA: parsed.compareA,
    compareB: parsed.compareB,
  };
}

/**
 * Roll a new world and random seed while preferring a different world.
 *
 * Parameters
 * ----------
 * options
 *     Optional object containing currentWorld and cryptoObj.
 *
 * Returns
 * -------
 * reroll
 *     Object containing the newly selected world, seed hex string, and seedInt.
 */
export function rerollWorld({
  currentWorld = null,
  cryptoObj = globalThis.crypto,
} = {}) {
  const normalized =
    typeof currentWorld === "string" ? currentWorld.trim().toLowerCase() : null;
  const alternatives = WORLD_IDS.filter((id) => id !== normalized);
  const pool = alternatives.length > 0 ? alternatives : WORLD_IDS;
  const world = pickWeightedWorld(pool, cryptoObj);
  const seed = toSeedHex(cryptoUint32(cryptoObj));
  const seedInt = parseInt(seed, 16) >>> 0;
  return { world, seed, seedInt };
}
