/**
 * Plain rules for how a Zoning building looks: one style family per
 * language (facade, roof, palette), a variant inside the family from a hash
 * of the repo name, and the building's size from stars and repo size.
 * No three.js, so every rule is unit-tested without a GPU.
 */

/**
 * Style families. Each lists the facades, roofs and body colours it may use;
 * a building picks one of each from its name hash.
 *
 * facade: "bands" (window ribbons), "grid" (single windows), "strips"
 * (floor-to-top glass), "arched" (tall narrow windows), "sparse" (few small
 * windows). roof: "flat", "gable", "hip", "dome", "sawtooth", "mansard",
 * "spire", "garden", "helipad", "tanks", "clock".
 */
export const STYLE_FAMILIES = Object.freeze({
  brick: Object.freeze({
    facades: ["grid", "grid", "arched"],
    roofs: ["gable", "hip", "garden", "flat"],
    bodies: ["#c8775a", "#e3cfa8", "#9c4a3a", "#d9a066", "#bdb6aa", "#efe8dc"],
    glass: "#fde7b0",
    trim: "#f4e4cf",
    plinth: "#8b6f5c",
    balconies: true,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
  glass: Object.freeze({
    facades: ["strips", "strips", "bands"],
    roofs: ["helipad", "flat", "spire", "garden"],
    bodies: ["#9cc7dd", "#7fb2cf", "#b7d4e3", "#8fbcc9", "#a9b6c4", "#6f9fb3"],
    glass: "#d9f4ff",
    trim: "#e8f3f8",
    plinth: "#64748b",
    balconies: false,
    maxSetbacks: 2,
    footprint: 0.9,
    round: false,
  }),
  industrial: Object.freeze({
    facades: ["bands", "sparse", "bands"],
    roofs: ["sawtooth", "sawtooth", "tanks", "flat"],
    bodies: ["#9aa3ad", "#8a8f96", "#b0a89c", "#7d8794", "#a38b75", "#c2c6cc"],
    glass: "#cfe3ec",
    trim: "#d1d5db",
    plinth: "#57534e",
    balconies: false,
    maxSetbacks: 0,
    footprint: 1.12,
    round: false,
  }),
  stone: Object.freeze({
    facades: ["grid", "bands", "grid"],
    roofs: ["flat", "mansard", "spire", "flat"],
    bodies: ["#d6d0c4", "#c9c2b4", "#e2dccf", "#bdb5a6", "#a9a39a", "#d9c7b0"],
    glass: "#dbeafe",
    trim: "#f5f1ea",
    plinth: "#78716c",
    balconies: false,
    maxSetbacks: 2,
    footprint: 1.0,
    round: false,
  }),
  academic: Object.freeze({
    facades: ["arched", "arched", "grid"],
    roofs: ["dome", "clock", "hip", "gable"],
    bodies: ["#e7d3a8", "#dcc595", "#ead9b8", "#c98f6b", "#d8bf8f", "#b9c2b0"],
    glass: "#fff1c9",
    trim: "#f8eedb",
    plinth: "#9c8a6a",
    balconies: false,
    maxSetbacks: 1,
    footprint: 1.04,
    round: false,
  }),
  utility: Object.freeze({
    facades: ["sparse", "sparse", "bands"],
    roofs: ["tanks", "flat", "sawtooth"],
    bodies: ["#9fb8a4", "#a9b39a", "#8fa79a", "#b5bfa8"],
    glass: "#d1fae5",
    trim: "#e5e7eb",
    plinth: "#4b5563",
    balconies: false,
    maxSetbacks: 0,
    footprint: 1.06,
    round: false,
  }),
  boutique: Object.freeze({
    facades: ["grid", "arched", "grid"],
    roofs: ["mansard", "gable", "garden", "dome"],
    bodies: ["#f2b5c4", "#f6d38a", "#b9dcc2", "#c7b8ea"],
    glass: "#fff7ed",
    trim: "#fffaf3",
    plinth: "#9b8579",
    balconies: true,
    maxSetbacks: 1,
    footprint: 0.96,
    round: false,
  }),
  pavilion: Object.freeze({
    facades: ["bands", "strips"],
    roofs: ["dome", "flat", "spire"],
    bodies: ["#f1f5f9", "#e2e8f0", "#eef2ff", "#ecfeff"],
    glass: "#cffafe",
    trim: "#ffffff",
    plinth: "#94a3b8",
    balconies: false,
    maxSetbacks: 1,
    footprint: 0.98,
    round: true,
  }),
  plain: Object.freeze({
    facades: ["bands", "grid"],
    roofs: ["flat", "hip", "gable"],
    bodies: ["#cbd5e1", "#d4d4d8", "#e2e8f0", "#c7cdd6", "#d6cfc2", "#b8c4cf"],
    glass: "#e0f2fe",
    trim: "#f1f5f9",
    plinth: "#94a3b8",
    balconies: false,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
});

const LANGUAGE_FAMILY = Object.freeze({
  python: "brick",
  "jupyter notebook": "academic",
  r: "academic",
  matlab: "academic",
  julia: "academic",
  tex: "academic",
  markdown: "academic",
  ampl: "academic",
  javascript: "glass",
  typescript: "glass",
  html: "glass",
  css: "glass",
  scss: "glass",
  vue: "glass",
  svelte: "glass",
  astro: "glass",
  c: "industrial",
  "c++": "industrial",
  rust: "industrial",
  go: "industrial",
  zig: "industrial",
  assembly: "industrial",
  cuda: "industrial",
  verilog: "industrial",
  vhdl: "industrial",
  webassembly: "industrial",
  java: "stone",
  kotlin: "stone",
  scala: "stone",
  "c#": "stone",
  "f#": "stone",
  groovy: "stone",
  shell: "utility",
  powershell: "utility",
  dockerfile: "utility",
  makefile: "utility",
  cmake: "utility",
  hcl: "utility",
  nix: "utility",
  "vim script": "utility",
  batchfile: "utility",
  ruby: "boutique",
  php: "boutique",
  perl: "boutique",
  lua: "boutique",
  elixir: "boutique",
  erlang: "boutique",
  haskell: "boutique",
  ocaml: "boutique",
  clojure: "boutique",
  swift: "pavilion",
  dart: "pavilion",
  "objective-c": "pavilion",
  solidity: "pavilion",
});

/**
 * Pick the style family of a language.
 *
 * Parameters
 * ----------
 * language
 *     Primary language from the repo, or null.
 *
 * Returns
 * -------
 * family
 *     Key of STYLE_FAMILIES; "plain" for unknown or missing languages.
 */
export function familyFor(language) {
  if (typeof language !== "string") return "plain";
  return LANGUAGE_FAMILY[language.trim().toLowerCase()] ?? "plain";
}

/**
 * FNV-1a 32-bit hash of a string.
 *
 * Parameters
 * ----------
 * text
 *     Any string.
 *
 * Returns
 * -------
 * hash
 *     Unsigned 32-bit integer.
 */
export function hashString(text) {
  let h = 0x811c9dc5;
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Small deterministic stream from one seed (mulberry32).
 *
 * Parameters
 * ----------
 * seed
 *     Unsigned 32-bit seed.
 *
 * Returns
 * -------
 * next
 *     Function returning numbers in [0, 1).
 */
function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pick one building's variant inside its family from the repo name.
 * The same name and profile seed always give the same building.
 *
 * Parameters
 * ----------
 * repoName
 *     Repo name.
 * family
 *     Key of STYLE_FAMILIES.
 * seedInt
 *     Profile seed as an unsigned 32-bit integer.
 *
 * Returns
 * -------
 * variant
 *     { facade, roof, body, setbacks, balconies, floorStep, columns, tint,
 *     slateRoof }.
 *     floorStep is the storey height, columns the windows per face for 1 unit
 *     of width, tint a lightness shift in [-0.06, 0.06].
 */
export function variantFor(repoName, family, seedInt = 0) {
  const fam = STYLE_FAMILIES[family] ?? STYLE_FAMILIES.plain;
  const next = stream(hashString(repoName) ^ (seedInt >>> 0));
  const pick = (list) => list[Math.floor(next() * list.length) % list.length];
  const facade = pick(fam.facades);
  const roof = pick(fam.roofs);
  const body = pick(fam.bodies);
  const setbacks = Math.floor(next() * (fam.maxSetbacks + 1));
  const balconies = fam.balconies && next() < 0.6;
  const floorStep = +(0.62 + next() * 0.24).toFixed(3);
  const columns = +(1.3 + next() * 0.9).toFixed(3);
  const tint = +((next() - 0.5) * 0.12).toFixed(3);
  const slateRoof = next() < 0.3;
  return { facade, roof, body, setbacks, balconies, floorStep, columns, tint, slateRoof };
}

/**
 * Size one building: height from stars on a log scale plus a little from
 * repo size, footprint from repo size and the family's proportions.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node; reads stars and size (log of KB or commits).
 * family
 *     Key of STYLE_FAMILIES.
 * options
 *     { isBridge, isDormant, jitterX, jitterZ } with jitters in [0, 1).
 *
 * Returns
 * -------
 * dims
 *     { width, depth, height, prominence }.
 */
export function buildingSize(node, family, options = {}) {
  const { isBridge = false, isDormant = false, jitterX = 0.5, jitterZ = 0.5 } = options;
  const fam = STYLE_FAMILIES[family] ?? STYLE_FAMILIES.plain;
  const sizeVal = Math.min(18, Math.max(1, Number(node?.size ?? 7) || 7));
  const stars = Math.max(0, Number(node?.stars ?? 0) || 0);
  const starHeight = Math.log1p(stars) * 0.62;
  const sizeHeight = 1.3 + Math.pow(sizeVal / 12, 1.15) * 2.3;
  const bridgeBoost = isBridge ? 0.55 : 0;
  const dormantScale = isDormant ? 0.72 : 1;
  const height = Math.min(11.2, Math.max(1.35, (sizeHeight + starHeight + bridgeBoost) * dormantScale));

  const baseFoot = Math.min(2.55, Math.max(1.18, 1.18 + (sizeVal - 3) * 0.085 + (isBridge ? 0.32 : 0)));
  const foot = baseFoot * fam.footprint;
  const width = Math.min(2.55, foot * (0.94 + jitterX * 0.22));
  const depth = Math.min(2.55, fam.round ? width : foot * (0.94 + jitterZ * 0.22));
  return {
    width: +width.toFixed(3),
    depth: +depth.toFixed(3),
    height: +height.toFixed(3),
    prominence: sizeVal + starHeight * 1.7 + (isBridge ? 4 : 0),
  };
}
