export const ALLOWED_HOSTS = new Set([
  "api.github.com",
  "raw.githubusercontent.com",
  "data.jsdelivr.com",
]);

const MANIFEST_FILES = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
];

/**
 * Verify that a URL uses HTTPS and targets one of the allowed public hosts.
 *
 * Parameters
 * ----------
 * urlString
 *     Candidate URL to validate before issuing a network request.
 *
 * Returns
 * -------
 * url
 *     Parsed URL instance for the validated destination.
 */
export function assertAllowedUrl(urlString) {
  const url = new URL(urlString);
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(`Blocked request to disallowed host: ${url.hostname}`);
  }
  return url;
}

/**
 * Issue a fetch request after checking its URL against the host allowlist.
 *
 * Parameters
 * ----------
 * urlString
 *     Target HTTPS URL to request.
 * init
 *     Request options forwarded to the fetch implementation.
 * fetchImpl
 *     Fetch function used to perform the request.
 *
 * Returns
 * -------
 * response
 *     Promise resolving to the fetch response.
 */
async function safeFetch(urlString, init, fetchImpl) {
  assertAllowedUrl(urlString);
  return fetchImpl(urlString, init);
}

const REQUEST_TIMEOUT_MS = 6000;

/**
 * Issue a safe fetch request bounded by a per-request timeout.
 *
 * Combines an internal AbortController timeout with an optional parent
 * AbortSignal so caller cancellation aborts immediately while slow individual
 * requests time out without stalling the whole load.
 *
 * Parameters
 * ----------
 * urlString
 *     Target HTTPS URL to request.
 * init
 *     Optional request options forwarded to the fetch implementation.
 * fetchImpl
 *     Fetch function used to perform the request.
 * timeoutMs
 *     Maximum duration in milliseconds before aborting this request.
 *
 * Returns
 * -------
 * response
 *     Promise resolving to the fetch response.
 */
