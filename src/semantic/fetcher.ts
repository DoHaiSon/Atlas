import type { RawRepo } from "./types.js";

export const ALLOWED_HOSTS = new Set([
  "api.github.com",
  "raw.githubusercontent.com",
  "data.jsdelivr.com"
]);

const MANIFEST_FILES = [
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml"
];

export interface FetchProfileOptions {
  token?: string;
  includeForks?: boolean;
  maxRepos?: number;
  concurrency?: number;
  fetchImpl?: typeof fetch;
}

export function assertAllowedUrl(urlString: string): URL {
  const url = new URL(urlString);
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(`Blocked request to disallowed host: ${url.hostname}`);
  }
  return url;
}

async function safeFetch(
  urlString: string,
  init: RequestInit,
  fetchImpl: typeof fetch
): Promise<Response> {
  assertAllowedUrl(urlString);
  return fetchImpl(urlString, init);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await fn(items[current], current);
    }
  }

  const workerCount = Math.min(limit, Math.max(1, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function fetchReadme(
  username: string,
  repoName: string,
  branch: string,
  fetchImpl: typeof fetch
): Promise<string> {
  for (const filename of ["README.md", "readme.md", "README.rst"]) {
    const url = `https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/${encodeURIComponent(branch)}/${filename}`;
    try {
      const res = await safeFetch(url, {}, fetchImpl);
      if (res.ok) {
        return await res.text();
      }
    } catch {
      // Ignore transient raw fetch errors and try fallback filename
    }
  }
  return "";
}

async function fetchFileTree(
  username: string,
  repoName: string,
  branch: string,
  fetchImpl: typeof fetch
): Promise<{ files: string[]; treeAvailable: boolean }> {
  const url = `https://data.jsdelivr.com/v1/packages/gh/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}@${encodeURIComponent(branch)}?structure=flat`;
  try {
    const res = await safeFetch(url, {}, fetchImpl);
    if (!res.ok) {
      return { files: [], treeAvailable: false };
    }
    const json = (await res.json()) as { files?: Array<{ name?: string }> };
    const files = Array.isArray(json.files)
      ? json.files.map((f) => (f.name ?? "").replace(/^\/+/, "")).filter(Boolean)
      : [];
    return { files, treeAvailable: true };
  } catch {
    return { files: [], treeAvailable: false };
  }
}

async function fetchManifests(
  username: string,
  repoName: string,
  branch: string,
  files: string[],
  treeAvailable: boolean,
  fetchImpl: typeof fetch
): Promise<Record<string, string>> {
  const manifests: Record<string, string> = {};
  const fileSet = new Set(files.map((f) => f.toLowerCase()));
  const candidates = treeAvailable
    ? MANIFEST_FILES.filter((m) => fileSet.has(m.toLowerCase()))
    : ["package.json", "requirements.txt", "pyproject.toml"];

  for (const manifest of candidates) {
    const matchedPath = treeAvailable
      ? files.find((f) => f.toLowerCase() === manifest.toLowerCase()) ?? manifest
      : manifest;
    const url = `https://raw.githubusercontent.com/${encodeURIComponent(username)}/${encodeURIComponent(repoName)}/${encodeURIComponent(branch)}/${matchedPath}`;
    try {
      const res = await safeFetch(url, {}, fetchImpl);
      if (res.ok) {
        manifests[manifest] = await res.text();
      }
    } catch {
      // Gracefully skip missing or unreachable manifest files
    }
  }
  return manifests;
}

interface GitHubRepoApiItem {
  name: string;
  full_name: string;
  description: string | null;
  language: string | null;
  topics?: string[];
  fork: boolean;
  default_branch: string;
  size: number;
  stargazers_count: number;
  created_at: string;
  pushed_at: string;
  html_url: string;
}

export async function fetchProfileData(
  username: string,
  options: FetchProfileOptions = {}
): Promise<RawRepo[]> {
  const {
    token,
    includeForks = false,
    maxRepos = 200,
    concurrency = 6,
    fetchImpl = fetch
  } = options;

  const apiHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json"
  };
  if (token) {
    apiHeaders.Authorization = `Bearer ${token}`;
  }

  const allItems: GitHubRepoApiItem[] = [];
  for (let page = 1; page <= 2; page += 1) {
    const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed&page=${page}`;
    const res = await safeFetch(url, { headers: apiHeaders }, fetchImpl);
    if (!res.ok) {
      throw new Error(`GitHub API returned ${res.status} for user ${username}`);
    }
    const pageItems = (await res.json()) as GitHubRepoApiItem[];
    if (!Array.isArray(pageItems) || pageItems.length === 0) break;
    allItems.push(...pageItems);
    if (pageItems.length < 100) break;
  }

  let filtered = includeForks ? allItems : allItems.filter((r) => !r.fork);
  if (filtered.length > maxRepos) {
    filtered = [...filtered]
      .sort((a, b) => {
        const recencyA = new Date(a.pushed_at).getTime();
        const recencyB = new Date(b.pushed_at).getTime();
        const scoreA = recencyA / 1e9 + Math.log1p(a.stargazers_count) * 1000;
        const scoreB = recencyB / 1e9 + Math.log1p(b.stargazers_count) * 1000;
        return scoreB - scoreA;
      })
      .slice(0, maxRepos);
  }

  return mapWithConcurrency(filtered, concurrency, async (item) => {
    const branch = item.default_branch || "main";
    const [readme, tree] = await Promise.all([
      fetchReadme(username, item.name, branch, fetchImpl),
      fetchFileTree(username, item.name, branch, fetchImpl)
    ]);
    const manifests = await fetchManifests(
      username,
      item.name,
      branch,
      tree.files,
      tree.treeAvailable,
      fetchImpl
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
      manifests
    };
  });
}
