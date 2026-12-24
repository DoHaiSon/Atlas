import SWARM_QUERY from "../../public/swarm.graphql?raw";
import { fetchViewerGraphql } from "./fetcher.js";
import { normalizeGraphqlResult } from "./graphql-input.js";
import { buildAtlas, buildAtlasFromRaw } from "./index.js";
import { heldTokenValue } from "./token-memory.js";
import { expandSnapshot, isSnapshotData } from "../share/snapshot.js";

/**
 * Mark the atlas nodes of private repos, so Share can leave their names out.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData built from ``repos``.
 * repos
 *     Raw repos with an optional ``private`` flag.
 *
 * Returns
 * -------
 * The same atlas.
 */
export function markPrivateRepos(atlas, repos) {
  const secret = new Set((repos ?? []).filter((r) => r?.private).map((r) => r.name));
  if (secret.size === 0) return atlas;
  for (const node of atlas?.nodes ?? []) {
    if (secret.has(node.repoName)) node.private = true;
  }
  return atlas;
}

/**
 * Open a share snapshot: check it and expand it into AtlasData.
 *
 * Parameters
 * ----------
 * data
 *     Parsed snapshot object.
 *
 * Returns
 * -------
 * Object with ``atlas``, ``source`` ("snapshot"), ``rateLimit`` and ``snapshot``
 * ({ username, sharedAt, view, play }).
 */
function loadSnapshot(data, onStage) {
  onStage?.("repos", "running", { snapshot: true });
  const result = expandSnapshot(data);
  if (!result.ok) {
    const err = new Error(result.errors.join(" "));
    err.kind = "invalid_file";
    onStage?.("repos", "failed", { errors: result.errors });
    throw err;
  }
  onStage?.("repos", "done", { count: result.atlas.nodes.length });
  onStage?.("readmes", "done", { snapshot: true });
  onStage?.("grouping", "done", { clusters: result.atlas.clusters.length });
  const { username, sharedAt, view, play } = result;
  return { atlas: result.atlas, source: "snapshot", rateLimit: null, snapshot: { username, sharedAt, view, play } };
}

/** Settings page that makes a fine-grained token. */
export const TOKEN_SETTINGS_URL = "https://github.com/settings/personal-access-tokens/new";

/**
 * Build the GitHub link that opens the fine-grained token form prefilled:
 * name, description, 1-day expiry, read-only Contents and Metadata.
 * Repository access ("All repositories") cannot be prefilled.
 *
 * Returns
 * -------
 * Prefilled GitHub settings URL.
 */
export function buildTokenCreationUrl() {
  const params = new URLSearchParams({
    name: "Atlas read-only",
    description: "Read-only access for Atlas, used only in your browser",
    expires_in: "1",
    contents: "read",
    metadata: "read",
  });
  return `${TOKEN_SETTINGS_URL}?${params.toString()}`;
}

/**
 * Validate an exported Mode C JSON object against the Atlas input schema.
 *
 * Parameters
 * ----------
 * data
 *     Parsed JSON object from a dropped or selected file.
 *
 * Returns
 * -------
 * Object with ``ok``, ``errors``, and ``normalized`` payload.
 */
export function validateExportJson(data) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, errors: ["File root must be a JSON object."], normalized: null };
  }
  if (typeof data.username !== "string" || !data.username.trim()) {
    errors.push("Missing required non-empty string field: username.");
  }
  if (!Array.isArray(data.repos)) {
    errors.push("Missing required array field: repos.");
  } else if (data.repos.length === 0) {
    errors.push("The repos array is empty.");
  } else {
    data.repos.forEach((repo, idx) => {
      if (!repo || typeof repo !== "object") {
        errors.push(`repos[${idx}] must be an object.`);
      } else if (typeof repo.name !== "string" || !repo.name.trim()) {
        errors.push(`repos[${idx}].name must be a non-empty string.`);
      }
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors, normalized: null };
  }

  const normalizedRepos = data.repos.map((r) => ({
    name: r.name.trim(),
    fullName: `${data.username.trim()}/${r.name.trim()}`,
    description: typeof r.description === "string" ? r.description : "",
    language: typeof r.language === "string" ? r.language : null,
    topics: Array.isArray(r.topics) ? r.topics.filter((t) => typeof t === "string") : [],
    fork: Boolean(r.fork),
    archived: Boolean(r.archived),
    private: Boolean(r.private),
    createdAt: typeof r.created_at === "string" ? r.created_at : "",
    pushedAt: typeof r.pushed_at === "string" ? r.pushed_at : "",
    sizeKB: Number(r.size || 0),
    stargazersCount: Number(r.stargazers_count || 0),
    forksCount: Number(r.forks_count || 0),
    openIssuesCount: Number(r.open_issues_count || 0),
    license: typeof r.license === "string" ? r.license : null,
    htmlUrl: typeof r.html_url === "string" ? r.html_url : `https://github.com/${data.username.trim()}/${r.name.trim()}`,
    homepage: typeof r.homepage === "string" && r.homepage ? r.homepage : null,
    readme: typeof r.readme === "string" ? r.readme : "",
    files: Array.isArray(r.files) ? r.files.filter((f) => typeof f === "string") : [],
    manifests: r.manifests && typeof r.manifests === "object" && !Array.isArray(r.manifests) ? r.manifests : {},
    languages: r.languages && typeof r.languages === "object" && !Array.isArray(r.languages) ? r.languages : {},
  }));

  return {
    ok: true,
    errors: [],
    normalized: {
      username: data.username.trim(),
      user: data.user && typeof data.user === "object" ? data.user : null,
      stats: data.stats && typeof data.stats === "object" ? data.stats : null,
      repos: normalizedRepos,
    },
  };
}

