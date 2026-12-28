/**
 * Relation graph between repos: for any repo, its closest repos and why.
 *
 * A link needs a concrete reason: one repo is a fork of, uses, links to or is
 * a companion of the other (repo-x and repo-x-docs), they share rare
 * dependencies or topics, or their texts are about the same rare words.
 * Everyday packages, tooling and generic words never link repos on their own,
 * and edges() caps how many links one repo gets. Deterministic, no new data.
 */
import { buildAnswers } from "./answers.js";
import { dependencyRarity, parseManifests } from "./dependencies.js";
import { buildStopwordSet, cleanReadme, splitIdentifier } from "./text.js";
import { computeTfidf } from "./tfidf.js";

const LIST_MAX = 3;
const MIN_SCORE = 0.2;
const TEXT_MIN = 0.18;

// Words that say nothing about what a repo is about.
const GENERIC_WORDS = new Set(
  (
    "project implementation implement implements simple small tiny minimal tool tools library libraries lib framework " +
    "python javascript typescript rust golang java cpp script scripts app apps application applications data based " +
    "written write page pages website web api cli command line support supports supported feature features provides " +
    "provide allows allow like way work works working first one two three easy fast quick experimental plugin plugins " +
    "package packages module modules output input list user users time number without within via also just can will " +
    "may well get got make makes made want need needs help helps thing things stuff etc see new old latest version " +
    "repo repository repositories github code coding source sources open run runs running built building builds " +
    "useful collection various personal demo demos sample samples example examples template templates test tests " +
    "readme description directory folder files file contains contain included include includes using used uses use " +
    "currently still now today please thanks thank note notes wip available different pure arbitrary py go " +
    "licensed license various many multiple each every other another single own best good great nice better quickly simply"
  ).split(" "),
);

// Name parts too common to tie two repos together.
const GENERIC_NAME = new Set(
  (
    "rust rs python py go golang js node java cpp c lib libs app apps demo demos test tests template templates repository " +
    "repo my the awesome simple tool tools notes note data web site api cli master student project projects paper code " +
    "github io ui llm llms gpt ai ml nn deep neural learning net util utils core plugin plugins example examples new old " +
    "matlab pytorch torch tf tensorflow keras react vue wasm package packages"
  ).split(" "),
);

// Topics that tag a language or a habit, not a subject.
const GENERIC_TOPICS = new Set(
  (
    "python python3 javascript typescript rust golang go java cpp c nodejs node hacktoberfest awesome github cli " +
    "library tool tools api web open-source opensource"
  ).split(" "),
);

// Name suffixes that make a repo a companion of another.
const ROLES = [
  ["docs", /^(docs?|documentation|site|website|web|io|book|guide|manual|tutorial|slides|paper)$/],
  ["demo", /^(demos?|examples?|samples?|playground|showcase)$/],
  ["template", /^(templates?|cookiecutter|boilerplate|starter|skeleton)$/],
  ["tests", /^(tests?|testing|bench|benchmarks?|regression|ci)$/],
  ["copy", /^(backup|archive|mirror|mirrors|snapshot)$/],
  ["plugin", /^(plugins?|ext|extension|extensions|addon|addons)$/],
];

const WEIGHT = { fork: 0.95, uses: 0.85, version: 0.8, companion: 0.8, builds: 0.6, mentions: 0.7, family: 0.35 };
const ROLE_KINDS = ["docs", "demo", "template", "tests", "copy", "plugin", "version", "builds"];
const ORDER = ["fork", "uses", ...ROLE_KINDS, "mentions", "dependency", "topics", "family", "about", "language"];
const CROSS_TEXT_MIN = 0.3;
const STRUCTURAL_KINDS = new Set(["fork", "uses", ...ROLE_KINDS, "mentions", "dependency", "topics", "family"]);

