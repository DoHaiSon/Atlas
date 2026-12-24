/**
 * Relation graph between repos: for any repo, its closest repos and why.
 *
 * Scores reuse the blended similarity already in AtlasData (text plus shared
 * dependencies). When a profile has no matrix, it is rebuilt from the raw repos
 * with the same TF-IDF and dependency code. Embeddings are never recomputed.
 */
import { buildAnswers } from "./answers.js";
import { blendSimilarityMatrices } from "./clustering.js";
import { computeDependencySimilarity, parseManifests } from "./dependencies.js";
import { extractTokens } from "./text.js";
import { computeTfidf } from "./tfidf.js";

const README_SIMILAR = 0.15;
const SHARED_TERMS = 2;
const LIST_MAX = 3;

function byName(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function listText(items) {
  const head = items.slice(0, LIST_MAX).join(", ");
  const rest = items.length - LIST_MAX;
  return rest > 0 ? `${head} and ${rest} more` : head;
}

function parentName(raw) {
  const p = raw?.parent ?? raw?.forkOf ?? raw?.source ?? null;
  if (!p) return null;
  if (typeof p === "string") return p;
  return p.full_name ?? p.nameWithOwner ?? p.fullName ?? null;
}

function readmeSimilarity(names, rawByName) {
  const lists = names.map((name) => {
    const raw = rawByName.get(name);
    if (!raw?.readme) return [];
    return extractTokens({ name: "", description: "", topics: [], readme: raw.readme }, "").tokens;
  });
  if (lists.every((l) => l.length === 0)) return null;
  return computeTfidf(lists).similarityMatrix;
}

function rebuildSimilarity(atlas, names, rawByName) {
  const username = atlas?.username ?? "";
  const docs = names.map((name) => rawByName.get(name) ?? { name });
  const tfidf = computeTfidf(docs.map((repo) => extractTokens({ ...repo, topics: repo.topics ?? [] }, username).tokens));
  const deps = computeDependencySimilarity(names, docs.map((repo) => parseManifests(repo.manifests ?? {})));
  return blendSimilarityMatrices(names.length, tfidf.similarityMatrix, null, deps.matrix);
}

/**
 * Build the relation graph of a profile.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData from buildAtlasFromRaw or a bundled sample.
 * rawRepos
 *     Optional raw repo records (adds topics, README text and fork parents).
 * options
 *     Optional { answers } to reuse already built areas.
 *
 * Returns
 * -------
 * relations
 *     { neighbours(repo, k), edgesForArea(areaId, perRepo), edges(perRepo) }.
 *     Each relation is { repo, score, reasons, why } and has at least one reason
 *     beyond "same language". reasons are plain
 *     English lines, why is [{ kind, items }] for translated labels.
 */
export function buildRelations(atlas, rawRepos = [], options = {}) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const names = nodes.map((n) => n.repoName);
  const index = new Map(names.map((name, i) => [name, i]));
  const rawByName = new Map((rawRepos ?? []).map((r) => [r.name, r]));

  const matrix =
    Array.isArray(atlas?.similarityMatrix) && atlas.similarityMatrix.length === names.length
      ? atlas.similarityMatrix
      : rebuildSimilarity(atlas, names, rawByName);
  const readmeSim = readmeSimilarity(names, rawByName);

  const sharedDeps = new Map();
  for (const edge of atlas?.dependencyEdges ?? []) {
    const key = [edge.source, edge.target].sort(byName).join("\n");
    sharedDeps.set(key, edge.sharedDeps ?? []);
  }

  const fullNameOf = new Map(
    nodes.map((n) => [n.repoName, rawByName.get(n.repoName)?.fullName ?? `${atlas?.username ?? ""}/${n.repoName}`]),
  );

  function why(a, b) {
    const i = index.get(a);
    const j = index.get(b);
    const na = nodes[i];
    const nb = nodes[j];
    const ra = rawByName.get(a);
    const rb = rawByName.get(b);
    const out = [];

    const pa = parentName(ra);
    const pb = parentName(rb);
    if (pa && pa.toLowerCase() === fullNameOf.get(b).toLowerCase()) out.push({ kind: "fork", items: [b] });
    else if (pb && pb.toLowerCase() === fullNameOf.get(a).toLowerCase()) out.push({ kind: "fork", items: [a] });

    const topicsA = new Set((ra?.topics ?? []).map((t) => t.toLowerCase()));
    const topics = [...new Set((rb?.topics ?? []).map((t) => t.toLowerCase()))].filter((t) => topicsA.has(t)).sort(byName);
    if (topics.length > 0) out.push({ kind: "topics", items: topics });

    const deps = sharedDeps.get([a, b].sort(byName).join("\n")) ?? [];
    if (deps.length > 0) out.push({ kind: "dependency", items: [...deps].sort(byName) });

    let readme = false;
    if (readmeSim) readme = readmeSim[i][j] >= README_SIMILAR;
    else {
      const termsA = new Set(na.topTerms ?? []);
      readme = (nb.topTerms ?? []).filter((t) => termsA.has(t)).length >= SHARED_TERMS;
    }
    if (readme) out.push({ kind: "readme", items: [] });

    if (na.language && na.language === nb.language) out.push({ kind: "language", items: [na.language] });
    return out;
  }

  function reasonText(item) {
    switch (item.kind) {
      case "fork":
        return `fork of ${item.items[0]}`;
      case "topics":
        return `shared topics: ${listText(item.items)}`;
      case "dependency":
        return `same dependency: ${listText(item.items)}`;
      case "readme":
        return "similar README";
      default:
        return "same language";
    }
  }

  function relation(a, b) {
    const score = +Math.max(0, Math.min(1, matrix[index.get(a)][index.get(b)] ?? 0)).toFixed(4);
    const items = why(a, b);
    // Every relation states its reason; a bare score or language alone is not one.
    const strong = items.some((item) => item.kind !== "language");
    if (!strong) return null;
    return { repo: b, score, reasons: items.map(reasonText), why: items };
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

  function edgesAmong(members, perRepo) {
    const seen = new Map();
    for (const repo of [...members].sort(byName)) {
      for (const rel of neighbours(repo, perRepo, members)) {
        const [source, target] = [repo, rel.repo].sort(byName);
        const key = `${source}\n${target}`;
        if (!seen.has(key)) seen.set(key, { source, target, score: rel.score, reasons: rel.reasons, why: rel.why });
      }
    }
    return [...seen.values()].sort((x, y) => y.score - x.score || byName(x.source, y.source) || byName(x.target, y.target));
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
    return edgesAmong(new Set((area.repos ?? []).filter((name) => index.has(name))), perRepo);
  }

  function edges(perRepo = 3) {
    return edgesAmong(new Set(names), perRepo);
  }

  return { neighbours: (repo, k = 5) => neighbours(repo, k), edgesForArea, edges };
}
