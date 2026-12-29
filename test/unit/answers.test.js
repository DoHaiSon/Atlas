import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { MAX_AREAS, TIDY_ISSUES, buildAnswers } from "../../src/semantic/answers.js";

const REF = "2026-12-24T00:00:00Z";

function fixture(name) {
  return JSON.parse(readFileSync(new URL(`../../benchmarks/fixtures/${name}.json`, import.meta.url)));
}

function published(name) {
  return JSON.parse(readFileSync(new URL(`../../public/data/${name}.atlas.json`, import.meta.url)));
}

async function answersFor(name) {
  const { repos } = fixture(name);
  const atlas = await buildAtlasFromRaw(name, repos, { disableEmbeddings: true, seed: 42 });
  return { atlas, repos, answers: buildAnswers(atlas, { referenceDate: REF, repos }) };
}

function node(repoName, extra = {}) {
  return {
    repoName,
    clusterId: 0,
    description: `${repoName} does things`,
    hasReadme: true,
    readmeExcerpt: "x".repeat(300),
    stars: 0,
    forks: 0,
    license: "MIT",
    archived: false,
    language: "Python",
    pushedAt: "2026-12-01T00:00:00Z",
    dependencies: [],
    topTerms: [],
    typeId: "tool",
    htmlUrl: `https://github.com/u/${repoName}`,
    ...extra,
  };
}

function atlasOf(nodes, extra = {}) {
  return {
    username: "u",
    generatedAt: "2026-12-24T00:00:00Z",
    nodes,
    clusters: [{ id: 0, isUncertain: false, keywords: ["channel", "mimo"], keywordDocCounts: { channel: 3, mimo: 3 } }],
    duplicatePairs: [],
    ...extra,
  };
}

describe("buildAnswers on real profiles", () => {
  it("gives 3 to 6 plain-named areas that cover every repo", async () => {
    for (const name of ["DoHaiSon", "karpathy"]) {
      const { answers, repos } = await answersFor(name);
      expect(answers.areas.length).toBeGreaterThanOrEqual(3);
      expect(answers.areas.length).toBeLessThanOrEqual(MAX_AREAS);
      const covered = answers.areas.flatMap((a) => a.repos);
      expect(new Set(covered).size).toBe(repos.length);
      for (const area of answers.areas) {
        expect(area.name).not.toMatch(/[·%,]/);
        expect(area.summary).not.toMatch(/[·%]/);
        expect(area.repos).toContain(area.bestRepo);
        expect(area.repoCount).toBe(area.repos.length);
      }
      for (const repo of covered) expect(answers.urls[repo]).toMatch(/^https:\/\/github\.com\//);
    }
  });

  it("names DoHaiSon's research areas in plain words", async () => {
    const { answers } = await answersFor("DoHaiSon");
    const names = answers.areas.map((a) => a.name);
    expect(names).toContain("Wireless signals");
    expect(names).toContain("LaTeX and theses");
    expect(names.some((n) => n.startsWith("Blockchain"))).toBe(true);
  });

  it("picks 3 to 5 start-here repos with reasons, skipping forks", async () => {
    const { answers, repos } = await answersFor("karpathy");
    const forks = new Set(repos.filter((r) => r.fork).map((r) => r.name));
    expect(answers.startHere.length).toBeGreaterThanOrEqual(3);
    expect(answers.startHere.length).toBeLessThanOrEqual(5);
    expect(new Set(answers.startHere.map((p) => p.repo)).size).toBe(answers.startHere.length);
    for (const pick of answers.startHere) {
      expect(forks.has(pick.repo)).toBe(false);
      expect(pick.reason).toMatch(/^[A-Z]/);
      expect(pick.reason).not.toMatch(/[·%]/);
    }
    expect(answers.startHere[0].kind).toBe("stars");
  });

  it("is deterministic for a fixed reference date and never reads the clock", async () => {
    const { atlas, repos } = await answersFor("DoHaiSon");
    const spy = vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now called");
    });
    try {
      const a = buildAnswers(atlas, { referenceDate: REF, repos });
      const b = buildAnswers(atlas, { referenceDate: REF, repos });
      expect(a).toEqual(b);
      expect(a.referenceDate).toBe("2026-12-24T00:00:00.000Z");
    } finally {
      spy.mockRestore();
    }
  });

  it("does not flag what the data does not show", async () => {
    // The fixtures carry no licence or archived fields.
    const { answers } = await answersFor("DoHaiSon");
    const issues = new Set(answers.tidy.map((t) => t.issue));
    expect(issues.has("no-licence")).toBe(false);
    expect(issues.has("dormant-not-archived")).toBe(false);
    for (const item of answers.tidy) {
      expect(Object.keys(TIDY_ISSUES)).toContain(item.issue);
      expect(item.repos).toContain(item.repo);
    }
  });

  it("works on a published atlas without raw repos", () => {
    const answers = buildAnswers(published("DoHaiSon"), { referenceDate: REF });
    expect(answers.areas.length).toBeGreaterThanOrEqual(3);
    const dup = answers.tidy.find((t) => t.issue === "near-duplicate");
    expect(dup.repos.sort()).toEqual(["Graduate_Thesis", "Master_Thesis"]);
    expect(answers.tidy.some((t) => t.issue === "no-topics")).toBe(false);
  });
});

