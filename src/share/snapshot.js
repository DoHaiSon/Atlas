/**
 * Share snapshots: a small, versioned copy of exactly what the city needs,
 * so someone without the owner's token can open the same city and year.
 *
 * The snapshot never holds a token, README text or raw API data. It travels
 * in the link fragment (``#s=``, never sent to any server) as base64url of
 * deflate-raw JSON, or as a downloaded ``atlas-snapshot.json`` file.
 * Everything read back is checked before use: schema, version, sizes,
 * string lengths, number ranges, and no ``<`` or ``>`` in any text.
 */

import REPO_TYPES from "../rules/repo-types.json" with { type: "json" };
import { profileSeed } from "../semantic/clustering.js";
import { monthKey, parseMonthKey } from "../semantic/months.js";

export const SNAPSHOT_VERSION = 1;
/** Longest link we hand out; longer ones break in chat apps. */
export const MAX_LINK_CHARS = 8000;
/** Biggest decoded snapshot we accept (bytes of JSON). */
export const MAX_SNAPSHOT_BYTES = 3_000_000;
export const MAX_REPOS = 500;
export const SNAPSHOT_FILE = "atlas-snapshot.json";
/** Hosts a ``?snapshot=`` link may load a snapshot file from. */
export const SNAPSHOT_HOSTS = new Set([
  "raw.githubusercontent.com",
  "gist.githubusercontent.com",
  "cdn.jsdelivr.net",
]);

const TYPE_LABELS = new Map(REPO_TYPES.map((r) => [r.id, r.label]));
const PRIVATE_NAME = "Private repo";
const PRIVATE_AREA = "Private";

const LIMITS = {
  name: 100,
  desc: 300,
  label: 120,
  word: 60,
  lang: 40,
  url: 300,
  date: 40,
  heading: 80,
};

const STAT_SCALARS = [
  "followers",
  "publicRepos",
  "accountCreatedAt",
  "totalStars",
  "totalForks",
  "repoCount",
  "totalPRs",
  "mergedPRs",
  "totalIssues",
  "openIssues",
  "totalCommits",
  "totalReviews",
  "currentStreak",
  "longestStreak",
];

// ---------------------------------------------------------------- helpers

