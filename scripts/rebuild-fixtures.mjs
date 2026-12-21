import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buildAtlasFromRaw, DEFAULT_EMBEDDING_MODEL } from "../src/semantic/index.js";

const PROFILES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];
const OUT_DIR = path.resolve("public/data");

/**
 * Query GitHub API via authenticated gh CLI to gather user and GraphQL stats
 * for bundled offline sample fixtures.
 */
function ghJson(args) {
  try {
    const out = execSync(`gh api ${args}`, { encoding: "utf8" });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function fetchGraphqlStats(username) {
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
    const out = execFileSync(
      "gh",
      ["api", "graphql", "-f", `query=${query}`, "-f", `login=${username}`],
      { encoding: "utf8" },
    );
    const json = JSON.parse(out);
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
  } catch {
    return null;
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const user of PROFILES) {
    const fixture = JSON.parse(
      fs.readFileSync(path.resolve(`benchmarks/fixtures/${user}.json`), "utf8"),
    );
    const userObj = ghJson(`users/${user}`);
    const graphqlStats = fetchGraphqlStats(user);
    const apiRepos = ghJson(`"users/${user}/repos?per_page=100&sort=pushed"`);
    const apiRepoMap = new Map(
      Array.isArray(apiRepos) ? apiRepos.map((r) => [r.name, r]) : [],
    );

    const enrichedRepos = fixture.repos.map((r) => {
      const apiR = apiRepoMap.get(r.name);
      return {
        ...r,
        forksCount: apiR?.forks_count ?? r.forksCount ?? 0,
        openIssuesCount: apiR?.open_issues_count ?? r.openIssuesCount ?? 0,
        license: apiR?.license?.spdx_id ?? r.license ?? null,
        archived: apiR?.archived ?? r.archived ?? false,
      };
    });

    const atlas = await buildAtlasFromRaw(user, enrichedRepos, {
      modelId: DEFAULT_EMBEDDING_MODEL,
      cacheDir: path.resolve(
        ".cache/hf-models",
        DEFAULT_EMBEDDING_MODEL.replace("/", "__"),
      ),
      user: userObj,
      graphqlStats,
      statsSource: "export",
    });

    const outPath = path.join(OUT_DIR, `${user}.atlas.json`);
    fs.writeFileSync(outPath, JSON.stringify(atlas, null, 2), "utf8");
    console.log(
      `Rebuilt ${user}.atlas.json: ${atlas.repoCount} repos, ${atlas.clusters.length} clusters, rank=${atlas.stats.rank.level || "N/A"} (${atlas.method})`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