async function safeFetchWithTimeout(
  urlString,
  init,
  fetchImpl,
  timeoutMs = REQUEST_TIMEOUT_MS,
) {
  const parentSignal = init?.signal;
  const controller = new AbortController();
  let timedOut = false;
  const onParentAbort = () => controller.abort(parentSignal.reason);

  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    const err = new Error(`Request timed out after ${timeoutMs}ms`);
    err.name = "TimeoutError";
    controller.abort(err);
  }, timeoutMs);

  try {
    return await safeFetch(urlString, { ...init, signal: controller.signal }, fetchImpl);
  } catch (err) {
    if (timedOut && !parentSignal?.aborted) {
      const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms`);
      timeoutErr.name = "TimeoutError";
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (parentSignal) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
}

/**
 * Parse GitHub rate limit headers from an API response.
 *
 * Parameters
 * ----------
 * headers
 *     Response headers object exposing a get method.
 *
 * Returns
 * -------
 * rateLimit
 *     Object with remaining, limit, and reset numbers, or null when absent.
 */
function parseRateLimit(headers) {
  if (!headers || typeof headers.get !== "function") {
    return null;
  }
  const remainingRaw = headers.get("x-ratelimit-remaining");
  const limitRaw = headers.get("x-ratelimit-limit");
  const resetRaw = headers.get("x-ratelimit-reset");
  if (remainingRaw === null && limitRaw === null && resetRaw === null) {
    return null;
  }
  const toNum = (val) => {
    if (val === null || val === "") return null;
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
  };
  return {
    remaining: toNum(remainingRaw),
    limit: toNum(limitRaw),
    reset: toNum(resetRaw),
  };
}

/**
 * Map an async callback over items with a bounded number of active workers.
 *
 * Parameters
 * ----------
 * items
 *     Collection of items to process in order.
 * limit
 *     Maximum number of concurrent worker invocations.
 * fn
 *     Async callback invoked with each item and its original index.
 *
 * Returns
 * -------
 * results
 *     Array of resolved callback outputs aligned with items.
 */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;

  /**
   * Pull pending indices until all items are processed.
   *
   * Returns
   * -------
   * done
   *     Promise resolving when this worker finishes its queue.
   */
  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await fn(items[current], current);
    }
  }

  const workerCount = Math.min(Math.max(1, limit), Math.max(1, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

/**
 * Fetch the first available README file for a repository from raw GitHub.
 *
 * Parameters
 * ----------
 * username
 *     GitHub account owning the repository.
 * repoName
 *     Name of the repository.
 * branch
 *     Default branch name to read from.
 * fetchImpl
 *     Fetch function used to perform the request.
 * signal
 *     Optional AbortSignal for cancellation.
 *
 * Returns
 * -------
 * readme
 *     README text contents, or an empty string when unavailable.
 */
async function fetchReadme(username, repoName, branch, fetchImpl, signal) {
  for (const filename of ["README.md", "readme.md", "README.rst"]) {
    const url = `https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/${encodeURIComponent(branch)}/${filename}`;
    try {
      const res = await safeFetchWithTimeout(url, { signal }, fetchImpl);
      if (res.ok) {
        return await res.text();
      }
    } catch (err) {
      if (err?.name === "AbortError") throw err;
    }
  }
  return "";
}

/**
 * Fetch a flat list of file paths for a repository via jsDelivr.
 *
 * Parameters
 * ----------
 * username
 *     GitHub account owning the repository.
 * repoName
 *     Name of the repository.
 * branch
 *     Default branch name to inspect.
 * fetchImpl
 *     Fetch function used to perform the request.
 * signal
 *     Optional AbortSignal for cancellation.
 *
 * Returns
 * -------
 * tree
 *     Object containing normalized file paths and a treeAvailable flag.
 */
async function fetchFileTree(username, repoName, branch, fetchImpl, signal) {
  const url = `https://data.jsdelivr.com/v1/packages/gh/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}@${encodeURIComponent(branch)}?structure=flat`;
  try {
    const res = await safeFetchWithTimeout(url, { signal }, fetchImpl);
    if (!res.ok) {
      return { files: [], treeAvailable: false };
    }
    const json = await res.json();
    const files = Array.isArray(json.files)
      ? json.files
          .map((entry) => (entry.name ?? "").replace(/^\/+/, ""))
          .filter(Boolean)
      : [];
    return { files, treeAvailable: true };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return { files: [], treeAvailable: false };
  }
}

/**
 * Fetch dependency manifest files for a repository from raw GitHub.
 *
 * Parameters
 * ----------
 * username
 *     GitHub account owning the repository.
 * repoName
 *     Name of the repository.
 * branch
 *     Default branch name to read from.
 * files
 *     Flat list of repository file paths returned by jsDelivr.
 * treeAvailable
 *     Whether the repository file tree lookup succeeded.
 * fetchImpl
 *     Fetch function used to perform the request.
 * signal
 *     Optional AbortSignal for cancellation.
 *
 * Returns
 * -------
 * manifests
 *     Map from manifest filename to raw text contents.
 */
async function fetchManifests(
  username,
  repoName,
  branch,
  files,
  treeAvailable,
  fetchImpl,
  signal,
) {
  const manifests = {};
  const fileSet = new Set(files.map((file) => file.toLowerCase()));
  const candidates = treeAvailable
    ? MANIFEST_FILES.filter((name) => fileSet.has(name.toLowerCase()))
    : ["package.json", "requirements.txt", "pyproject.toml"];

  for (const manifest of candidates) {
    const matchedPath = treeAvailable
      ? (files.find((file) => file.toLowerCase() === manifest.toLowerCase()) ??
        manifest)
      : manifest;
    const encodedPath = matchedPath.split("/").map(encodeURIComponent).join("/");
    const url = `https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/${encodeURIComponent(branch)}/${encodedPath}`;
    try {
      const res = await safeFetchWithTimeout(url, { signal }, fetchImpl);
      if (res.ok) {
        manifests[manifest] = await res.text();
      }
    } catch (err) {
      if (err?.name === "AbortError") throw err;
    }
  }
  return manifests;
}

/** Most repo list pages read in public mode (100 repos each). */
const PUBLIC_MAX_PAGES = 10;

/**
 * Build an error for a failed GitHub API response.
 *
 * Parameters
 * ----------
 * res
 *     Failed fetch response.
 * username
 *     GitHub username being loaded.
 * rateLimit
 *     Latest parsed rate limit, or null.
 *
 * Returns
 * -------
 * err
 *     Error carrying ``status`` and ``rateLimit``.
 */
function apiError(res, username, rateLimit) {
  const err = new Error(`GitHub API returned ${res.status} for user ${username}`);
  err.status = res.status;
  err.rateLimit = rateLimit;
  return err;
}

/**
 * Build the error raised when the anonymous quota cannot cover the next calls.
 *
 * Parameters
 * ----------
 * rateLimit
 *     Latest parsed rate limit.
 * needed
 *     Number of REST calls still needed.
 *
 * Returns
 * -------
 * err
 *     Error with ``kind`` "rate_limit", ``status`` 429, ``rateLimit`` and ``needed``.
 */
function quotaError(rateLimit, needed) {
  const err = new Error(
    `GitHub public quota too low: ${rateLimit?.remaining ?? 0} left, ${needed} needed.`,
  );
  err.status = 429;
  err.kind = "rate_limit";
  err.rateLimit = rateLimit;
  err.needed = needed;
  return err;
}

/**
 * List a user's public repos with the fewest anonymous REST calls.
 *
 * Calls ``GET /users/{u}`` once, then ``GET /users/{u}/repos`` once per 100
 * repos. Stops before a call the remaining quota cannot cover.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username.
 * apiHeaders
 *     Headers for api.github.com (no Authorization).
 * fetchImpl
 *     Fetch function.
 * signal
 *     Optional AbortSignal.
 *
 * Returns
 * -------
 * Object with ``user``, ``items`` and ``rateLimit``.
 */
async function fetchPublicListing(username, apiHeaders, fetchImpl, signal) {
  const base = `https://api.github.com/users/${encodeURIComponent(username)}`;
  let rateLimit = null;
  let user = null;

  try {
    const res = await safeFetch(base, { headers: apiHeaders, signal }, fetchImpl);
    rateLimit = parseRateLimit(res.headers);
    if (res.ok) {
      user = await res.json();
    } else if ([403, 404, 429].includes(res.status)) {
      throw apiError(res, username, rateLimit);
    }
  } catch (err) {
    if (err?.name === "AbortError" || err?.status) throw err;
  }

  const publicRepos = typeof user?.public_repos === "number" ? user.public_repos : null;
  if (publicRepos === 0) return { user, items: [], rateLimit };

  const pagesNeeded =
    publicRepos === null ? 1 : Math.min(PUBLIC_MAX_PAGES, Math.ceil(publicRepos / 100));
  const enoughFor = (n) => rateLimit?.remaining == null || rateLimit.remaining >= n;
  if (!enoughFor(pagesNeeded)) throw quotaError(rateLimit, pagesNeeded);

  const items = [];
  for (let page = 1; page <= PUBLIC_MAX_PAGES; page += 1) {
    if (!enoughFor(1)) throw quotaError(rateLimit, 1);
    const url = `${base}/repos?per_page=100&sort=pushed&page=${page}`;
    const res = await safeFetch(url, { headers: apiHeaders, signal }, fetchImpl);
    rateLimit = parseRateLimit(res.headers) ?? rateLimit;
    if (!res.ok) throw apiError(res, username, rateLimit);
    const pageItems = await res.json();
    if (!Array.isArray(pageItems) || pageItems.length === 0) break;
    items.push(...pageItems);
    if (pageItems.length < 100) break;
    if (publicRepos !== null && page >= pagesNeeded) break;
  }
  return { user, items, rateLimit };
}

/**
 * Fetch public repository metadata, READMEs, file lists and manifests (Mode A).
 *
 * No token is used here: token mode reads GraphQL through fetchViewerGraphql.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username to inspect.
 * options
 *     Optional settings including includeForks, maxRepos (300), readmeRepos
 *     (100: repos whose README, files and manifests are read), concurrency,
 *     fetchImpl, signal, and onProgress.
 *
 * Returns
 * -------
 * profileData
 *     Object with repos, user, searchCounts, graphqlStats, languageBytes, and rateLimit.
 *     searchCounts, graphqlStats and languageBytes are always null in public mode.
 */
export async function fetchProfileData(username, options = {}) {
  const {
    includeForks = true,
    maxRepos = 300,
    readmeRepos = 100,
    concurrency = 6,
    fetchImpl = fetch,
    signal,
    onProgress,
  } = options;

  const apiHeaders = {
    Accept: "application/vnd.github+json",
  };

  onProgress?.("repos", "running", { username });

  const listing = await fetchPublicListing(username, apiHeaders, fetchImpl, signal);
  const rateLimit = listing.rateLimit;

  let filtered = includeForks ? listing.items : listing.items.filter((repo) => !repo.fork);
  // Best first: recent pushes and stars. Only the best `readmeRepos` get
  // README, file and manifest reads; the rest are sorted by name, description and topics.
  const score = (r) => new Date(r.pushed_at || 0).getTime() / 1e9 + Math.log1p(r.stargazers_count ?? 0) * 1e3;
  const ranked = [...filtered].sort((a, b) => score(b) - score(a));
  if (filtered.length > maxRepos) {
    filtered = ranked.slice(0, maxRepos);
  }
  const detailed = new Set(ranked.slice(0, Math.max(0, readmeRepos)).map((r) => r.name));

  onProgress?.("repos", "done", { count: filtered.length, rateLimit });
  onProgress?.("readmes", "running", { count: filtered.length, done: 0, progress: 0.05 });

  let completed = 0;
  // No per-repo /languages calls, stats fall back to the primary language.
  const repos = await mapWithConcurrency(filtered, concurrency, async (item) => {
    const branch = item.default_branch || "main";
    const deep = detailed.has(item.name);
    const [readme, tree] = deep
      ? await Promise.all([
          fetchReadme(username, item.name, branch, fetchImpl, signal),
          fetchFileTree(username, item.name, branch, fetchImpl, signal),
        ])
      : [null, { files: [], treeAvailable: false }];
    const manifests = !deep ? {} : await fetchManifests(
      username,
      item.name,
      branch,
      tree.files,
      tree.treeAvailable,
      fetchImpl,
      signal,
    );

    completed += 1;
    onProgress?.("readmes", "running", {
      count: filtered.length,
      done: completed,
      progress: completed / Math.max(1, filtered.length),
    });

    return {
      name: item.name,
      fullName: item.full_name,
      description: item.description ?? "",
      language: item.language ?? null,
      topics: Array.isArray(item.topics) ? item.topics : [],
      fork: Boolean(item.fork),
      archived: Boolean(item.archived),
      defaultBranch: branch,
      sizeKB: item.size ?? 0,
      stargazersCount: item.stargazers_count ?? 0,
      forksCount: item.forks_count ?? 0,
      openIssuesCount: item.open_issues_count ?? 0,
      license: item.license?.spdx_id ?? null,
      createdAt: item.created_at,
      pushedAt: item.pushed_at,
      htmlUrl: item.html_url,
      homepage: item.homepage || null,
      readme,
      files: tree.files,
      manifests,
      languages: null,
    };
  });

  onProgress?.("readmes", "done", { count: repos.length });

  return {
    repos,
    user: listing.user,
    searchCounts: null,
    graphqlStats: null,
    languageBytes: null,
    rateLimit,
  };
}

/**
 * Run a paginated GraphQL query as the token's owner (Mode B).
 *
 * The token is sent only to api.github.com/graphql in the Authorization
 * header and is never stored.
 *
 * Parameters
 * ----------
 * token
 *     Fine-grained read-only token.
 * options
 *     ``query`` (GraphQL text with an ``$endCursor`` variable), ``fetchImpl``,
 *     ``signal``, ``maxPages`` and ``onPage(pageNumber, repoCount)``.
 *
 * Returns
 * -------
 * Object with ``pages`` (array of GraphQL responses, the same shape as
 * ``gh api graphql --paginate --slurp``) and ``rateLimit``.
 */
export async function fetchViewerGraphql(token, options = {}) {
  const { query, fetchImpl = fetch, signal, maxPages = 30, onPage } = options;
  if (!token) throw Object.assign(new Error("A token is required."), { status: 401 });
  if (typeof query !== "string" || !query.includes("$endCursor")) {
    throw new Error("GraphQL query with an $endCursor variable is required.");
  }
  const pages = [];
  let rateLimit = null;
  let endCursor = null;
  let repoCount = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await safeFetch(
      "https://api.github.com/graphql",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables: { endCursor } }),
        signal,
      },
      fetchImpl,
    );
    rateLimit = parseRateLimit(res.headers) || rateLimit;
    if (!res.ok) {
      const err = new Error(`GitHub GraphQL returned ${res.status}`);
      err.status = res.status;
      err.rateLimit = rateLimit;
      throw err;
    }
    const body = await res.json();
    pages.push(body);
    const repos = body?.data?.viewer?.repositories;
    repoCount += Array.isArray(repos?.nodes) ? repos.nodes.length : 0;
    onPage?.(page, repoCount);
    const info = repos?.pageInfo;
    if (!info?.hasNextPage || !info.endCursor || info.endCursor === endCursor) break;
    endCursor = info.endCursor;
  }
  return { pages, rateLimit };
}