/** Plain text for the snapshot: no angle brackets or control characters, capped. */
function cleanText(value, max) {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return value.replace(/[<>\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Strings from a list, cleaned and capped. */
function cleanList(list, count, max) {
  if (!Array.isArray(list)) return [];
  return list.map((v) => cleanText(String(v ?? ""), max)).filter(Boolean).slice(0, count);
}

/** Round to a few decimals so the JSON stays short. */
function round(value, digits = 3) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** The day part (YYYY-MM-DD) of a date, or "" when it is not a date. */
function day(value) {
  const ms = Date.parse(String(value ?? ""));
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : "";
}

/** A http(s) URL string, or null. */
function cleanUrl(value) {
  if (typeof value !== "string" || !value.trim() || value.length > LIMITS.url) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const text = url.toString();
    return /[<>"'\s]/.test(text) ? null : text;
  } catch {
    return null;
  }
}

/** True when the atlas lists at least one private repo. */
export function hasPrivateRepos(atlas) {
  return Boolean(atlas?.nodes?.some((n) => n?.private));
}

/** Compact the profile stats: numbers, dates, language shares and rank only. */
function packStats(stats) {
  if (!stats || typeof stats !== "object") return null;
  const out = {};
  for (const key of STAT_SCALARS) {
    const v = stats[key]?.value;
    if (typeof v === "number" && Number.isFinite(v)) out[key] = { value: v, complete: stats[key].complete !== false };
    else if (typeof v === "string" && v.length <= LIMITS.date) out[key] = { value: v, complete: stats[key].complete !== false };
  }
  for (const key of ["contributionsByYear", "languages"]) {
    const v = stats[key]?.value;
    if (!v || typeof v !== "object") continue;
    const entries = Object.entries(v)
      .filter(([k, n]) => typeof n === "number" && Number.isFinite(n) && k.length <= LIMITS.lang)
      .slice(0, 40)
      .map(([k, n]) => [cleanText(k, LIMITS.lang), n]);
    out[key] = { value: Object.fromEntries(entries), complete: stats[key].complete !== false };
  }
  if (Array.isArray(stats.topLanguages)) {
    out.topLanguages = stats.topLanguages.slice(0, 10).map((l) => ({
      name: cleanText(String(l?.name ?? ""), LIMITS.lang),
      bytes: Math.max(0, Math.round(Number(l?.bytes) || 0)),
      share: round(l?.share, 4),
    }));
  }
  if (stats.rank && typeof stats.rank === "object") {
    out.rank = {
      available: Boolean(stats.rank.available),
      level: cleanText(String(stats.rank.level ?? ""), 4) || null,
      percentile: round(stats.rank.percentile, 2),
      reason: null,
    };
  }
  return out;
}

// ---------------------------------------------------------------- build

/**
 * Build the share snapshot for a loaded atlas.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData shown on screen (overrides applied).
 * options
 *     ``view`` { year (a year or a month, months.js), repo, area }, ``play`` (play the timeline on open),
 *     ``includePrivate`` (keep private repo names), ``sharedAt`` (ISO date).
 *
 * Returns
 * -------
 * Plain snapshot object, ready for ``encodeSnapshot`` or a file.
 */
export function buildSnapshot(atlas, { view = {}, play = false, includePrivate = false, lean = false, sharedAt = new Date().toISOString() } = {}) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes.slice(0, MAX_REPOS) : [];
  const hide = (n) => Boolean(n?.private) && !includePrivate;
  const names = new Map();
  let hidden = 0;
  nodes.forEach((n, i) => {
    const real = String(n.repoName ?? "");
    names.set(real, hide(n) ? `${PRIVATE_NAME} ${++hidden}` : cleanText(real, LIMITS.name) || `repo-${i + 1}`);
  });
  const nameOf = (real) => names.get(String(real ?? "")) ?? null;
  const indexOf = new Map(nodes.map((n, i) => [String(n.repoName), i]));

  const packed = nodes.map((n) => {
    const secret = hide(n);
    const o = {
      n: nameOf(n.repoName),
      c: Number.isInteger(n.clusterId) ? n.clusterId : -1,
      x: round(n.x),
      y: round(n.y),
      s: round(n.size),
      b: round(n.brightness),
    };
    const put = (key, value) => {
      if (value === null || value === undefined || value === "" || value === false || value === 0) return;
      if (Array.isArray(value) && value.length === 0) return;
      o[key] = value;
    };
    put("u", n.isUncertain ? 1 : 0);
    put("h", cleanText(n.shape, LIMITS.word));
    put("l", cleanText(n.language, LIMITS.lang));
    put("t", cleanText(n.typeId, LIMITS.word));
    if (TYPE_LABELS.get(n.typeId) !== n.typeLabel) put("tl", cleanText(n.typeLabel, LIMITS.word));
    put("p", day(n.pushedAt));
    put("cr", day(n.createdAt));
    put("st", Math.max(0, Math.round(Number(n.stars) || 0)));
    put("f", Math.max(0, Math.round(Number(n.forks) || 0)));
    put("oi", Math.max(0, Math.round(Number(n.openIssues) || 0)));
    put("li", cleanText(n.license, LIMITS.lang));
    put("a", n.archived ? 1 : 0);
    put("fk", n.fork ? 1 : 0);
    put("hr", n.hasReadme ? 1 : 0);
    if (Number.isFinite(n.commitCount)) o.cc = Math.max(0, Math.round(n.commitCount));
    if (n.private) o.pv = 1;
    if (!secret) {
      put("tp", cleanList(n.topics, 3, LIMITS.word));
      put("hp", cleanUrl(n.homepage));
      put("rh", cleanList(n.readmeHeadings, 8, LIMITS.heading));
      if (!lean) {
        put("d", cleanText(n.description, LIMITS.desc));
        put("tt", cleanList(n.topTerms, 6, LIMITS.word));
        put("dp", cleanList(n.dependencies, 10, LIMITS.heading));
      }
    }
    return o;
  });

  const clusters = (Array.isArray(atlas?.clusters) ? atlas.clusters : []).slice(0, 60).map((c) => {
    const members = nodes.filter((n) => n.clusterId === c.id);
    const allHidden = members.length > 0 && members.every(hide);
    return [
      Number.isInteger(c.id) ? c.id : 0,
      allHidden ? PRIVATE_AREA : cleanText(c.label, LIMITS.label),
      allHidden ? [] : cleanList(c.keywords, 6, LIMITS.word),
      round(c.centroid?.x),
      round(c.centroid?.y),
      c.isDormant ? 1 : 0,
      c.isUncertain ? 1 : 0,
      cleanText(c.lastPushedAt, LIMITS.date),
      round(c.confidence, 2),
    ];
  });

  const snap = {
    atlasSnapshot: SNAPSHOT_VERSION,
    u: cleanText(atlas?.username, 39),
    at: cleanText(sharedAt, LIMITS.date),
    g: cleanText(atlas?.generatedAt, LIMITS.date),
    n: packed,
    c: clusters,
    // The owner's world seed, taken before names are hidden.
    sd: profileSeed(atlas),
  };
  const st = packStats(atlas?.stats);
  if (st) snap.st = st;

  // Similarity between repos, upper triangle as whole percents.
  const sim = atlas?.similarityMatrix;
  if (!lean && Array.isArray(sim) && sim.length === atlas.nodes.length && nodes.length === atlas.nodes.length) {
    const tri = [];
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) tri.push(Math.max(0, Math.min(100, Math.round((Number(sim[i]?.[j]) || 0) * 100))));
    }
    snap.sim = tri;
  }
  const dep = [];
  for (const e of atlas?.dependencyEdges ?? []) {
    const i = indexOf.get(String(e.source));
    const j = indexOf.get(String(e.target));
    if (i === undefined || j === undefined) continue;
    const shared = hide(nodes[i]) || hide(nodes[j]) ? [] : cleanList(e.sharedDeps, 10, LIMITS.heading);
    dep.push([i, j, Math.round((Number(e.jaccard) || 0) * 100), shared]);
  }
  if (dep.length && !lean) snap.dep = dep.slice(0, 2000);
  const br = [];
  for (const b of atlas?.bridgeRepos ?? []) {
    const i = indexOf.get(String(b.repoName));
    if (i === undefined) continue;
    br.push([i, b.primaryClusterId, b.secondaryClusterId]);
  }
  if (br.length) snap.br = br.slice(0, 50);
  const dup = [];
  for (const d of atlas?.duplicatePairs ?? []) {
    const i = indexOf.get(String(d.repoA));
    const j = indexOf.get(String(d.repoB));
    if (i === undefined || j === undefined) continue;
    dup.push([i, j, Math.round((Number(d.similarity) || 0) * 100)]);
  }
  if (dup.length) snap.dup = dup.slice(0, 200);

  const v = {};
  if (Number.isInteger(view?.year)) v.y = view.year;
  else if (Number.isFinite(view?.year) && view.year > 0) v.m = monthKey(view.year);
  if (view?.repo && names.has(String(view.repo))) v.r = nameOf(view.repo);
  else if (typeof view?.area === "string" && AREA_RE.test(view.area)) v.a = view.area;
  if (play) v.p = 1;
  if (Object.keys(v).length) snap.v = v;
  return snap;
}

