import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildAtlasFromRaw,
  buildRelations,
  buildTimeline,
  profileSeed,
  stableSeed,
} from "../../src/semantic/index.js";
import { normalizeGraphqlResult } from "../../src/semantic/graphql-input.js";

const REF = "2026-12-24T00:00:00Z";
const REASON =
  /^(fork of|uses|docs for|demo of|template for|tests for|copy of|plugin for|new version of|builds on|links to|shared rare deps:|shared topics:|same name family:|both about) .+$|^same language$/;

function fixture(name) {
  return JSON.parse(readFileSync(new URL(`../../benchmarks/fixtures/${name}.json`, import.meta.url)));
}

function published(name) {
  return JSON.parse(readFileSync(new URL(`../../public/data/${name}.atlas.json`, import.meta.url)));
}

function plainTimeline(t) {
  return {
    ...t,
    repos: [...t.repos].map(([name, { sizeAt, state, ...r }]) => [name, { ...r, sizes: t.years.map(sizeAt), states: t.years.map(state) }]),
  };
}

async function swarm(name) {
  const data = JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));
  const { normalized } = normalizeGraphqlResult(data);
  const atlas = await buildAtlasFromRaw(normalized.username, normalized.repos, {
    disableEmbeddings: true,
    graphqlStats: normalized.stats,
    statsSource: "file",
  });
  return { atlas, normalized };
}

describe("buildTimeline", () => {
  for (const name of ["DoHaiSon", "karpathy"]) {
    it(`${name}: years, sizes and states from public data`, async () => {
      const { repos } = fixture(name);
      const atlas = await buildAtlasFromRaw(name, repos, { disableEmbeddings: true });
      const t = buildTimeline(atlas, repos, null, { referenceDate: REF });
      const again = buildTimeline(atlas, repos, null, { referenceDate: REF });
      expect(plainTimeline(t)).toEqual(plainTimeline(again));

      expect(t.years.at(-1)).toBe(2026);
      expect(t.repos.size).toBe(atlas.nodes.length);
      for (const [repoName, r] of t.repos) {
        const raw = repos.find((x) => x.name === repoName);
        expect(r.created).toBe(new Date(raw.createdAt).toISOString());
        expect(r.state(r.activeFrom - 1)).toBe("none");
        expect(r.sizeAt(r.activeFrom - 1)).toBe(0);
        expect(r.sizeAt(2026)).toBe(1);
        for (let i = 1; i < t.years.length; i += 1) {
          expect(r.sizeAt(t.years[i])).toBeGreaterThanOrEqual(r.sizeAt(t.years[i - 1]));
        }
        // Public data has no yearly activity: a multi-year repo is a guess.
        expect(r.estimated).toBe(r.activeFrom !== r.activeTo);
      }
      expect(t.areasByYear.map((y) => y.year)).toEqual(t.years);
      const last = t.areasByYear.at(-1).areas.reduce((sum, a) => sum + a.repos, 0);
      expect(last).toBe(atlas.nodes.length);
    });
  }

  it("current-year state matches the activity cut-offs", () => {
    const atlas = {
      username: "u",
      generatedAt: REF,
      nodes: [
        { repoName: "now", clusterId: 0, createdAt: "2020-02-01T00:00:00Z", pushedAt: "2026-12-01T00:00:00Z" },
        { repoName: "slow", clusterId: 0, createdAt: "2021-02-01T00:00:00Z", pushedAt: "2026-05-01T00:00:00Z" },
        { repoName: "old", clusterId: 0, createdAt: "2022-02-01T00:00:00Z", pushedAt: "2023-03-01T00:00:00Z" },
      ],
      clusters: [{ id: 0, isUncertain: false, keywords: ["x"], repoNames: ["now", "slow", "old"] }],
    };
    const t = buildTimeline(atlas, [], null);
    expect(t.years).toEqual([2020, 2021, 2022, 2023, 2024, 2025, 2026]);
    expect(t.repos.get("now").state(2026)).toBe("active");
    expect(t.repos.get("slow").state(2026)).toBe("slowing");
    expect(t.repos.get("old").state(2022)).toBe("active");
    expect(t.repos.get("old").state(2023)).toBe("slowing");
    expect(t.repos.get("old").state(2026)).toBe("dormant");
    expect(t.repos.get("old").sizeAt(2025)).toBe(1);
  });

  it("marks a repo estimated and never guesses a start when createdAt is missing", () => {
    const atlas = published("DoHaiSon");
    const stripped = { ...atlas, nodes: atlas.nodes.map(({ createdAt: _c, ...n }) => n) };
    const t = buildTimeline(stripped, [], null, { referenceDate: REF });
    for (const r of t.repos.values()) {
      expect(r.created).toBeNull();
      expect(r.estimated).toBe(true);
      expect(r.activeFrom).toBe(r.activeTo);
    }
  });

  it("bundled samples carry createdAt, so the app gets real start years", () => {
    for (const name of ["DoHaiSon", "karpathy", "simonw", "BurntSushi"]) {
      const atlas = published(name);
      expect(atlas.nodes.every((n) => typeof n.createdAt === "string" && n.createdAt)).toBe(true);
      const t = buildTimeline(atlas, [], null);
      expect(t.years.length).toBeGreaterThan(1);
    }
  });

  it("token/file mode: commit totals pin the last year and contributions pass through", async () => {
    const { atlas, normalized } = await swarm("swarm-single.json");
    const t = buildTimeline(atlas, normalized.repos, normalized.stats, { referenceDate: "2026-12-14T00:00:00Z" });
    const motNode = atlas.nodes.find((n) => n.repoName === "mot-tracker");
    expect(motNode.commitCount).toBe(210);
    expect(motNode.viewerCommits).toBe(120);
    // The atlas alone is enough: nodes carry the commit numbers.
    expect(buildTimeline(atlas, [], null, { referenceDate: "2026-12-14T00:00:00Z" }).repos.get("mot-tracker").lastYearCommits).toBe(120);
    const mot = t.repos.get("mot-tracker");
    expect(mot.lastYearCommits).toBe(120);
    expect(mot.estimated).toBe(true);
    expect(t.contributionsByYear).toEqual(normalized.stats.contributionsByYear);
    expect(mot.sizeAt(2025)).toBeGreaterThan(0);
    expect(mot.sizeAt(2025)).toBeLessThanOrEqual(1 - 120 / 210 + 0.05);
    const pages = await swarm("swarm-pages.json");
    const t2 = buildTimeline(pages.atlas, pages.normalized.repos, pages.normalized.stats);
    expect(t2.repos.size).toBe(pages.atlas.nodes.length);
  });

  it("public stats without contributions give null, not zeros", async () => {
    const { repos } = fixture("DoHaiSon");
    const atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true });
    expect(buildTimeline(atlas, repos, null, { referenceDate: REF }).contributionsByYear).toBeNull();
  });
});