/**
 * List repositories visible to the token owner via REST /user/repos (Mode B).
 *
 * The token is sent only to api.github.com and is never stored. Non-401 HTTP
 * errors and non-array JSON bodies return gracefully with the items collected.
 *
 * Parameters
 * ----------
 * token
 *     Fine-grained read-only token.
 * options
 *     Optional ``fetchImpl``, ``signal``, ``maxPages`` (default 20), and
 *     ``onPage(pageNumber, repoCount)``.
 *
 * Returns
 * -------
 * Object with ``items`` (array of REST repo objects) and ``rateLimit``.
 */
export async function fetchAuthenticatedRestRepos(token, options = {}) {
  const { fetchImpl = fetch, signal, maxPages = 20, onPage } = options;
  if (!token) throw Object.assign(new Error("A token is required."), { status: 401 });
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
  };
  const items = [];
  let rateLimit = null;
  for (let page = 1; page <= maxPages; page += 1) {
    const url = `https://api.github.com/user/repos?per_page=100&sort=pushed&visibility=all&affiliation=owner,collaborator,organization_member&page=${page}`;
    const res = await safeFetch(url, { headers, signal }, fetchImpl);
    rateLimit = parseRateLimit(res.headers) || rateLimit;
    if (res.status === 401) {
      const err = new Error("GitHub REST returned 401");
      err.status = 401;
      err.rateLimit = rateLimit;
      throw err;
    }
    if (!res.ok) {
      break;
    }
    let pageItems;
    try {
      pageItems = await res.json();
    } catch {
      return { items, rateLimit };
    }
    if (!Array.isArray(pageItems)) {
      return { items, rateLimit };
    }
    if (pageItems.length === 0) break;
    items.push(...pageItems);
    onPage?.(page, items.length);
    if (pageItems.length < 100) break;
  }
  return { items, rateLimit };
}