// ---------------------------------------------------------------- check and expand

const NAME_RE = /^[\w.\- ]{1,100}$/;
const AREA_RE = /^[\w-]{1,60}$/;
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Collects problems while reading a snapshot. */
function checker() {
  const errors = [];
  const fail = (msg) => {
    if (errors.length < 20) errors.push(msg);
    return undefined;
  };
  const str = (value, max, path, { optional = true } = {}) => {
    if (value === undefined || value === null) return optional ? "" : fail(`${path} is missing.`);
    if (typeof value !== "string") return fail(`${path} must be text.`);
    if (value.length > max) return fail(`${path} is too long.`);
    if (/[<>]/.test(value)) return fail(`${path} has < or >.`);
    return value;
  };
  const num = (value, min, max, path, { optional = true, int = false } = {}) => {
    if (value === undefined || value === null) return optional ? 0 : fail(`${path} is missing.`);
    if (typeof value !== "number" || !Number.isFinite(value)) return fail(`${path} must be a number.`);
    if (int && !Number.isInteger(value)) return fail(`${path} must be a whole number.`);
    if (value < min || value > max) return fail(`${path} is out of range.`);
    return value;
  };
  const list = (value, count, max, path) => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > count) return fail(`${path} must be a short list.`) ?? [];
    return value.map((v, i) => str(v, max, `${path}[${i}]`, { optional: false }) ?? "");
  };
  const date = (value, path) => {
    const s = str(value, LIMITS.date, path);
    if (s && !Number.isFinite(Date.parse(s))) return fail(`${path} is not a date.`) ?? "";
    return s ?? "";
  };
  return { errors, fail, str, num, list, date };
}

