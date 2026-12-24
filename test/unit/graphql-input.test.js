import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isGraphqlResult, normalizeGraphqlResult } from "../../src/semantic/graphql-input.js";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { checkQuery } from "../../scripts/check-graphql.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const load = (name) => JSON.parse(readFileSync(join(ROOT, "test/fixtures", name), "utf8"));
const query = readFileSync(join(ROOT, "public/swarm.graphql"), "utf8");

async function runPipeline(normalized) {
  return buildAtlasFromRaw(normalized.username, normalized.repos, {
    seed: 42,
    disableEmbeddings: true,
    user: normalized.user,
    graphqlStats: normalized.stats,
    languageBytes: normalized.languageBytes,
    statsSource: "export",
  });
}

describe("swarm.graphql", () => {
  it("is valid against the GitHub schema", () => {
    expect(checkQuery(query)).toEqual([]);
  });

  it("reports a bad field", () => {
    const errors = checkQuery(query.replace("stargazerCount", "starCount"));
    expect(errors.join(" ")).toMatch(/starCount/);
  });
});

describe("normalizeGraphqlResult", () => {
  it("maps one response and feeds the pipeline", async () => {
    const res = normalizeGraphqlResult(load("swarm-single.json"));
    expect(res.ok).toBe(true);
    expect(res.warnings).toEqual([]);
    const { username, user, stats, repos, languageBytes } = res.normalized;
    expect(username).toBe("tester");
    expect(user.followers).toBe(12);
    expect(user.public_repos).toBe(4);
    expect(user.organizations).toEqual(["lab-org"]);
    expect(stats.totalCommits).toBe(320);
    expect(stats.totalPRs).toBe(41);
    expect(stats.calendarDays).toHaveLength(14);
    expect(stats.contributionsByYear["2026"]).toBe(stats.totalContributions);
    expect(languageBytes.Python).toBeGreaterThan(52000);

    const mot = repos.find((r) => r.name === "mot-tracker");
    expect(mot.languages).toEqual({ Python: 52000, "Jupyter Notebook": 9000 });
    expect(mot.topics).toContain("kalman-filter");
    expect(mot.commitCount).toBe(210);
    expect(mot.viewerCommits).toBe(120);
    expect(mot.license).toBe("GPL-3.0");
    expect(mot.readmeFound).toBe(true);

    const notes = repos.find((r) => r.name === "private-notes");
    expect(notes.private).toBe(true);
    expect(notes.readme).toBe("");
    expect(notes.readmeFound).toBe(false);
    expect(notes.readmeNote).toBe("no README.md found");

    const atlas = await runPipeline(res.normalized);
    expect(atlas.repoCount).toBe(5);
    expect(atlas.stats.totalCommits.value).toBe(320);
  });

  it("merges slurped pages, dedups and keeps clashing names apart", async () => {
    const res = normalizeGraphqlResult(load("swarm-pages.json"));
    expect(res.ok).toBe(true);
    const { repos } = res.normalized;
    const names = repos.map((r) => r.fullName);
    expect(new Set(names).size).toBe(names.length);
    expect(repos).toHaveLength(7);
    expect(repos.map((r) => r.name)).toEqual(
      expect.arrayContaining(["tester/sdr-capture", "lab-org/sdr-capture", "scratch"]),
    );
    const empty = repos.find((r) => r.name === "scratch");
    expect(empty.commitCount).toBeUndefined();
    expect(empty.language).toBeNull();

    const atlas = await runPipeline(res.normalized);
    expect(atlas.repoCount).toBe(7);
  });

  it("warns when more pages exist", () => {
    const [page1] = load("swarm-pages.json");
    const res = normalizeGraphqlResult(page1);
    expect(res.ok).toBe(true);
    expect(res.warnings.join(" ")).toMatch(/More repositories/);
  });

  it("rejects other input with clear errors", () => {
    expect(isGraphqlResult({ username: "x", repos: [] })).toBe(false);
    expect(normalizeGraphqlResult({ username: "x", repos: [] }).errors[0]).toMatch(/GraphQL response/);
    expect(normalizeGraphqlResult([]).ok).toBe(false);
    expect(normalizeGraphqlResult({ errors: [{ message: "Bad credentials" }] }).errors[0]).toMatch(/Bad credentials/);
    expect(normalizeGraphqlResult({ data: { viewer: { login: "x" } } }).errors[0]).toMatch(/repositories/);
    const [p1, p2] = load("swarm-pages.json");
    const other = structuredClone(p2);
    other.data.viewer.login = "someone";
    expect(normalizeGraphqlResult([p1, other]).errors[0]).toMatch(/different accounts/);
  });
});
