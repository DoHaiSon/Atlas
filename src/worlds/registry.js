import { monthKey, parseMonthKey } from "../semantic/months.js";

export const WORLD_META = Object.freeze({
  zoning: Object.freeze({
    id: "zoning",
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
 * Supports #profile=<p>&m=<YYYY-MM>&repo=<name> or &area=<id>, legacy y=<year>
 * and #u=<p>,
 * and comparison links #a=<u1>&b=<u2>. A legacy world or seed is ignored, so
 * old links open the one world with their other keys.
 *
 * Parameters
 * ----------
 * hash
 *     Raw window location hash string with or without a leading hash mark.
 *
 * Returns
 * -------
 * parsed
 *     Object with profile, year, repo, area, compareA and compareB.
 */
export function parseAtlasHash(hash = "") {
  const empty = {
    profile: null,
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
  const repo = pick("repo");
  return {
    profile: pick("profile") ?? pick("u"),
    // A month (m=2021-03) is a fraction of a year (months.js); old links carry y=2021.
    year: parseMonthKey(params.get("m")) ?? parseYear(params.get("y")),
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
 *     Object with optional profile, year, repo, area, compareA and compareB.
 *
 * Returns
 * -------
 * hash
 *     Hash fragment prefixed with #, or an empty string when no fields are set.
 */
export function formatAtlasHash({
  profile = null,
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
  if (Number.isFinite(year) && year > 0) put("m", monthKey(year));
  if (repo) put("repo", repo);
  else put("area", area);
  const encoded = params.toString();
  return encoded ? `#${encoded}` : "";
}

/**
 * Choose the initial profile and view for page load.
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
 *     Object with profile, year, repo, area, compareA and compareB.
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

  return {
    profile,
    year: parsed.year,
    repo: parsed.repo,
    area: parsed.area,
    compareA: parsed.compareA,
    compareB: parsed.compareB,
  };
}