/**
 * Check a dropped profile file: swarm.json (one GraphQL page or a
 * ``--slurp`` array of pages), the older atlas-input.json export, or a
 * share snapshot (atlas-snapshot.json).
 *
 * Parameters
 * ----------
 * data
 *     Parsed JSON value.
 *
 * Returns
 * -------
 * Object with ``ok``, ``errors``, ``warnings``, ``format`` ("swarm",
 * "export" or "snapshot") and ``normalized`` payload.
 */
export function parseProfileFile(data) {
  if (isSnapshotData(data)) {
    const snap = expandSnapshot(data);
    return { ok: snap.ok, errors: snap.errors, warnings: [], format: "snapshot", normalized: null };
  }
  const isExport = data && typeof data === "object" && !Array.isArray(data)
    && ("username" in data || "repos" in data);
  if (isExport) return { ...validateExportJson(data), warnings: [], format: "export" };
  return { ...normalizeGraphqlResult(data), format: "swarm" };
}

/**
 * Read the text of a dropped file and check it with ``parseProfileFile``.
 *
 * Parameters
 * ----------
 * text
 *     File contents.
 *
 * Returns
 * -------
 * Same object as ``parseProfileFile`` plus ``data`` (the parsed JSON).
 */
export function readProfileFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["File is not valid JSON."], warnings: [], format: null, normalized: null, data: null };
  }
  return { ...parseProfileFile(data), data };
}

/**
 * Classify an API or file error into a structured UI error kind.
 *
 * Parameters
 * ----------
 * err
 *     Thrown Error object.
 *
 * Returns
 * -------
 * Object with ``kind``, ``message``, and ``rateLimit``.
 */
export function classifyLoadError(err) {
  if (err?.name === "AbortError") {
    return { kind: "cancelled", message: "Loading cancelled.", rateLimit: null };
  }
  const status = err?.status;
  const rl = err?.rateLimit ?? null;
  if (status === 403 || status === 429 || (rl && rl.remaining === 0)) {
    return {
      kind: "rate_limit",
      message: "GitHub unauthenticated rate limit reached (60 requests/hour per IP). Use a read-only token or drop an exported JSON file.",
      rateLimit: rl,
    };
  }
  if (status === 404) {
    return {
      kind: "not_found",
      message: "GitHub profile was not found or has no public repositories.",
      rateLimit: rl,
    };
  }
  if (status === 401) {
    return {
      kind: "auth",
      message: "Token was rejected by GitHub. Check that it has read-only Metadata and Contents permissions.",
      rateLimit: rl,
    };
  }
  return {
    kind: "network",
    message: err?.message || "Network error while loading repository data.",
    rateLimit: rl,
  };
}

/**
 * Mode B: run public/swarm.graphql as the token's owner, page by page, then
 * the same pipeline as a dropped file. The token is used only for the fetch.
 */
async function loadWithToken(token, { includeForks, seed, disableEmbeddings, fetchImpl, signal, onStage }) {
  if (!token) throw Object.assign(new Error("No token."), { status: 401 });
  onStage?.("repos", "running", { token: true });
  const { pages, rateLimit } = await fetchViewerGraphql(token, {
    query: SWARM_QUERY,
    fetchImpl,
    signal,
    onPage: (page, count) => onStage?.("repos", "running", { page, count }),
  });
  const result = normalizeGraphqlResult(pages);
  if (!result.ok) {
    const err = new Error(result.errors.join(" "));
    err.status = /bad credentials/i.test(err.message) ? 401 : undefined;
    throw err;
  }
  const { normalized } = result;
  const repos = includeForks ? normalized.repos : normalized.repos.filter((r) => !r.fork);
  onStage?.("repos", "done", { count: repos.length, rateLimit });
  onStage?.("readmes", "done", { count: repos.length });
  onStage?.("grouping", "running", { count: repos.length });
  const atlas = await buildAtlasFromRaw(normalized.username, repos, {
    seed,
    disableEmbeddings,
    user: normalized.user,
    graphqlStats: normalized.stats,
    languageBytes: normalized.languageBytes,
    rateLimit,
    statsSource: "token",
  });
  markPrivateRepos(atlas, repos);
  onStage?.("grouping", "done", { clusters: atlas.clusters.length });
  return { atlas, source: "token", rateLimit };
}