/** True when a parsed JSON value looks like a share snapshot. */
export function isSnapshotData(data) {
  return Boolean(data && typeof data === "object" && !Array.isArray(data) && "atlasSnapshot" in data);
}

/**
 * Check a parsed snapshot and expand it into the AtlasData the city uses.
 *
 * Parameters
 * ----------
 * data
 *     Parsed snapshot object.
 *
 * Returns
 * -------
 * { ok, errors, atlas, view: { year, repo, area }, play, sharedAt, username }.
 */
export function expandSnapshot(data) {
  const bad = (errors) => ({ ok: false, errors, atlas: null, view: null, play: false, sharedAt: null, username: null });
  if (!isSnapshotData(data)) return bad(["Not an Atlas snapshot."]);
  if (data.atlasSnapshot !== SNAPSHOT_VERSION) return bad(["This snapshot needs a newer Atlas."]);
  const ck = checker();
  const { errors, fail, str, num, list, date } = ck;

  const username = str(data.u, 39, "u", { optional: false });
  if (username !== undefined && !LOGIN_RE.test(username)) fail("u is not a GitHub name.");
  const sharedAt = date(data.at, "at");
  const seed = data.sd === undefined ? null : num(data.sd, 0, 0xffffffff, "sd", { int: true });
  const generatedAt = date(data.g, "g");

  if (!Array.isArray(data.n) || data.n.length === 0) return bad(["The snapshot has no repos."]);
  if (data.n.length > MAX_REPOS) return bad(["The snapshot has too many repos."]);
  if (!Array.isArray(data.c) || data.c.length === 0 || data.c.length > 60) return bad(["The snapshot has no areas."]);

  const clusters = data.c.map((c, i) => {
    if (!Array.isArray(c)) return fail(`c[${i}] must be a list.`) ?? null;
    return {
      id: num(c[0], -1, 1000, `c[${i}].id`, { optional: false, int: true }),
      isUncertain: c[6] === 1,
      keywords: list(c[2], 8, LIMITS.word, `c[${i}].keywords`),
      label: str(c[1], LIMITS.label, `c[${i}].label`) ?? "",
      confidence: num(c[8], 0, 1, `c[${i}].confidence`) ?? 0,
      centroid: { x: num(c[3], -10, 10, `c[${i}].x`) ?? 0, y: num(c[4], -10, 10, `c[${i}].y`) ?? 0 },
      lastPushedAt: date(c[7], `c[${i}].lastPushedAt`),
      isDormant: c[5] === 1,
      repoNames: [],
    };
  });
  const clusterIds = new Set(clusters.filter(Boolean).map((c) => c.id));
  if (clusterIds.size !== clusters.length) fail("Area ids repeat.");

  const seen = new Set();
  const nodes = data.n.map((o, i) => {
    const p = `n[${i}]`;
    if (!o || typeof o !== "object" || Array.isArray(o)) return fail(`${p} must be an object.`) ?? null;
    const name = str(o.n, LIMITS.name, `${p}.name`, { optional: false });
    if (name !== undefined && !NAME_RE.test(name)) fail(`${p}.name has odd characters.`);
    if (seen.has(name)) fail(`${p}.name repeats.`);
    seen.add(name);
    const clusterId = num(o.c, -1, 1000, `${p}.area`, { optional: false, int: true });
    if (clusterId !== undefined && !clusterIds.has(clusterId)) fail(`${p}.area is unknown.`);
    const isPrivate = o.pv === 1;
    const hidden = isPrivate && typeof name === "string" && name.startsWith(`${PRIVATE_NAME} `);
    const homepage = o.hp === undefined ? null : cleanUrl(str(o.hp, LIMITS.url, `${p}.homepage`));
    if (o.hp !== undefined && !homepage) fail(`${p}.homepage is not a web address.`);
    const node = {
      repoName: name,
      clusterId,
      isUncertain: o.u === 1,
      x: num(o.x, -10, 10, `${p}.x`),
      y: num(o.y, -10, 10, `${p}.y`),
      size: num(o.s, 0, 100, `${p}.size`),
      brightness: num(o.b, 0, 1, `${p}.brightness`),
      shape: str(o.h, LIMITS.word, `${p}.shape`) || "cube",
      language: str(o.l, LIMITS.lang, `${p}.language`) || null,
      typeId: str(o.t, LIMITS.word, `${p}.type`) || "other",
      typeLabel: str(o.tl, LIMITS.word, `${p}.typeLabel`) || TYPE_LABELS.get(o.t) || "",
      typeConfidence: 0,
      typeEvidence: [],
      hasReadme: o.hr === 1,
      topTerms: list(o.tt, 6, LIMITS.word, `${p}.terms`),
      dependencies: list(o.dp, 10, LIMITS.heading, `${p}.deps`),
      agentContributors: 0,
      htmlUrl: hidden || !username ? null : `https://github.com/${username}/${encodeURIComponent(name ?? "")}`,
      homepage,
      topics: list(o.tp, 3, LIMITS.word, `${p}.topics`),
      fork: o.fk === 1,
      pushedAt: date(o.p, `${p}.pushedAt`),
      createdAt: date(o.cr, `${p}.createdAt`),
      description: str(o.d, LIMITS.desc, `${p}.description`) || "",
      stars: num(o.st, 0, 1e8, `${p}.stars`, { int: true }),
      forks: num(o.f, 0, 1e8, `${p}.forks`, { int: true }),
      openIssues: num(o.oi, 0, 1e8, `${p}.issues`, { int: true }),
      license: str(o.li, LIMITS.lang, `${p}.license`) || null,
      archived: o.a === 1,
      readmeExcerpt: "",
      private: isPrivate,
    };
    const headings = list(o.rh, 8, LIMITS.heading, `${p}.headings`);
    if (headings.length) node.readmeHeadings = headings;
    if (o.cc !== undefined) node.commitCount = num(o.cc, 0, 1e9, `${p}.commits`, { int: true });
    return node;
  });
  if (errors.length) return bad(errors);

  for (const c of clusters) c.repoNames = nodes.filter((n) => n.clusterId === c.id).map((n) => n.repoName);

  const n = nodes.length;
  const idx = (v, path) => (Number.isInteger(v) && v >= 0 && v < n ? v : fail(`${path} points nowhere.`));
  let similarityMatrix = [];
  if (data.sim !== undefined) {
    if (!Array.isArray(data.sim) || data.sim.length !== (n * (n - 1)) / 2) {
      fail("sim has the wrong size.");
    } else {
      similarityMatrix = Array.from({ length: n }, (_, i) => {
        const row = new Array(n).fill(0);
        row[i] = 1;
        return row;
      });
      let k = 0;
      for (let i = 0; i < n; i += 1) {
        for (let j = i + 1; j < n; j += 1) {
          const v = num(data.sim[k], 0, 100, `sim[${k}]`, { optional: false }) ?? 0;
          similarityMatrix[i][j] = v / 100;
          similarityMatrix[j][i] = v / 100;
          k += 1;
        }
      }
    }
  }
  const pairs = (key, max) => {
    const v = data[key];
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > max) return fail(`${key} must be a short list.`) ?? [];
    return v.filter((e) => Array.isArray(e) || fail(`${key} entry must be a list.`));
  };
  const dependencyEdges = pairs("dep", 2000).map((e, k) => {
    const i = idx(e[0], `dep[${k}]`);
    const j = idx(e[1], `dep[${k}]`);
    return {
      source: nodes[i]?.repoName,
      target: nodes[j]?.repoName,
      sharedDeps: list(e[3], 10, LIMITS.heading, `dep[${k}].deps`),
      jaccard: (num(e[2], 0, 100, `dep[${k}].score`) ?? 0) / 100,
    };
  });
  const bridgeRepos = pairs("br", 50).map((e, k) => {
    const i = idx(e[0], `br[${k}]`);
    const a = num(e[1], -1, 1000, `br[${k}].a`, { optional: false, int: true });
    const b = num(e[2], -1, 1000, `br[${k}].b`, { optional: false, int: true });
    if (!clusterIds.has(a) || !clusterIds.has(b)) fail(`br[${k}] area is unknown.`);
    return { repoName: nodes[i]?.repoName, primaryClusterId: a, secondaryClusterId: b };
  });
  const duplicatePairs = pairs("dup", 200).map((e, k) => ({
    repoA: nodes[idx(e[0], `dup[${k}]`)]?.repoName,
    repoB: nodes[idx(e[1], `dup[${k}]`)]?.repoName,
    similarity: (num(e[2], 0, 100, `dup[${k}].score`) ?? 0) / 100,
  }));
  const stats = expandStats(data.st, ck);

  const v = data.v && typeof data.v === "object" && !Array.isArray(data.v) ? data.v : {};
  let year = v.y === undefined ? null : num(v.y, 1990, 2200, "v.year", { int: true });
  if (v.m !== undefined) {
    const month = parseMonthKey(typeof v.m === "string" ? v.m : "");
    if (month === null || month < 1990 || month > 2200) fail("v.month must be a month like 2021-03.");
    else year = month;
  }
  const repo = v.r === undefined ? null : str(v.r, LIMITS.name, "v.repo");
  const area = v.a === undefined ? null : str(v.a, 60, "v.area");
  if (area && !AREA_RE.test(area)) fail("v.area has odd characters.");
  if (errors.length) return bad(errors);

  const atlas = {
    schemaVersion: "1.1.0",
    username,
    generatedAt: generatedAt || sharedAt || "",
    embeddingModel: null,
    usedEmbeddings: false,
    method: "snapshot",
    seed: 42,
    rateLimit: null,
    disclaimer: "",
    summary: "",
    repoCount: n,
    stats,
    nodes,
    clusters,
    dependencyEdges,
    bridgeRepos,
    duplicatePairs,
    topicFlow: [],
    findings: [],
    similarityMatrix,
    snapshot: { sharedAt },
  };
  if (Number.isInteger(seed)) atlas.profileSeed = seed;
  return {
    ok: true,
    errors: [],
    atlas,
    view: {
      year: Number.isFinite(year) ? year : null,
      repo: repo && seen.has(repo) ? repo : null,
      area: area || null,
    },
    play: v.p === 1,
    sharedAt,
    username,
  };
}

