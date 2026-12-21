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
 *
 * Returns
 * -------
 * readme
 *     README text contents, or an empty string when unavailable.
 */
async function fetchReadme(username, repoName, branch, fetchImpl) {
  for (const filename of ["README.md", "readme.md", "README.rst"]) {
    const url = `https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/${encodeURIComponent(branch)}/${filename}`;
    try {
      const res = await safeFetch(url, {}, fetchImpl);
      if (res.ok) {
        return await res.text();
      }
    } catch {
      // Skip missing or unreachable README variants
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
 *
 * Returns
 * -------
 * tree
 *     Object containing normalized file paths and a treeAvailable flag.
 */
async function fetchFileTree(username, repoName, branch, fetchImpl) {
  const url = `https://data.jsdelivr.com/v1/packages/gh/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}@${encodeURIComponent(branch)}?structure=flat`;
  try {
    const res = await safeFetch(url, {}, fetchImpl);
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
  } catch {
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
      const res = await safeFetch(url, {}, fetchImpl);
      if (res.ok) {
        manifests[manifest] = await res.text();
      }
    } catch {
      // Ignore unreachable manifest files
    }
  }
  return manifests;
}

/**
 * Fetch public repository metadata, READMEs, file lists, and manifests for a user.
 *
 * The optional GitHub token is only sent to api.github.com and never attached
 * to requests targeting raw.githubusercontent.com or data.jsdelivr.com.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username to inspect.
 * options
 *     Optional settings including token, includeForks, maxRepos, concurrency, and fetchImpl.
 *
 * Returns
 * -------
 * profileData
 *     Object with normalized repos array and latest API rateLimit snapshot.
 */
export async function fetchProfileData(username, options = {}) {
  const {
    token,
    includeForks = false,
    maxRepos = 200,
    concurrency = 6,
    fetchImpl = fetch,
  } = options;

  const apiHeaders = {
    Accept: "application/vnd.github+json",
  };
  if (token) {
    apiHeaders.Authorization = `Bearer ${token}`;
  }

  const allItems = [];
  let rateLimit = null;

  for (let page = 1; page <= 2; page += 1) {
    const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed&page=${page}`;
    const res = await safeFetch(url, { headers: apiHeaders }, fetchImpl);
    const pageRateLimit = parseRateLimit(res.headers);
    if (pageRateLimit) {
      rateLimit = pageRateLimit;
    }
    if (!res.ok) {
      const err = new Error(`GitHub API returned ${res.status} for user ${username}`);
      err.status = res.status;
      err.rateLimit = rateLimit;
      throw err;
    }
    const pageItems = await res.json();
    if (!Array.isArray(pageItems) || pageItems.length === 0) break;
    allItems.push(...pageItems);
    if (pageItems.length < 100) break;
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

  const repos = await mapWithConcurrency(filtered, concurrency, async (item) => {
    const branch = item.default_branch || "main";
    const [readme, tree] = await Promise.all([
      fetchReadme(username, item.name, branch, fetchImpl),
      fetchFileTree(username, item.name, branch, fetchImpl),
    ]);
    const manifests = await fetchManifests(
      username,
      item.name,
      branch,
      tree.files,
      tree.treeAvailable,
      fetchImpl,
    );
    return {
      name: item.name,
      fullName: item.full_name,
      description: item.description ?? "",
      language: item.language ?? null,
      topics: Array.isArray(item.topics) ? item.topics : [],
      fork: Boolean(item.fork),
      defaultBranch: branch,
      sizeKB: item.size ?? 0,
      stargazersCount: item.stargazers_count ?? 0,
      createdAt: item.created_at,
      pushedAt: item.pushed_at,
      htmlUrl: item.html_url,
      readme,
      files: tree.files,
      manifests,
    };
  });

  return { repos, rateLimit };
}
