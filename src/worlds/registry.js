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
 * Layout seed used for every profile, so the same profile is always the same map.
 */
export const LAYOUT_SEED = 42;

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
 * Read a positive whole year from a hash value.
 *
 * Parameters
 * ----------
 * value
 *     Raw string or null.
 *
 * Returns
 * -------
 * year
 *     Year number, or null.
 */
function parseYear(value) {
  if (!value || !/^\d{4}$/.test(value.trim())) return null;
  return Number(value.trim());
}

/**
 * Parse Atlas URL hash parameters into a view object.
 *
 * Supports #profile=<p>&world=<w>&y=<year>&repo=<name> or &area=<id>, legacy
 * #u=<p>, and comparison links #a=<u1>&b=<u2>. A legacy seed is ignored.
 *
 * Parameters
 * ----------
 * hash
 *     Raw window location hash string with or without a leading hash mark.
 *
 * Returns
 * -------
 * parsed
 *     Object with profile, world, year, repo, area, compareA and compareB.
 */
export function parseAtlasHash(hash = "") {
  const empty = {
    profile: null,
    world: null,
    year: null,
    repo: null,
    area: null,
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
  const pick = (key) => {
    const raw = params.get(key);
    return raw && raw.trim() ? raw.trim() : null;
  };
  const world = pick("world");
  const repo = pick("repo");
  return {
    profile: pick("profile") ?? pick("u"),
    world: world ? world.toLowerCase() : null,
    year: parseYear(params.get("y")),
    repo,
    area: repo ? null : pick("area"),
    compareA: pick("a"),
    compareB: pick("b"),
  };
}

/**
 * Serialize the current view into a URL hash fragment.
 *
 * Parameters
 * ----------
 * view
 *     Object with optional profile, world, year, repo, area, compareA and compareB.
 *
 * Returns
 * -------
 * hash
 *     Hash fragment prefixed with #, or an empty string when no fields are set.
 */
export function formatAtlasHash({
  profile = null,
  world = null,
  year = null,
  repo = null,
  area = null,
  compareA = null,
  compareB = null,
} = {}) {
  const params = new URLSearchParams();
  const put = (key, value) => {
    if (value !== null && value !== undefined && String(value).trim()) params.set(key, String(value).trim());
  };
  put("a", compareA);
  put("b", compareB);
  put("profile", profile);
  put("world", world ? String(world).toLowerCase() : null);
  if (Number.isInteger(year)) put("y", year);
  if (repo) put("repo", repo);
  else put("area", area);
  const encoded = params.toString();
  return encoded ? `#${encoded}` : "";
}

/**
 * Choose the initial profile, world and view for page load.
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
 *     Object with profile, world, year, repo, area, compareA and compareB.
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

  return {
    profile,
    world,
    year: parsed.year,
    repo: parsed.repo,
    area: parsed.area,
    compareA: parsed.compareA,
    compareB: parsed.compareB,
  };
}
