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
      const res = await safeFetch(url, { signal }, fetchImpl);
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
    const res = await safeFetch(url, { signal }, fetchImpl);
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
      const res = await safeFetch(url, { signal }, fetchImpl);
      if (res.ok) {
        manifests[manifest] = await res.text();
      }
    } catch (err) {
      if (err?.name === "AbortError") throw err;
    }
  }
  return manifests;
}

/**
 * Fetch basic GitHub user profile metadata.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username.
 * apiHeaders
 *     Headers for api.github.com.
 * fetchImpl
 *     Fetch function.
 * signal
 *     Optional AbortSignal.
 *
 * Returns
 * -------
 * Object with ``user`` and updated ``rateLimit``.
 */
async function fetchUserProfile(username, apiHeaders, fetchImpl, signal) {
  const url = `https://api.github.com/users/${encodeURIComponent(username)}`;
  try {
    const res = await safeFetch(url, { headers: apiHeaders, signal }, fetchImpl);
    const rl = parseRateLimit(res.headers);
    if (!res.ok) {
      return { user: null, rateLimit: rl };
    }
    return { user: await res.json(), rateLimit: rl };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return { user: null, rateLimit: null };
  }
}

/**
 * Fetch full contribution statistics via GitHub GraphQL when a token is present.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username.
 * apiHeaders
 *     Headers including Authorization Bearer token.
 * fetchImpl
 *     Fetch function.
 * signal
 *     Optional AbortSignal.
 *
 * Returns
 * -------
 * Parsed GraphQL stats object or null when unavailable.
 */
async function fetchGraphqlStats(username, apiHeaders, fetchImpl, signal) {
  const query = `query($login: String!) {
    user(login: $login) {
      pullRequests { totalCount }
      mergedPRs: pullRequests(states: MERGED) { totalCount }
      issues { totalCount }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestReviewContributions
        contributionCalendar {
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }`;
  try {
    const res = await safeFetch(
      "https://api.github.com/graphql",
      {
        method: "POST",
        headers: { ...apiHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables: { login: username } }),
        signal,
      },
      fetchImpl,
    );
    if (!res.ok) return null;
    const json = await res.json();
    const u = json?.data?.user;
    if (!u) return null;
    const cc = u.contributionsCollection || {};
    const weeks = cc.contributionCalendar?.weeks || [];
    const calendarDays = [];
    const contributionsByYear = {};
    for (const w of weeks) {
      for (const d of w.contributionDays || []) {
        const count = Number(d.contributionCount || 0);
        const date = d.date || "";
        calendarDays.push({ date, count });
        if (date.length >= 4) {
          const yr = date.slice(0, 4);
          contributionsByYear[yr] = (contributionsByYear[yr] || 0) + count;
        }
      }
    }
    return {
      totalCommits: Number(cc.totalCommitContributions || 0),
      totalPRs: Number(u.pullRequests?.totalCount || 0),
      mergedPRs: Number(u.mergedPRs?.totalCount || 0),
      totalIssues: Number(u.issues?.totalCount || 0),
      totalReviews: Number(cc.totalPullRequestReviewContributions || 0),
      calendarDays,
      contributionsByYear,
    };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return null;
  }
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
 * Fetch repository metadata, READMEs, file lists, manifests, and stats.
 *
 * The optional GitHub token is only sent to api.github.com and never attached
 * to requests targeting raw.githubusercontent.com or data.jsdelivr.com.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username to inspect.
 * options
 *     Optional settings including token, includeForks, maxRepos, concurrency,
 *     fetchImpl, signal, and onProgress.
 *
 * Returns
 * -------
 * profileData
 *     Object with repos, user, searchCounts, graphqlStats, languageBytes, and rateLimit.
 */
