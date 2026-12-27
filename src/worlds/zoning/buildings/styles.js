/**
 * Plain rules for how a Zoning building looks: one style family per
 * language (facade, roof, palette), a variant inside the family from a hash
 * of the repo name, and the building's size from stars and repo size.
 * No three.js, so every rule is unit-tested without a GPU.
 */

/**
 * Style families. Each lists the facades, roofs and body colours it may use.
 * A building picks one of each from its name hash.
 *
 * facade: "bands" (window ribbons), "grid" (single windows), "strips"
 * (floor-to-top glass), "arched" (tall narrow windows), "sparse" (few small
 * windows). roof: "flat", "gable", "hip", "dome", "sawtooth", "mansard",
 * "spire", "garden", "helipad", "tanks", "clock".
 */
export const STYLE_FAMILIES = Object.freeze({
  brick: Object.freeze({
    facades: ["grid", "grid", "arched"],
    roofs: ["hip", "mansard", "gable", "garden"],
    bodies: ["#a85d46", "#b87054", "#8e4434", "#c29268", "#9e533e", "#cbb89d"],
    glass: "#4b5e70",
    trim: "#e8dfd1",
    plinth: "#7c7065",
    balconies: true,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
  glass: Object.freeze({
    facades: ["strips", "strips", "bands"],
    roofs: ["spire", "flat", "helipad", "garden"],
    bodies: ["#334155", "#3b4c5e", "#2e4052", "#475569", "#3d5060", "#4f6072"],
    glass: "#28455e",
    trim: "#cbd5e1",
    plinth: "#475569",
    balconies: false,
    maxSetbacks: 2,
    footprint: 0.9,
    round: false,
  }),
  industrial: Object.freeze({
    facades: ["bands", "sparse", "bands"],
    roofs: ["sawtooth", "sawtooth", "tanks", "flat"],
    bodies: ["#6d747d", "#7b6c61", "#656d76", "#846858", "#5d656e", "#8f857b"],
    glass: "#3e5260",
    trim: "#b8bec6",
    plinth: "#44403c",
    balconies: false,
    maxSetbacks: 0,
    footprint: 1.12,
    round: false,
  }),
  stone: Object.freeze({
    facades: ["grid", "bands", "grid"],
    roofs: ["garden", "flat", "mansard", "spire"],
    bodies: ["#d2cdc2", "#c8c2b5", "#dad5ca", "#beb7aa", "#b6b0a5", "#cfc6b6"],
    glass: "#3a5368",
    trim: "#ede9e0",
    plinth: "#6c675f",
    balconies: true,
    maxSetbacks: 2,
    footprint: 1.0,
    round: false,
  }),
  academic: Object.freeze({
    facades: ["arched", "arched", "grid"],
    roofs: ["dome", "clock", "hip", "mansard"],
    bodies: ["#d4c29a", "#c9b386", "#c48462", "#d8cba8", "#bfa980", "#aab29e"],
    glass: "#565e5e",
    trim: "#ede4d3",
    plinth: "#7d7260",
    balconies: false,
    maxSetbacks: 1,
    footprint: 1.04,
    round: false,
  }),
  utility: Object.freeze({
    facades: ["sparse", "sparse", "bands"],
    roofs: ["sawtooth", "tanks", "flat"],
    bodies: ["#707e78", "#7c857d", "#66746f", "#8a928a"],
    glass: "#3a5154",
    trim: "#c6ccd2",
    plinth: "#424a52",
    balconies: false,
    maxSetbacks: 0,
    footprint: 1.06,
    round: false,
  }),
  boutique: Object.freeze({
    facades: ["grid", "arched", "grid"],
    roofs: ["mansard", "gable", "garden", "hip"],
    bodies: ["#c98a7c", "#d4b483", "#8ba692", "#9e91a8"],
    glass: "#4f5a68",
    trim: "#efe7dc",
    plinth: "#78685f",
    balconies: true,
    maxSetbacks: 1,
    footprint: 0.96,
    round: false,
  }),
  pavilion: Object.freeze({
    facades: ["bands", "strips"],
    roofs: ["garden", "flat", "dome", "spire"],
    bodies: ["#d9dde2", "#cfd5dc", "#dfe3e8", "#c8d0d8"],
    glass: "#31536b",
    trim: "#f1f5f9",
    plinth: "#64748b",
    balconies: true,
    maxSetbacks: 1,
    footprint: 0.98,
    round: true,
  }),
  plain: Object.freeze({
    facades: ["bands", "grid"],
    roofs: ["flat", "hip", "gable", "garden"],
    bodies: ["#b6bec8", "#c2c7cc", "#a8b2be", "#c4beb3", "#9eaab8", "#b8c0c8"],
    glass: "#43596d",
    trim: "#e2e7ec",
    plinth: "#6b737d",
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
 *     Key of STYLE_FAMILIES, "plain" for unknown or missing languages.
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
  const slateRoof = next() < 0.45;
  return { facade, roof, body, setbacks, balconies, floorStep, columns, tint, slateRoof };
}

/**
 * Size one building: height from stars on a log scale plus a little from
 * repo size, footprint from repo size and the family's proportions.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node, reads stars and size (log of KB or commits).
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