/** Read the stats block of a snapshot, keeping only known, checked fields. */
function expandStats(st, { str, num, fail }) {
  if (st === undefined || st === null) return {};
  if (typeof st !== "object" || Array.isArray(st)) return fail("st must be an object.") ?? {};
  const out = {};
  for (const key of STAT_SCALARS) {
    const e = st[key];
    if (!e) continue;
    const value = typeof e.value === "string" ? str(e.value, LIMITS.date, `st.${key}`) : num(e.value, 0, 1e12, `st.${key}`);
    out[key] = { value, source: "snapshot", complete: e.complete !== false };
  }
  for (const key of ["contributionsByYear", "languages"]) {
    const e = st[key];
    if (!e) continue;
    if (!e.value || typeof e.value !== "object" || Array.isArray(e.value) || Object.keys(e.value).length > 40) {
      fail(`st.${key} must be a short map.`);
      continue;
    }
    const value = {};
    for (const [k, n] of Object.entries(e.value)) {
      const name = str(k, LIMITS.lang, `st.${key} name`);
      if (name) value[name] = num(n, 0, 1e15, `st.${key}.${name}`) ?? 0;
    }
    out[key] = { value, source: "snapshot", complete: e.complete !== false };
  }
  if (st.topLanguages !== undefined) {
    if (!Array.isArray(st.topLanguages) || st.topLanguages.length > 10) fail("st.topLanguages must be a short list.");
    else {
      out.topLanguages = st.topLanguages.map((l, i) => ({
        name: str(l?.name, LIMITS.lang, `st.topLanguages[${i}]`) || "",
        bytes: num(l?.bytes, 0, 1e15, `st.topLanguages[${i}].bytes`) ?? 0,
        share: num(l?.share, 0, 1, `st.topLanguages[${i}].share`) ?? 0,
      }));
    }
  }
  if (st.rank && typeof st.rank === "object") {
    out.rank = {
      available: st.rank.available === true,
      level: str(st.rank.level, 4, "st.rank.level") || null,
      percentile: num(st.rank.percentile, 0, 100, "st.rank.percentile") ?? 0,
      reason: null,
    };
  }
  return out;
}