/**
 * Unified loader for the Atlas profile sources: sample, public, token, file
 * and a share snapshot (``mode: "snapshot"`` with ``snapshotData``, or a
 * snapshot file dropped in file mode).
 *
 * Drives the four loading stages (``repos``, ``readmes``, ``grouping``, ``world``)
 * and keeps tokens strictly in memory.
 *
 * Parameters
 * ----------
 * request
 *     Object describing ``mode`` ("sample" | "public" | "token" | "file"),
 *     ``username``, ``token``, ``fileData``, ``includeForks``, ``seed``,
 *     ``baseUrl``, ``fetchImpl``, and ``disableEmbeddings``.
 * callbacks
 *     Optional ``onStage(stage, status, detail)`` and ``signal`` AbortSignal.
 *
 * Returns
 * -------
 * Object with ``atlas``, ``source``, and ``rateLimit``.
 */
export async function loadProfileInput(request, callbacks = {}) {
  const {
    mode = "sample",
    username = "DoHaiSon",
    token = "",
    fileData = null,
    snapshotData = null,
    includeForks = false,
    seed = 42,
    baseUrl = "./",
    fetchImpl = globalThis.fetch,
    disableEmbeddings = true,
  } = request;
  const { onStage, signal } = callbacks;

  if (mode === "sample") {
    onStage?.("repos", "done", { sample: true });
    onStage?.("readmes", "done", { sample: true });
    onStage?.("grouping", "running", { sample: true });
    const normBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    const url = `${normBase}data/${encodeURIComponent(username)}.atlas.json`;
    const res = await fetchImpl(url, { signal });
    if (!res || !res.ok) {
      throw new Error(`Sample profile ${username} could not be loaded.`);
    }
    const atlas = await res.json();
    onStage?.("grouping", "done", { clusters: atlas.clusters?.length || 0 });
    return { atlas, source: "sample", rateLimit: null };
  }

  if (mode === "snapshot") return loadSnapshot(snapshotData, onStage);

  if (mode === "file") {
    if (isSnapshotData(fileData)) return loadSnapshot(fileData, onStage);
    onStage?.("repos", "running", { file: true });
    const validation = parseProfileFile(fileData);
    if (!validation.ok) {
      const err = new Error(validation.errors.join(" "));
      err.kind = "invalid_file";
      onStage?.("repos", "failed", { errors: validation.errors });
      throw err;
    }
    const { normalized } = validation;
    const repos = includeForks
      ? normalized.repos
      : normalized.repos.filter((r) => !r.fork);
    onStage?.("repos", "done", { count: repos.length });
    onStage?.("readmes", "done", { count: repos.length });
    onStage?.("grouping", "running", { count: repos.length });
    const atlas = await buildAtlasFromRaw(normalized.username, repos, {
      seed,
      disableEmbeddings,
      user: normalized.user,
      graphqlStats: normalized.stats,
      languageBytes: normalized.languageBytes ?? null,
      statsSource: "export",
    });
    markPrivateRepos(atlas, repos);
    onStage?.("grouping", "done", { clusters: atlas.clusters.length });
    return { atlas, source: "file", rateLimit: null };
  }

  try {
    if (mode === "token") {
      return await loadWithToken(String(token || heldTokenValue()).trim(), {
        includeForks,
        seed,
        disableEmbeddings,
        fetchImpl,
        signal,
        onStage,
      });
    }
    const atlas = await buildAtlas(username, {
      includeForks,
      seed,
      disableEmbeddings,
      fetchImpl,
      signal,
      onProgress: onStage,
    });
    return {
      atlas,
      source: "public",
      rateLimit: atlas.rateLimit ?? null,
    };
  } catch (err) {
    const classified = classifyLoadError(err);
    onStage?.("repos", "failed", classified);
    const wrapped = new Error(classified.message);
    wrapped.kind = classified.kind;
    wrapped.rateLimit = classified.rateLimit;
    wrapped.cause = err;
    throw wrapped;
  }
}
