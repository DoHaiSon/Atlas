import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PROFILES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi", "jgm"];
const OUT_DIR = path.resolve("benchmarks/fixtures");

function getGhToken() {
  try {
    return execSync("gh auth token", { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await fn(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function fetchText(url) {
  try {
    const res = await fetch(url);
    return res.ok ? await res.text() : "";
  } catch {
    return "";
  }
}

async function fetchTree(user, repo, branch) {
  const url = `https://data.jsdelivr.com/v1/packages/gh/${encodeURIComponent(user)}/${encodeURIComponent(repo)}@${encodeURIComponent(branch)}?structure=flat`;
  try {
    const res = await fetch(url);
    if (!res.ok) return { files: [], ok: false };
    const json = await res.json();
    const files = Array.isArray(json.files)
      ? json.files.map((f) => (f.name || "").replace(/^\/+/, "")).filter(Boolean)
      : [];
    return { files, ok: true };
  } catch {
    return { files: [], ok: false };
  }
}

async function fetchUserFixture(username, token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "atlas-fixture-fetcher"
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const reposRes = await fetch(
    `https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=pushed`,
    { headers }
  );
  if (!reposRes.ok) {
    throw new Error(`Failed to fetch repos for ${username}: ${reposRes.status}`);
  }
  const items = (await reposRes.json()).filter((r) => !r.fork);

  const enriched = await mapLimit(items, 8, async (item) => {
    const branch = item.default_branch || "main";
    let readme = await fetchText(
      `https://raw.githubusercontent.com/${username}/${item.name}/${branch}/README.md`
    );
    if (!readme) {
      readme = await fetchText(
        `https://raw.githubusercontent.com/${username}/${item.name}/${branch}/readme.md`
      );
    }
    const tree = await fetchTree(username, item.name, branch);
    const manifests = {};
    const manifestCandidates = ["package.json", "requirements.txt", "pyproject.toml", "go.mod", "Cargo.toml"];
    const fileSet = new Set(tree.files.map((f) => f.toLowerCase()));
    const toFetch = tree.ok
      ? manifestCandidates.filter((m) => fileSet.has(m.toLowerCase()))
      : ["package.json", "requirements.txt", "pyproject.toml"];

    for (const m of toFetch) {
      const actualPath = tree.ok
        ? tree.files.find((f) => f.toLowerCase() === m.toLowerCase()) || m
        : m;
      const content = await fetchText(
        `https://raw.githubusercontent.com/${username}/${item.name}/${branch}/${actualPath}`
      );
      if (content) manifests[m] = content;
    }

    return {
      name: item.name,
      fullName: item.full_name,
      description: item.description || "",
      language: item.language || null,
      topics: Array.isArray(item.topics) ? item.topics : [],
      fork: Boolean(item.fork),
      defaultBranch: branch,
      sizeKB: item.size || 0,
      stargazersCount: item.stargazers_count || 0,
      createdAt: item.created_at,
      pushedAt: item.pushed_at,
      htmlUrl: item.html_url,
      readme,
      files: tree.files,
      manifests
    };
  });

  const outPath = path.join(OUT_DIR, `${username}.json`);
  fs.writeFileSync(outPath, JSON.stringify({ username, repos: enriched }, null, 2), "utf8");
  const withReadme = enriched.filter((r) => r.readme.trim().length > 0).length;
  console.log(`${username}: ${enriched.length} repos (${withReadme} with README) -> ${outPath}`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const token = getGhToken();
  for (const user of PROFILES) {
    await fetchUserFixture(user, token);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