describe("buildAnswers rules", () => {
  it("needs a reference date", () => {
    expect(() => buildAnswers({ nodes: [] })).toThrow(/referenceDate/);
  });

  it("sorts repos into active, slowing and dormant from the reference date", () => {
    const atlas = atlasOf([
      node("a", { pushedAt: "2026-11-01T00:00:00Z" }),
      node("b", { pushedAt: "2026-05-01T00:00:00Z" }),
      node("c", { pushedAt: "2024-01-01T00:00:00Z" }),
      node("d", { pushedAt: "" }),
    ]);
    const { activity } = buildAnswers(atlas, { referenceDate: REF });
    const state = Object.fromEntries(activity.repos.map((r) => [r.repo, r.state]));
    expect(state).toEqual({ a: "active", b: "slowing", c: "dormant", d: "unknown" });
    expect(activity.byArea[0]).toMatchObject({ active: 1, slowing: 1, dormant: 1, unknown: 1 });
    expect(activity.byYearBasis).toBe("pushed");
    expect(activity.byYear.map((y) => y.year)).toEqual([2024, 2026]);
  });

  it("counts areas by creation year when raw repos give it", () => {
    const atlas = atlasOf([node("a"), node("b")]);
    const repos = [
      { name: "a", createdAt: "2020-03-01T00:00:00Z" },
      { name: "b", createdAt: "2022-03-01T00:00:00Z" },
    ];
    const { activity, areas } = buildAnswers(atlas, { referenceDate: REF, repos });
    expect(activity.byYearBasis).toBe("created");
    expect(activity.byYear).toEqual([
      { year: 2020, counts: { [areas[0].id]: 1 } },
      { year: 2022, counts: { [areas[0].id]: 1 } },
    ]);
  });

  it("uses language bytes when every repo has them, primary language otherwise", () => {
    const atlas = atlasOf([node("a"), node("b", { language: "C" })]);
    const withBytes = buildAnswers(atlas, {
      referenceDate: REF,
      repos: [
        { name: "a", languages: { Python: 100, C: 10 } },
        { name: "b", languages: { C: 500 } },
      ],
    });
    expect(withBytes.stack[0].basis).toBe("bytes");
    expect(withBytes.stack[0].languages[0]).toMatchObject({ name: "C", bytes: 510, repos: ["a", "b"] });

    const partial = buildAnswers(atlas, {
      referenceDate: REF,
      repos: [{ name: "a", languages: { Python: 100 } }],
    });
    expect(partial.stack[0].basis).toBe("primary");
    expect(partial.stack[0].languages.map((l) => l.name)).toEqual(["C", "Python"]);
  });

  it("flags each tidy issue only from known data", () => {
    const atlas = atlasOf(
      [
        node("bare", { description: "", hasReadme: false, license: null }),
        node("old", { pushedAt: "2022-01-01T00:00:00Z" }),
        node("put-away", { pushedAt: "2022-01-01T00:00:00Z", archived: true }),
        node("copy", { typeId: "fork-or-mirror", pushedAt: "2024-06-01T00:00:00Z" }),
        node("twin-a"),
        node("twin-b"),
      ],
      { duplicatePairs: [{ repoA: "twin-a", repoB: "twin-b", similarity: 0.9 }] },
    );
    const repos = [
      { name: "bare", description: "", readme: "", topics: [], license: null },
      { name: "copy", fork: true, createdAt: "2025-01-01T00:00:00Z", pushedAt: "2024-06-01T00:00:00Z" },
      { name: "old", readme: null, archived: false },
    ];
    const { tidy } = buildAnswers(atlas, { referenceDate: REF, repos });
    const got = tidy.map((t) => `${t.repo}:${t.issue}`);
    expect(got).toEqual([
      "bare:no-description",
      "bare:no-readme",
      "bare:no-topics",
      "bare:no-licence",
      "copy:fork-untouched",
      "old:dormant-not-archived",
      "twin-b:near-duplicate",
    ]);
    expect(tidy.find((t) => t.issue === "near-duplicate").repos).toEqual(["twin-b", "twin-a"]);
  });

  it("folds extra clusters into Other work beyond six areas", () => {
    const words = ["blockchain", "latex", "rust", "nfl", "blender", "twitter", "pandoc", "arduino"];
    const nodes = [];
    const clusters = words.map((word, id) => {
      for (let i = 0; i <= id; i += 1) nodes.push(node(`${word}-${i}`, { clusterId: id }));
      return { id, isUncertain: false, keywords: [word], keywordDocCounts: { [word]: id + 3 } };
    });
    const { areas } = buildAnswers({ username: "u", nodes, clusters }, { referenceDate: REF });
    expect(areas).toHaveLength(MAX_AREAS);
    expect(areas[areas.length - 1].name).toBe("Other work");
    expect(areas.reduce((n, a) => n + a.repoCount, 0)).toBe(nodes.length);
  });

  it("recognizes Object tracking, Federated learning, Earth observation, and Optimization and assignment", () => {
    const specs = [
      { id: 0, kw: ["object_tracking", "kalman", "radar"] },
      { id: 1, kw: ["federated_learning", "differential_privacy", "dpfl"] },
      { id: 2, kw: ["carbon", "methane", "satellite"] },
      { id: 3, kw: ["linear_assignment", "hungarian", "solver"] },
    ];
    const nodes = [];
    const clusters = [];
    for (const spec of specs) {
      for (let i = 0; i < 3; i += 1) {
        nodes.push(node(`r-${spec.id}-${i}`, { clusterId: spec.id, topTerms: spec.kw }));
      }
      clusters.push({
        id: spec.id,
        isUncertain: false,
        keywords: spec.kw,
        keywordDocCounts: Object.fromEntries(spec.kw.map((k) => [k, 3])),
      });
    }
    const { areas } = buildAnswers({ username: "u", nodes, clusters }, { referenceDate: REF });
    const names = areas.map((a) => a.name);
    expect(names).toContain("Object tracking");
    expect(names).toContain("Federated learning");
    expect(names).toContain("Earth observation");
    expect(names).toContain("Optimization and assignment");
  });
});