describe("buildRelations", () => {
  for (const name of ["DoHaiSon", "karpathy"]) {
    it(`${name}: neighbours are sorted, plain-word and stable`, async () => {
      const { repos } = fixture(name);
      const atlas = await buildAtlasFromRaw(name, repos, { disableEmbeddings: true });
      const rel = buildRelations(atlas, repos, { referenceDate: REF });
      const rel2 = buildRelations(atlas, repos, { referenceDate: REF });
      for (const node of atlas.nodes) {
        const list = rel.neighbours(node.repoName, 4);
        expect(list).toEqual(rel2.neighbours(node.repoName, 4));
        expect(list.length).toBeLessThanOrEqual(4);
        for (let i = 1; i < list.length; i += 1) expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
        for (const item of list) {
          expect(item.repo).not.toBe(node.repoName);
          expect(item.reasons.some((r) => r !== "same language")).toBe(true);
          for (const reason of item.reasons) expect(reason).toMatch(REASON);
        }
      }
      expect(rel.edges().length).toBeGreaterThan(0);
    });
  }

  it("names shared dependencies from the atlas", async () => {
    const atlas = published("DoHaiSon");
    const rel = buildRelations(atlas, fixture("DoHaiSon").repos, { referenceDate: REF });
    const cfp = rel.neighbours("cfp", 10).find((n) => n.repo === "reachable");
    // Tooling (playwright, vite, vitest) is shared by many repos and says nothing.
    expect(cfp.reasons).toContain("shared rare deps: resvg/resvg-js");
  });

  it("works from a bundled sample alone and keeps area edges inside the area", async () => {
    const atlas = published("karpathy");
    const rel = buildRelations(atlas, [], { referenceDate: REF });
    const { buildAnswers } = await import("../../src/semantic/answers.js");
    const answers = buildAnswers(atlas, { referenceDate: REF });
    const area = answers.areas[0];
    const members = new Set(area.repos);
    for (const edge of rel.edgesForArea(area.id)) {
      expect(members.has(edge.source) && members.has(edge.target)).toBe(true);
    }
    expect(rel.edgesForArea("no-such-area")).toEqual([]);
    expect(rel.neighbours("no-such-repo")).toEqual([]);
  });

  it("reads topics and fork parents from raw repos", () => {
    const atlas = {
      username: "me",
      generatedAt: REF,
      nodes: [
        { repoName: "a", clusterId: 0, language: "Go", topTerms: [] },
        { repoName: "b", clusterId: 0, language: "Go", topTerms: [] },
      ],
      clusters: [{ id: 0, keywords: ["x"], repoNames: ["a", "b"] }],
      similarityMatrix: [[1, 0.3], [0.3, 1]],
      dependencyEdges: [],
    };
    const raw = [
      { name: "a", topics: ["Radar", "tracking"] },
      { name: "b", topics: ["radar"], parent: { full_name: "me/a" } },
    ];
    const [rel] = buildRelations(atlas, raw).neighbours("a");
    expect(rel.reasons).toEqual(["fork of a", "shared topics: radar", "same language"]);
    expect(rel.why.map((w) => w.kind)).toEqual(["fork", "topics", "language"]);
  });

  it("rebuilds similarity when the atlas has none (file mode)", async () => {
    const { atlas, normalized } = await swarm("swarm-pages.json");
    const { similarityMatrix: _drop, ...noMatrix } = atlas;
    const rel = buildRelations(noMatrix, normalized.repos);
    const name = atlas.nodes[0].repoName;
    expect(Array.isArray(rel.neighbours(name))).toBe(true);
  });
});

describe("deterministic layout", () => {
  it("ignores the old seed and gives the same layout for the same profile", async () => {
    const { repos } = fixture("DoHaiSon");
    const a = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 1 });
    const b = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 999 });
    expect(a.nodes.map((n) => [n.x, n.y])).toEqual(b.nodes.map((n) => [n.x, n.y]));
    expect(a.nodes.every((n) => typeof n.createdAt === "string")).toBe(true);
  });

  it("stableSeed is order independent and profileSeed follows the repo set", () => {
    expect(stableSeed(["b", "a"])).toBe(stableSeed(["a", "b"]));
    expect(stableSeed(["a"])).not.toBe(stableSeed(["b"]));
    const atlas = published("DoHaiSon");
    expect(profileSeed(atlas)).toBe(profileSeed(atlas));
    expect(profileSeed(atlas)).toBe(profileSeed("DoHaiSon", atlas.nodes.map((n) => n.repoName)));
    expect(profileSeed(atlas)).not.toBe(profileSeed(published("karpathy")));
  });
});