// ---------------------------------------------------------------- encode and decode

/** Bytes to base64url without padding. */
function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** base64url text to bytes, or null when it is not base64url. */
function fromBase64Url(text) {
  if (typeof text !== "string" || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Read a stream fully, stopping once it passes ``max`` bytes. */
async function readCapped(stream, max) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new Error("The snapshot is too big.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * Compress a snapshot into the text that follows ``#s=``.
 *
 * Parameters
 * ----------
 * snapshot
 *     Object from ``buildSnapshot``.
 *
 * Returns
 * -------
 * Promise of base64url text.
 */
export async function encodeSnapshot(snapshot) {
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return toBase64Url(await readCapped(stream, MAX_SNAPSHOT_BYTES));
}

/**
 * Turn ``#s=`` text back into a parsed snapshot object (not yet checked).
 *
 * Parameters
 * ----------
 * text
 *     base64url text from the link.
 *
 * Returns
 * -------
 * Promise of the parsed object. Throws on bad or oversized input.
 */
export async function decodeSnapshot(text) {
  if (typeof text !== "string" || text.length > MAX_SNAPSHOT_BYTES) throw new Error("The snapshot link is too long.");
  const bytes = fromBase64Url(text);
  if (!bytes) throw new Error("The snapshot link is broken.");
  let json;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    json = new TextDecoder().decode(await readCapped(stream, MAX_SNAPSHOT_BYTES));
  } catch (err) {
    throw new Error(/too big/.test(err?.message) ? err.message : "The snapshot link is broken.");
  }
  try {
    return JSON.parse(json);
  } catch {
    throw new Error("The snapshot link is broken.");
  }
}

/** The ``s`` value of a ``#s=...`` hash, or null. */
export function snapshotFromHash(hash = "") {
  const m = /^#?s=([A-Za-z0-9_-]+)$/.exec(String(hash || "").trim());
  return m ? m[1] : null;
}

/**
 * The ``?snapshot=`` file address of a page link, when it is on an allowed host.
 *
 * Parameters
 * ----------
 * search
 *     ``location.search``.
 *
 * Returns
 * -------
 * https URL string, or null.
 */
export function snapshotUrlFromSearch(search = "") {
  let raw;
  try {
    raw = new URLSearchParams(String(search || "")).get("snapshot");
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || !SNAPSHOT_HOSTS.has(url.hostname) || url.username || url.password || url.port) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Fetch a snapshot file from an allowed host, capped in size.
 *
 * Parameters
 * ----------
 * url
 *     Address from ``snapshotUrlFromSearch``.
 * options
 *     ``fetchImpl`` and ``signal``.
 *
 * Returns
 * -------
 * Promise of the parsed object (not yet checked).
 */
export async function fetchSnapshotFile(url, { fetchImpl = globalThis.fetch, signal } = {}) {
  const safe = snapshotUrlFromSearch(`?snapshot=${encodeURIComponent(url)}`);
  if (!safe) throw new Error("Snapshots load only from GitHub, gists or jsDelivr.");
  const res = await fetchImpl(safe, { signal, credentials: "omit", redirect: "error" });
  if (!res?.ok) throw new Error(`The snapshot file could not be loaded (${res ? res.status : "no response"}).`);
  const bytes = res.body ? await readCapped(res.body, MAX_SNAPSHOT_BYTES) : new TextEncoder().encode(await res.text());
  if (bytes.length > MAX_SNAPSHOT_BYTES) throw new Error("The snapshot is too big.");
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("The snapshot file is not valid JSON.");
  }
}

/**
 * Make the share link for a snapshot, or say that it is too long.
 *
 * Parameters
 * ----------
 * pageUrl
 *     Address of the public Atlas page (index), without a hash.
 * snapshot
 *     Object from ``buildSnapshot``.
 *
 * Returns
 * -------
 * Promise of { url, tooLong, length }.
 */
export async function snapshotLink(pageUrl, snapshot) {
  const encoded = await encodeSnapshot(snapshot);
  const url = `${String(pageUrl).replace(/#.*$/, "")}#s=${encoded}`;
  return { url, tooLong: url.length > MAX_LINK_CHARS, length: url.length };
}

/**
 * Share link for a loaded atlas: the full snapshot when it fits, else a lean
 * one, else ``tooLong`` with the full snapshot for a file download.
 *
 * Parameters
 * ----------
 * pageUrl
 *     Address of the public Atlas page, without a hash.
 * atlas
 *     AtlasData shown on screen.
 * options
 *     Same options as ``buildSnapshot`` (lean aside).
 *
 * Returns
 * -------
 * Promise of { url, tooLong, lean, snapshot } where ``snapshot`` is the full one.
 */
export async function shareSnapshot(pageUrl, atlas, options = {}) {
  const snapshot = buildSnapshot(atlas, { ...options, lean: false });
  const full = await snapshotLink(pageUrl, snapshot);
  if (!full.tooLong) return { url: full.url, tooLong: false, lean: false, snapshot };
  const lean = await snapshotLink(pageUrl, buildSnapshot(atlas, { ...options, lean: true }));
  if (!lean.tooLong) return { url: lean.url, tooLong: false, lean: true, snapshot };
  return { url: null, tooLong: true, lean: false, snapshot };
}