/**
 * Fetch the authenticated user profile via REST /user (Mode B).
 *
 * Parameters
 * ----------
 * token
 *     Fine-grained read-only token.
 * options
 *     Optional ``fetchImpl`` and ``signal``.
 *
 * Returns
 * -------
 * Parsed user object on success, or null for non-401 failures.
 */
export async function fetchAuthenticatedUser(token, { fetchImpl = fetch, signal } = {}) {
  if (!token) throw Object.assign(new Error("A token is required."), { status: 401 });
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
  };
  const res = await safeFetch("https://api.github.com/user", { headers, signal }, fetchImpl);
  if (res.status === 401) {
    const err = new Error("GitHub REST returned 401");
    err.status = 401;
    err.rateLimit = parseRateLimit(res.headers);
    throw err;
  }
  if (!res.ok) {
    return null;
  }
  try {
    const body = await res.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

/**
 * Fetch a repository README as raw text via REST /repos/{owner}/{repo}/readme.
 *
 * Parameters
 * ----------
 * token
 *     Fine-grained read-only token.
 * fullName
 *     Repository name in ``owner/repo`` format.
 * options
 *     Optional ``fetchImpl`` and ``signal``.
 *
 * Returns
 * -------
 * README text contents, or an empty string when unavailable or invalid.
 */
export async function fetchAuthenticatedRepoReadme(token, fullName, { fetchImpl = fetch, signal } = {}) {
  if (!token || typeof fullName !== "string") return "";
  const parts = fullName.trim().split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return "";
  const [owner, repo] = parts;
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github.raw+json",
  };
  try {
    const res = await safeFetchWithTimeout(url, { headers, signal }, fetchImpl);
    if (!res.ok) return "";
    return await res.text();
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return "";
  }
}
