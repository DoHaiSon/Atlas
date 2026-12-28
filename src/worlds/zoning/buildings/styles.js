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
 * facade: "bands", "grid", "strips", "arched", "sparse", "curtain", "louvers",
 * "chevron", "diagrid", "terraced", "ribbon", "bay".
 * roof: "flat", "gable", "hip", "dome", "sawtooth", "mansard", "spire",
 * "garden", "helipad", "tanks", "clock", "pyramid", "crown", "pagoda",
 * "solar", "lantern", "butterfly", "penthouse", "arch", "spire_twin".
 */
export const STYLE_FAMILIES = Object.freeze({
  brick: Object.freeze({
    facades: ["grid", "grid", "arched", "bay", "ribbon"],
    roofs: ["hip", "mansard", "gable", "garden", "penthouse", "lantern"],
    bodies: [
      "#7c3e2e", "#874a37", "#673124", "#8a6244", "#71382a", "#8e7d67",
      "#944833", "#6e3a2d", "#9d5b42", "#5d2e23", "#845540", "#7b4c3b",
    ],
    glass: "#263646",
    trim: "#8f7e68",
    plinth: "#3c342e",
    balconies: true,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
  glass: Object.freeze({
    facades: ["strips", "curtain", "bands", "diagrid", "ribbon"],
    roofs: ["spire", "flat", "helipad", "garden", "crown", "spire_twin", "penthouse"],
    bodies: [
      "#1e2630", "#242e3b", "#1a222d", "#2c3138", "#232d38", "#2b3542",
      "#202a36", "#313d4d", "#1d2834", "#273342", "#2f3a48", "#1b2430",
    ],
    glass: "#142436",
    trim: "#4e5662",
    plinth: "#262b33",
    balconies: false,
    maxSetbacks: 2,
    footprint: 0.9,
    round: false,
  }),
  industrial: Object.freeze({
    facades: ["bands", "sparse", "louvers", "ribbon"],
    roofs: ["sawtooth", "sawtooth", "tanks", "flat", "solar", "butterfly"],
    bodies: [
      "#484e56", "#54483f", "#41474f", "#5d463a", "#3d434a", "#5f574f",
      "#4c535c", "#58514a", "#393f46", "#645a50", "#454b52", "#524c45",
    ],
    glass: "#24323e",
    trim: "#646b73",
    plinth: "#2b2927",
    balconies: false,
    maxSetbacks: 0,
    footprint: 1.12,
    round: false,
  }),
  stone: Object.freeze({
    facades: ["grid", "bands", "arched", "louvers", "bay"],
    roofs: ["garden", "flat", "mansard", "spire", "pyramid", "crown"],
    bodies: [
      "#7e7668", "#746c5f", "#877f71", "#6b6458", "#625c52", "#7a7163",
      "#8d8578", "#6f685c", "#948c7f", "#5c564d", "#81796c", "#766e61",
    ],
    glass: "#213344",
    trim: "#8c8273",
    plinth: "#3a3631",
    balconies: true,
    maxSetbacks: 2,
    footprint: 1.0,
    round: false,
  }),
  academic: Object.freeze({
    facades: ["arched", "arched", "grid", "bay"],
    roofs: ["dome", "clock", "hip", "mansard", "lantern", "arch"],
    bodies: [
      "#8f7d5e", "#847252", "#885239", "#95856a", "#78674b", "#6b7362",
      "#9b8a6c", "#7f6e50", "#907452", "#6e5f47", "#8a7a5f", "#7a5844",
    ],
    glass: "#2e363a",
    trim: "#96866c",
    plinth: "#423a30",
    balconies: false,
    maxSetbacks: 1,
    footprint: 1.04,
    round: false,
  }),
  utility: Object.freeze({
    facades: ["sparse", "sparse", "bands", "louvers"],
    roofs: ["sawtooth", "tanks", "flat", "solar", "penthouse"],
    bodies: [
      "#47524e", "#525852", "#3f4a46", "#5b625b", "#434c49", "#4f5652",
      "#3b4340", "#5d645e", "#4a534f", "#565d58", "#414845",
    ],
    glass: "#233336",
    trim: "#6b7279",
    plinth: "#2a2f35",
    balconies: false,
    maxSetbacks: 0,
    footprint: 1.06,
    round: false,
  }),
  boutique: Object.freeze({
    facades: ["grid", "arched", "bay", "terraced", "ribbon"],
    roofs: ["mansard", "gable", "garden", "hip", "lantern", "pagoda"],
    bodies: [
      "#835247", "#8f714a", "#536857", "#605568", "#7d5b4e", "#947857",
      "#4e6253", "#6d5c6f", "#8c5f52", "#7c6c56", "#5a6b60", "#765458",
    ],
    glass: "#2a333f",
    trim: "#8f8172",
    plinth: "#3f352e",
    balconies: true,
    maxSetbacks: 1,
    footprint: 0.96,
    round: false,
  }),
  pavilion: Object.freeze({
    facades: ["bands", "strips", "curtain", "louvers"],
    roofs: ["garden", "flat", "dome", "spire", "lantern", "arch"],
    bodies: [
      "#5c6570", "#535c67", "#636c77", "#4d5661", "#68727d", "#48515c",
      "#5f6974", "#555f6b", "#6c7681", "#4f5964", "#5a646f",
    ],
    glass: "#1a2e42",
    trim: "#6a7480",
    plinth: "#323b46",
    balconies: true,
    maxSetbacks: 1,
    footprint: 0.98,
    round: true,
  }),
  plain: Object.freeze({
    facades: ["bands", "grid", "ribbon", "sparse"],
    roofs: ["flat", "hip", "gable", "garden", "penthouse", "solar"],
    bodies: [
      "#5f6873", "#69717a", "#545d68", "#6f695e", "#4e5762", "#636c75",
      "#747c84", "#59626c", "#6a645a", "#4b545e", "#707880", "#5d656f",
    ],
    glass: "#263646",
    trim: "#727a84",
    plinth: "#383e46",
    balconies: false,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
  artdeco: Object.freeze({
    facades: ["chevron", "strips", "arched", "bay"],
    roofs: ["crown", "spire", "spire_twin", "pyramid", "lantern"],
    bodies: [
      "#8b7d65", "#7a6e58", "#96886f", "#645a4a", "#9e8f75", "#706552",
      "#5a5245", "#867760", "#a3947a", "#695e4d", "#8e8068", "#756956",
    ],
    glass: "#1e2a38",
    trim: "#b59d6d",
    plinth: "#36312a",
    balconies: true,
    maxSetbacks: 2,
    footprint: 0.94,
    round: false,
  }),
  brutalist: Object.freeze({
    facades: ["grid", "louvers", "sparse", "terraced"],
    roofs: ["flat", "butterfly", "penthouse", "tanks", "helipad"],
    bodies: [
      "#6e6d68", "#62615c", "#7a7872", "#595854", "#82807a", "#52514d",
      "#696863", "#74726c", "#5e5d58", "#88867f", "#65645f",
    ],
    glass: "#1f2730",
    trim: "#52504c",
    plinth: "#363532",
    balconies: false,
    maxSetbacks: 2,
    footprint: 1.06,
    round: false,
  }),
  biophilic: Object.freeze({
    facades: ["terraced", "louvers", "ribbon", "curtain"],
    roofs: ["garden", "butterfly", "solar", "flat", "pagoda"],
    bodies: [
      "#5d6d5f", "#6b7667", "#7d7666", "#536455", "#737e6d", "#867e6d",
      "#4f5f51", "#687464", "#798372", "#626e5f", "#8a8272",
    ],
    glass: "#1d3236",
    trim: "#7f8f79",
    plinth: "#3b4239",
    balconies: true,
    maxSetbacks: 2,
    footprint: 1.02,
    round: false,
  }),
  neoclassical: Object.freeze({
    facades: ["arched", "bay", "grid", "chevron"],
    roofs: ["dome", "mansard", "hip", "clock", "arch", "lantern"],
    bodies: [
      "#a49b8d", "#9a9082", "#aea597", "#8f8577", "#b5ac9d", "#857c6f",
      "#9e9587", "#a9a092", "#948a7c", "#b0a798", "#8b8275",
    ],
    glass: "#26333f",
    trim: "#c2b9aa",
    plinth: "#524c44",
    balconies: true,
    maxSetbacks: 1,
    footprint: 1.05,
    round: false,
  }),
  cyberglass: Object.freeze({
    facades: ["diagrid", "curtain", "strips", "chevron"],
    roofs: ["spire_twin", "crown", "spire", "helipad", "pyramid", "arch"],
    bodies: [
      "#182230", "#1e2a3c", "#141c28", "#233247", "#1a2636", "#273850",
      "#16202e", "#202e42", "#2b3e57", "#1b283a", "#24354c", "#151e2b",
    ],
    glass: "#0f2238",
    trim: "#4a6c8e",
    plinth: "#1c2430",
    balconies: false,
    maxSetbacks: 2,
    footprint: 0.9,
    round: false,
  }),
  terracotta: Object.freeze({
    facades: ["arched", "bay", "terraced", "grid"],
    roofs: ["hip", "gable", "pagoda", "garden", "mansard", "lantern"],
    bodies: [
      "#9e5a40", "#a86649", "#8c4d35", "#b27254", "#945239", "#a36146",
      "#80452e", "#ba7b5d", "#975942", "#a6684e", "#874b34",
    ],
    glass: "#27323c",
    trim: "#b89f85",
    plinth: "#4a332a",
    balconies: true,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
  nordic: Object.freeze({
    facades: ["ribbon", "grid", "louvers", "strips"],
    roofs: ["gable", "butterfly", "solar", "flat", "penthouse", "garden"],
    bodies: [
      "#7e848b", "#8a9096", "#6f767e", "#959aa0", "#656c74", "#81878e",
      "#9ca0a4", "#767d84", "#8d8a82", "#727068", "#949088",
    ],
    glass: "#243442",
    trim: "#a6acb2",
    plinth: "#3c4147",
    balconies: true,
    maxSetbacks: 1,
    footprint: 0.98,
    round: false,
  }),
  timber: Object.freeze({
    facades: ["louvers", "terraced", "bay", "ribbon"],
    roofs: ["pagoda", "gable", "butterfly", "garden", "lantern", "solar"],
    bodies: [
      "#8b6543", "#98714e", "#7a5738", "#a47c57", "#825d3d", "#916b48",
      "#6f4e32", "#ad8560", "#866241", "#9a7450", "#765336",
    ],
    glass: "#24323b",
    trim: "#6b4f35",
    plinth: "#3b3027",
    balconies: true,
    maxSetbacks: 1,
    footprint: 1.0,
    round: false,
  }),
  cantilever: Object.freeze({
    facades: ["terraced", "curtain", "diagrid", "ribbon"],
    roofs: ["butterfly", "penthouse", "helipad", "arch", "crown", "flat"],
    bodies: [
      "#363d47", "#414854", "#2e343d", "#4b5360", "#3a414c", "#454d59",
      "#525a67", "#323842", "#48505c", "#3e4550", "#4f5764",
    ],
    glass: "#162638",
    trim: "#687382",
    plinth: "#262b33",
    balconies: true,
    maxSetbacks: 2,
    footprint: 0.96,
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

const PODIUM_STYLES = Object.freeze([
  "colonnade", "cantilever", "stepped", "recessed", "arcade", "none",
]);
const CROWN_STYLES = Object.freeze([
  "fins", "ring", "antenna", "skylight", "pergola", "bevel", "none",
]);
const ROOFTOP_PROPS = Object.freeze([
  "cooling", "satellite", "solar", "greenhouse", "billboard", "watertower", "spire", "none",
]);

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
 *     slateRoof, podiumStyle, crownStyle, accentBand, cornerChamfer,
 *     rooftopProp }.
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
  const podiumStyle = pick(PODIUM_STYLES);
  const crownStyle = pick(CROWN_STYLES);
  const accentBand = next() < 0.45;
  const cornerChamfer = next() < 0.35;
  const rooftopProp = pick(ROOFTOP_PROPS);
  return {
    facade,
    roof,
    body,
    setbacks,
    balconies,
    floorStep,
    columns,
    tint,
    slateRoof,
    podiumStyle,
    crownStyle,
    accentBand,
    cornerChamfer,
    rooftopProp,
  };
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