export async function fetchProfileData(username, options = {}) {
  const {
    token,
    includeForks = false,
    maxRepos = 100,
    concurrency = 6,
    fetchImpl = fetch,
    signal,
    onProgress,
  } = options;

  const apiHeaders = {
    Accept: "application/vnd.github+json",
  };
  if (token) {
    apiHeaders.Authorization = `Bearer ${token}`;
  }

  onProgress?.("repos", "running", { username });

  let allItems = [];
  let rateLimit = null;
  let publicUser = null;

  if (!token) {
    const listing = await fetchPublicListing(username, apiHeaders, fetchImpl, signal);
    allItems = listing.items;
    rateLimit = listing.rateLimit;
    publicUser = listing.user;
  } else {
    const pageLimit = maxRepos > 100 ? 2 : 1;
    for (let page = 1; page <= pageLimit; page += 1) {
      const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed&page=${page}`;
      const res = await safeFetch(url, { headers: apiHeaders, signal }, fetchImpl);
      const pageRateLimit = parseRateLimit(res.headers);
      if (pageRateLimit) {
        rateLimit = pageRateLimit;
      }
      if (!res.ok) throw apiError(res, username, rateLimit);
      const pageItems = await res.json();
      if (!Array.isArray(pageItems) || pageItems.length === 0) break;
      allItems.push(...pageItems);
      if (pageItems.length < 100) break;
    }
  }

  let filtered = includeForks ? allItems : allItems.filter((repo) => !repo.fork);
  if (filtered.length > maxRepos) {
    filtered = [...filtered]
      .sort((a, b) => {
        const recencyA = new Date(a.pushed_at || 0).getTime();
        const recencyB = new Date(b.pushed_at || 0).getTime();
        const scoreA = recencyA / 1e9 + Math.log1p(a.stargazers_count ?? 0) * 1e3;
        const scoreB = recencyB / 1e9 + Math.log1p(b.stargazers_count ?? 0) * 1e3;
        return scoreB - scoreA;
      })
      .slice(0, maxRepos);
  }

  onProgress?.("repos", "done", { count: filtered.length, rateLimit });
  onProgress?.("readmes", "running", { count: filtered.length });

  const userRes = token
    ? await fetchUserProfile(username, apiHeaders, fetchImpl, signal)
    : { user: publicUser, rateLimit: null };
  if (userRes.rateLimit) rateLimit = userRes.rateLimit;

  // Public mode: no per-repo /languages calls; stats fall back to primary language.
  const langCap = token ? filtered.length : 0;
  const languageBytes = {};

  const repos = await mapWithConcurrency(filtered, concurrency, async (item, idx) => {
    const branch = item.default_branch || "main";
    const [readme, tree] = await Promise.all([
      fetchReadme(username, item.name, branch, fetchImpl, signal),
      fetchFileTree(username, item.name, branch, fetchImpl, signal),
    ]);
    const manifests = await fetchManifests(
      username,
      item.name,
      branch,
      tree.files,
      tree.treeAvailable,
      fetchImpl,
      signal,
    );

    let repoLangs = {};
    if (idx < langCap) {
      try {
        const langUrl = `https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(item.name)}/languages`;
        const lRes = await safeFetch(langUrl, { headers: apiHeaders, signal }, fetchImpl);
        if (lRes.ok) {
          repoLangs = (await lRes.json()) || {};
          for (const [k, v] of Object.entries(repoLangs)) {
            languageBytes[k] = (languageBytes[k] || 0) + Number(v || 0);
          }
        }
      } catch (err) {
        if (err?.name === "AbortError") throw err;
      }
    }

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
      readme,
      files: tree.files,
      manifests,
      languages: token ? repoLangs : null,
    };
  });

  let searchCounts = null;
  let graphqlStats = null;
  if (token) {
    graphqlStats = await fetchGraphqlStats(username, apiHeaders, fetchImpl, signal);
  }

  onProgress?.("readmes", "done", { count: repos.length });

  return {
    repos,
    user: userRes.user,
    searchCounts,
    graphqlStats,
    languageBytes: token ? languageBytes : null,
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
  const { query, fetchImpl = fetch, signal, maxPages = 20, onPage } = options;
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