function byName(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function parentName(raw, node) {
  const p = raw?.parent ?? raw?.forkOf ?? raw?.source ?? node?.parent ?? null;
  if (!p) return null;
  if (typeof p === "string") return p;
  return p.full_name ?? p.nameWithOwner ?? p.fullName ?? null;
}

function squash(name) {
  return String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normPkg(name) {
  return String(name ?? "").trim().toLowerCase().replace(/^@/, "").replace(/[_]/g, "-");
}

/** Package names a repo is likely published under: csv for rust-csv, foo for foo.js. */
function packageNames(name) {
  const base = normPkg(name);
  const out = new Set([base]);
  const stripped = base
    .replace(/^(rust|py|python|node|go|lib)-/, "")
    .replace(/(-rs|-py|-js|\.js|-go|-rust|-python)$/, "");
  if (stripped.length >= 3) out.add(stripped);
  return out;
}

function noisyOr(parts) {
  let keep = 1;
  for (const p of parts) keep *= 1 - Math.max(0, Math.min(0.99, p));
  return 1 - keep;
}

// English reason lines; the app translates the same keys (road.*) for the tooltip and card.
const EN = {
  "road.fork": "fork of {list}",
  "road.uses": "uses {list}",
  "road.docs": "docs for {list}",
  "road.demo": "demo of {list}",
  "road.template": "template for {list}",
  "road.tests": "tests for {list}",
  "road.copy": "copy of {list}",
  "road.plugin": "plugin for {list}",
  "road.version": "new version of {list}",
  "road.builds": "builds on {list}",
  "road.mentions": "links to {list}",
  "road.shared": "shared rare deps: {list}",
  "road.topics": "shared topics: {list}",
  "road.family": "same name family: {list}",
  "road.about": "both about {list}",
  "road.readme": "similar README",
  "road.language": "same language",
};

/**
 * One reason in words.
 *
 * Parameters
 * ----------
 * item
 *     { kind, items } from a relation's why.
 * t
 *     Translate function (key, { list }) -> text, with the road.* keys.
 * max
 *     Items to name before "and N more".
 *
 * Returns
 * -------
 * line
 *     Text such as "Uses memchr" (from t), or "" for an unknown kind.
 */
export function reasonLine(item, t, max = LIST_MAX) {
  const kind = item?.kind === "dependency" ? "shared" : item?.kind;
  const key = `road.${kind}`;
  if (!(key in EN)) return "";
  const items = item.items ?? [];
  const head = items.slice(0, max).join(", ");
  const rest = items.length - max;
  return t(key, { list: rest > 0 ? `${head} +${rest}` : head });
}

/**
 * Companion test from names: other is base's docs, demo, template, tests,
 * copy, plugin or next version, or simply builds on it (base-something).
 *
 * Returns
 * -------
 * role
 *     "docs", "demo", "template", "tests", "copy", "plugin", "version",
 *     "builds", or null when the names are not related this way.
 */
export function companionRole(base, other, username = "") {
  return roleFrom(nameShape(base), nameShape(other), squash(username));
}

function nameShape(name) {
  return { tokens: splitIdentifier(name), flat: squash(name) };
}

function roleFrom(b, o, user) {
  const bt = b.tokens;
  const ot = o.tokens;
  const bs = b.flat;
  const os = o.flat;
  if (bs === user || bs.length < 3 || os.length <= bs.length || GENERIC_NAME.has(bs)) return null;
  let rest = null;
  if (bt.length && ot.length > bt.length && bt.every((t, i) => ot[i] === t)) rest = ot.slice(bt.length);
  else if (bt.length === 1 && os.startsWith(bs)) rest = splitIdentifier(os.slice(bs.length));
  else if (bs.length >= 5 && os.endsWith(bs)) rest = [];
  if (!rest) return null;
  if (rest.length && rest.every((t) => /^\d+$/.test(t))) return "version";
  for (const [role, re] of ROLES) if (rest.some((t) => re.test(t))) return role;
  return "builds";
}

/**
 * Normalize common inflectional suffixes on distinctive name tokens.
 *
 * Parameters
 * ----------
 * token
 *     Lowercase identifier token.
 *
 * Returns
 * -------
 * stem
 *     Normalized token when distinctive, or the original token otherwise.
 */
function stemToken(token) {
  if (!token || token.length < 5 || GENERIC_NAME.has(token) || /^\d+$/.test(token)) return token;
  if (token.endsWith("ing") && token.length >= 7) return token.slice(0, -3);
  if (token.endsWith("es") && token.length >= 6) return token.slice(0, -2);
  if (token.endsWith("er") && token.length >= 6) return token.slice(0, -2);
  if (token.endsWith("s") && !/(?:ss|is|us)$/.test(token) && token.length >= 5) return token.slice(0, -1);
  return token;
}

/**
 * Extract adjacent non-generic technical bigrams from token sequences.
 *
 * Parameters
 * ----------
 * segments
 *     Array of raw token arrays from distinct text sources.
 * keepToken
 *     Predicate returning true for informative non-generic tokens.
 *
 * Returns
 * -------
 * bigrams
 *     Array of underscore-joined bigram tokens for TF-IDF weighting.
 */
function extractBigrams(segments, keepToken) {
  const out = [];
  for (const words of segments) {
    for (let i = 0; i < words.length - 1; i += 1) {
      const a = words[i];
      const b = words[i + 1];
      if (a !== b && keepToken(a) && keepToken(b)) out.push(`${a}_${b}`);
    }
  }
  return out;
}

/**
 * Scan lowercased text for repo references following a URL or owner prefix.
 *
 * Parameters
 * ----------
 * text
 *     Lowercased README or description text.
 * prefix
 *     Prefix string to match (for example owner/ or owner.github.io/).
 * selfIndex
 *     Index of the source repository to exclude self-references.
 * lowerIndex
 *     Map of lowercased repo names to node indices.
 * out
 *     Set accumulating matched target node indices.
 */
function scanPrefix(text, prefix, selfIndex, lowerIndex, out) {
  for (let at = text.indexOf(prefix); at >= 0; at = text.indexOf(prefix, at + 1)) {
    const match = /^[a-z0-9_.-]+/.exec(text.slice(at + prefix.length, at + prefix.length + 120));
    if (!match) continue;
    const target = lowerIndex.get(match[0].replace(/\.+$/, "").replace(/\.git$/, ""));
    if (target !== undefined && target !== selfIndex) out.add(target);
  }
}

/**
 * Build the relation graph of a profile.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData from buildAtlasFromRaw or a bundled sample.
 * rawRepos
 *     Optional raw repo records (adds topics, README text, manifests and fork parents).
 * options
 *     Optional { answers } to reuse already built areas.
 *
 * Returns
 * -------
 * relations
 *     { neighbours(repo, k), edgesForArea(areaId, perRepo), edges(perRepo) }.
 *     Each relation is { repo, score, reasons, why } with at least one
 *     concrete reason. reasons are plain English lines, why is
 *     [{ kind, items }] for translated labels (reasonLine). kinds: fork, uses,
 *     docs, demo, template, tests, copy, plugin, version, builds (items: the
 *     main repo), mentions, dependency (rare packages), topics, family
 *     (shared name part), about (shared words), language (never alone).
 */
export function buildRelations(atlas, rawRepos = [], options = {}) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const n = nodes.length;
  const names = nodes.map((node) => node.repoName);
  const index = new Map(names.map((name, i) => [name, i]));
  const rawByName = new Map((rawRepos ?? []).map((r) => [r.name, r]));
  const username = atlas?.username ?? "";
  const owner = username.toLowerCase();
  const stop = buildStopwordSet(username);

  const keepToken = (w) => w.length >= 2 && !/^\d+$/.test(w) && !stop.has(w) && !GENERIC_WORDS.has(w);

  const info = nodes.map((node) => {
    const raw = rawByName.get(node.repoName);
    const deps = raw?.manifests ? parseManifests(raw.manifests) : node.dependencies ?? [];
    const topics = [...new Set((raw?.topics ?? node.topics ?? []).map((t) => String(t).toLowerCase()))];
    const readme = raw?.readme ?? "";
    const description = raw?.description ?? node.description ?? "";
    const prose = [description, readme ? cleanReadme(readme, 1800) : node.readmeExcerpt ?? ""].join(" ");
    const proseWords = splitIdentifier(prose);
    const topicWordLists = topics.map(splitIdentifier);
    const termWordLists = (node.topTerms ?? []).map(splitIdentifier);
    const segments = [proseWords, ...topicWordLists, ...termWordLists];
    const unigrams = segments.flat().filter(keepToken);
    const bigrams = extractBigrams(segments, keepToken);
    const tokens = [...unigrams, ...bigrams];
    const nameTokens = [...new Set(splitIdentifier(node.repoName).filter((t) => !stop.has(t)))];
    const nameStems = [...new Set(nameTokens.map(stemToken))];
    return {
      deps: new Set(deps.map(normPkg)),
      topics,
      tokens,
      linkText: `${readme} ${description} ${node.readmeExcerpt ?? ""}`.toLowerCase(),
      nameTokens,
      nameStems,
      clusterId: node.clusterId ?? null,
      fullName: (raw?.fullName ?? `${username}/${node.repoName}`).toLowerCase(),
      parent: (parentName(raw, node) ?? "").toLowerCase(),
      fork: Boolean(raw?.fork ?? node.fork),
      packages: packageNames(node.repoName),
      language: node.language ?? raw?.language ?? null,
    };
  });

  const rarity = dependencyRarity(info.map((x) => [...x.deps]));
  const depMemo = new Map();
  const depInfo = (dep) => {
    let v = depMemo.get(dep);
    if (!v) depMemo.set(dep, (v = { weight: rarity.weight(dep), rare: rarity.rare(dep) }));
    return v;
  };
  const topicDf = new Map();
  for (const x of info) for (const t of x.topics) topicDf.set(t, (topicDf.get(t) ?? 0) + 1);
  const nameDf = new Map();
  for (const x of info) for (const s of x.nameStems) nameDf.set(s, (nameDf.get(s) ?? 0) + 1);
  const text = computeTfidf(info.map((x) => x.tokens));
  const shapes = names.map(nameShape);
  const userFlat = squash(username);

  /** Does repo i use repo j as a package? */
  function uses(i, j) {
    const a = info[i];
    const b = info[j];
    if (b.fork) return false;
    const goPath = `github.com/${owner}/${names[j].toLowerCase()}`;
    for (const dep of a.deps) if (dep === goPath || dep.startsWith(`${goPath}/`)) return true;
    for (const pkg of b.packages) {
      if (!a.deps.has(pkg)) continue;
      // A common word like toml is only trusted between repos of one language.
      const distinctive = pkg.length >= 7 || /[^a-z]/.test(pkg);
      if (distinctive || !a.language || !b.language || a.language === b.language) return true;
    }
    return false;
  }

  // Repos each README or description points at by owner/name, GitHub Pages URL, or backtick sibling name.
  const lowerIndex = new Map(names.map((name, i) => [name.toLowerCase(), i]));
  const pointsAt = info.map((x, i) => {
    const out = new Set();
    if (!owner) return out;
    scanPrefix(x.linkText, `${owner}/`, i, lowerIndex, out);
    scanPrefix(x.linkText, `${owner}.github.io/`, i, lowerIndex, out);
    for (const match of x.linkText.matchAll(/`([a-z0-9][a-z0-9_.-]{3,119})`/g)) {
      const token = match[1].replace(/\.+$/, "");
      if (token.length < 5 || token === owner || GENERIC_NAME.has(token)) continue;
      const target = lowerIndex.get(token);
      if (target !== undefined && target !== i) out.add(target);
    }
    return out;
  });
  const mentions = (i, j) => pointsAt[i].has(j);

  function sharedTerms(i, j) {
    const va = text.vectors[i];
    const vb = text.vectors[j];
    const out = [];
    for (const [term, w] of va) {
      const w2 = vb.get(term);
      if (w2 !== undefined) out.push([term, w * w2]);
    }
    out.sort((x, y) => y[1] - x[1] || byName(x[0], y[0]));
    return out;
  }

  function compute(i, j) {
    const a = info[i];
    const b = info[j];
    const why = [];
    const parts = [];
    const add = (kind, items, weight) => {
      why.push({ kind, items });
      parts.push(weight);
    };

    if (a.parent && a.parent === b.fullName) add("fork", [names[j]], WEIGHT.fork);
    else if (b.parent && b.parent === a.fullName) add("fork", [names[i]], WEIGHT.fork);

    const used = [];
    if (uses(i, j)) used.push(names[j]);
    if (uses(j, i)) used.push(names[i]);
    if (used.length) add("uses", used.sort(byName), WEIGHT.uses);

    const roleAB = roleFrom(shapes[i], shapes[j], userFlat);
    const roleBA = roleAB ? null : roleFrom(shapes[j], shapes[i], userFlat);
    const role = roleAB ?? roleBA;
    if (role) add(role, [roleAB ? names[i] : names[j]], WEIGHT[role] ?? WEIGHT.companion);

    if (mentions(i, j)) add("mentions", [names[j]], WEIGHT.mentions);
    else if (mentions(j, i)) add("mentions", [names[i]], WEIGHT.mentions);

    let depW = 0;
    let unionW = 0;
    const rareDeps = [];
    for (const dep of new Set([...a.deps, ...b.deps])) {
      const d = depInfo(dep);
      unionW += d.weight;
      if (!a.deps.has(dep) || !b.deps.has(dep)) continue;
      depW += d.weight;
      if (d.rare) rareDeps.push(dep);
    }
    if (rareDeps.length) add("dependency", rareDeps.sort(byName), Math.min(0.7, 0.25 + 0.6 * (depW / Math.max(1e-9, unionW))));

    const topics = a.topics.filter(
      (t) => b.topics.includes(t) && !GENERIC_TOPICS.has(t) && (n < 5 || (topicDf.get(t) ?? 0) <= 0.4 * n),
    );
    if (topics.length) add("topics", topics.sort(byName), Math.min(0.6, 0.25 * topics.length));

    if (!role) {
      const bByStem = new Map();
      for (const t of b.nameTokens) {
        if (t.length < 2 || GENERIC_NAME.has(t) || /^\d+$/.test(t)) continue;
        const s = stemToken(t);
        if (GENERIC_NAME.has(s)) continue;
        if (!bByStem.has(s)) bByStem.set(s, t);
      }
      const rare = [];
      const seen = new Set();
      for (const t of a.nameTokens) {
        if (t.length < 2 || GENERIC_NAME.has(t) || /^\d+$/.test(t)) continue;
        const s = stemToken(t);
        if (GENERIC_NAME.has(s) || seen.has(s)) continue;
        const bt = bByStem.get(s);
        if (!bt) continue;
        const firstMatch = a.nameTokens[0] === t && b.nameTokens[0] === bt;
        if ((nameDf.get(s) ?? 0) <= Math.max(3, 0.15 * n) || firstMatch) {
          seen.add(s);
          rare.push(t === bt ? t : s);
        }
      }
      if (rare.length) add("family", rare, Math.min(0.55, WEIGHT.family + 0.1 * (rare.length - 1)));
    }

    const cos = text.similarityMatrix[i][j] ?? 0;
    if (cos >= TEXT_MIN) {
      // One shared word is a coincidence, two make a subject.
      const allShared = sharedTerms(i, j).map(([t]) => t);
      if (allShared.length >= 2) {
        const covered = new Set();
        const terms = [];
        for (const t of allShared) {
          if (terms.length >= 2) break;
          if (!t.includes("_") && covered.has(t)) continue;
          terms.push(t);
          if (t.includes("_")) for (const part of t.split("_")) covered.add(part);
        }
        if (terms.length < 2) {
          for (const t of allShared) {
            if (terms.length >= 2) break;
            if (!terms.includes(t)) terms.push(t);
          }
        }
        if (terms.length === 2) add("about", terms, Math.min(0.6, cos));
      }
    }

    if (why.length === 0) return null;
    const score = +noisyOr(parts).toFixed(4);
    if (score < MIN_SCORE) return null;
    if (a.language && a.language === b.language) why.push({ kind: "language", items: [a.language] });
    why.sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind));
    return { score, why };
  }

  const cache = new Map();
  function pair(a, b) {
    const i = index.get(a);
    const j = index.get(b);
    const key = i < j ? i * n + j : j * n + i;
    if (!cache.has(key)) cache.set(key, i < j ? compute(i, j) : compute(j, i));
    return cache.get(key);
  }

  function reasonText(item) {
    return reasonLine(item, (key, params) => EN[key].replace("{list}", params.list));
  }

  function relation(a, b) {
    const found = pair(a, b);
    if (!found) return null;
    return { repo: b, score: found.score, reasons: found.why.map(reasonText), why: found.why };
  }

  function neighbours(repo, k = 5, within = null) {
    if (!index.has(repo)) return [];
    const out = [];
    for (const other of names) {
      if (other === repo) continue;
      if (within && !within.has(other)) continue;
      const rel = relation(repo, other);
      if (rel) out.push(rel);
    }
    out.sort((x, y) => y.score - x.score || byName(x.repo, y.repo));
    return out.slice(0, Math.max(0, k));
  }

  function allowCrossCluster(source, target, edge) {
    const ca = info[index.get(source)]?.clusterId;
    const cb = info[index.get(target)]?.clusterId;
    if (ca === undefined || ca === null || cb === undefined || cb === null || ca === cb) return true;
    return edge.why.some((w) => STRUCTURAL_KINDS.has(w.kind)) || edge.score >= CROSS_TEXT_MIN;
  }

  /**
   * Select edges among a set of repos with optional MST backbone and cross-cluster filtering.
   *
   * Parameters
   * ----------
   * members
   *     Set of repository names to consider.
   * perRepo
   *     Target degree cap per repository.
   * options
   *     Optional { useMst, filterCross } flags.
   *
   * Returns
   * -------
   * selected
   *     Array of edge objects with score, why, and plain English reasons.
   */
  function edgesAmong(members, perRepo, { useMst = false, filterCross = false } = {}) {
    const list = [...members].sort(byName);
    const all = [];
    for (let x = 0; x < list.length; x += 1) {
      for (let y = x + 1; y < list.length; y += 1) {
        const found = pair(list[x], list[y]);
        if (!found) continue;
        if (filterCross && !allowCrossCluster(list[x], list[y], found)) continue;
        all.push({ source: list[x], target: list[y], score: found.score, why: found.why });
      }
    }
    all.sort((p, q) => q.score - p.score || byName(p.source, q.source) || byName(p.target, q.target));
    const cap = Math.max(1, perRepo);
    const hardCap = Math.min(4, cap + 1);
    const degree = new Map();
    const deg = (name) => degree.get(name) ?? 0;
    const kept = new Set();
    const keep = (e) => {
      kept.add(e);
      degree.set(e.source, deg(e.source) + 1);
      degree.set(e.target, deg(e.target) + 1);
    };

    if (useMst) {
      const parent = new Map(list.map((name) => [name, name]));
      const find = (x) => {
        let r = x;
        while (parent.get(r) !== r) r = parent.get(r);
        let c = x;
        while (parent.get(c) !== r) {
          const next = parent.get(c);
          parent.set(c, r);
          c = next;
        }
        return r;
      };
      const union = (a, b) => {
        const ra = find(a);
        const rb = find(b);
        if (ra === rb) return false;
        parent.set(ra, rb);
        return true;
      };
      for (const e of all) {
        if (deg(e.source) >= cap || deg(e.target) >= cap) continue;
        if (union(e.source, e.target)) keep(e);
      }
      for (const e of all) {
        if (kept.has(e) || find(e.source) === find(e.target)) continue;
        if (deg(e.source) >= hardCap || deg(e.target) >= hardCap) continue;
        if (union(e.source, e.target)) keep(e);
      }
    }

    for (const e of all) {
      if (kept.has(e)) continue;
      if (deg(e.source) < cap && deg(e.target) < cap) keep(e);
    }
    for (const e of all) {
      if (kept.has(e) || (deg(e.source) > 0 && deg(e.target) > 0)) continue;
      if (deg(e.source) <= cap && deg(e.target) <= cap && deg(e.source) < 4 && deg(e.target) < 4) keep(e);
    }
    return all.filter((e) => kept.has(e)).map((e) => ({ ...e, reasons: e.why.map(reasonText) }));
  }

  let areas = null;
  function areaList() {
    if (!areas) {
      areas = (options.answers ?? buildAnswers(atlas, { repos: rawRepos ?? [], referenceDate: options.referenceDate })).areas ?? [];
    }
    return areas;
  }

  function edgesForArea(areaId, perRepo = 3) {
    const area = areaList().find((a) => a.id === areaId);
    if (!area) return [];
    return edgesAmong(new Set((area.repos ?? []).filter((name) => index.has(name))), perRepo, { useMst: true });
  }

  function edges(perRepo = 3) {
    return edgesAmong(new Set(names), perRepo, { filterCross: true });
  }

  return { neighbours: (repo, k = 5) => neighbours(repo, k), edgesForArea, edges };
}
