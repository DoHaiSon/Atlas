// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildAnswers } from "../../src/semantic/answers.js";
import { HoverTip, RepoCard, cardData, oneLine, tipData } from "../../src/ui/repo-card.js";

const atlas = JSON.parse(readFileSync(join(process.cwd(), "public/data/DoHaiSon.atlas.json"), "utf8"));
const answers = buildAnswers(atlas, { referenceDate: atlas.generatedAt });

describe("item card data", () => {
  it("shows a repo's area, activity, start-here mark, one line and links", () => {
    const pick = answers.startHere[0].repo;
    const data = cardData({ id: pick, kind: "repo" }, atlas, answers);
    expect(data.title).toBe(pick);
    expect(data.startHere).toBe(true);
    expect(data.area).toBeTruthy();
    expect(["active", "slowing", "dormant", null]).toContain(data.activity);
    expect(data.links[0]).toMatchObject({ key: "card.repo" });
    expect(data.links[0].href).toMatch(/^https:\/\/github\.com\//);
  });

  it("adds a homepage link only when it is a web address", () => {
    const node = { ...atlas.nodes[0], homepage: "https://example.org/x" };
    const one = { ...atlas, nodes: [node] };
    expect(cardData({ id: node.repoName, kind: "repo" }, one, answers).links.map((l) => l.key)).toContain("card.homepage");
    const bad = { ...atlas, nodes: [{ ...node, homepage: "javascript:alert(1)" }] };
    expect(cardData({ id: node.repoName, kind: "repo" }, bad, answers).links.map((l) => l.key)).not.toContain("card.homepage");
  });

  it("shows an area with its count and best repo", () => {
    const area = answers.areas[0];
    const data = cardData({ id: area.id, kind: "area" }, atlas, answers);
    expect(data).toMatchObject({ kind: "area", title: area.name, count: area.repoCount });
    expect(data.links[0]).toMatchObject({ key: "card.best", label: area.bestRepo });
  });

  it("returns null for unknown items and keeps tooltips to one line", () => {
    expect(cardData({ id: "nope", kind: "repo" }, atlas, answers)).toBeNull();
    expect(cardData({ id: "nope", kind: "area" }, atlas, answers)).toBeNull();
    expect(oneLine("First sentence. Second one.")).toBe("First sentence.");
    expect(oneLine("x".repeat(200), 20)).toHaveLength(20);
    const tip = tipData({ id: answers.areas[0].id, kind: "area" }, atlas, answers);
    expect(tip.title).toBe(answers.areas[0].name);
  });
});

describe("related repos on the card", () => {
  it("keeps up to five known repos with their first reason and opens one on click", () => {
    const names = atlas.nodes.map((n) => n.repoName);
    const self = names[0];
    const related = [
      { repo: self, reasons: ["self"] },
      { repo: "not-a-repo", reasons: ["x"] },
      ...names.slice(1, 8).map((repo, i) => ({ repo, reasons: [`reason ${i}`, "more"] })),
    ];
    const data = cardData({ id: self, kind: "repo" }, atlas, answers, { related });
    expect(data.related).toHaveLength(5);
    expect(data.related[0]).toEqual({ repo: names[1], reason: "reason 0" });
    expect(cardData({ id: self, kind: "repo" }, atlas, answers).related).toEqual([]);

    const host = document.createElement("div");
    const onPickRelated = vi.fn();
    const card = RepoCard(host, { onPickRelated });
    card.show(data);
    const buttons = host.querySelectorAll(".item-card-rel");
    expect(buttons).toHaveLength(5);
    expect(buttons[0].textContent).toBe(`${names[1]}: reason 0`);
    buttons[1].click();
    expect(onPickRelated).toHaveBeenCalledWith(names[2]);
  });
});

describe("item card and tooltip", () => {
  it("renders, opens details and closes", () => {
    const host = document.createElement("div");
    const onDetails = vi.fn();
    const onClose = vi.fn();
    const card = RepoCard(host, { onDetails, onClose });
    const pick = answers.startHere[0].repo;
    card.show(cardData({ id: pick, kind: "repo" }, atlas, answers));
    expect(card.isOpen()).toBe(true);
    expect(host.querySelector(".item-card-title").textContent).toBe(pick);
    expect(host.querySelector(".item-card-link").target).toBe("_blank");
    host.querySelector(".item-card-more").click();
    expect(onDetails).toHaveBeenCalledWith(pick);
    host.querySelector(".item-card-close").click();
    expect(onClose).toHaveBeenCalled();
    expect(card.isOpen()).toBe(false);

    const tip = HoverTip(host);
    tip.show({ title: "A", line: "" }, { x: 10, y: 10 });
    expect(tip.element.hidden).toBe(false);
    tip.show(null);
    expect(tip.element.hidden).toBe(true);
  });
});

describe("homepage through the pipeline", () => {
  it("keeps a repo's homepage on its node for the card", async () => {
    const { buildAtlasFromRaw } = await import("../../src/semantic/index.js");
    const repos = [
      { name: "site", description: "My site", homepage: "https://example.org", topics: ["blog"], pushedAt: "2026-01-01T00:00:00Z", readme: "A blog site built with jekyll." },
      { name: "tool", description: "A tool", topics: ["cli"], pushedAt: "2026-01-01T00:00:00Z", readme: "Command line tool in rust." },
    ];
    const built = await buildAtlasFromRaw("someone", repos, { disableEmbeddings: true });
    const node = built.nodes.find((n) => n.repoName === "site");
    expect(node.homepage).toBe("https://example.org");
    expect(built.nodes.find((n) => n.repoName === "tool").homepage).toBeNull();
    const data = cardData({ id: "site", kind: "repo" }, built, null);
    expect(data.links.map((l) => l.key)).toEqual(["card.repo", "card.homepage"]);
  });
});

describe("item card stats", () => {
  it("shows only the single repo's own stats in cardData and DOM", () => {
    const sample = {
      nodes: [
        {
          repoName: "alpha",
          clusterId: 1,
          stars: 42,
          forks: 7,
          commitCount: 120,
          language: "Rust",
          size: 512,
          pushedAt: "2026-08-19T10:00:00Z",
          fork: true,
          archived: false,
          htmlUrl: "https://github.com/u/alpha",
          description: "Alpha crate",
        },
        {
          repoName: "beta",
          clusterId: 1,
          stars: 900,
          forks: 300,
          commitCount: 5000,
          language: "Python",
          size: 2048,
          pushedAt: "2026-09-01T10:00:00Z",
          fork: false,
          archived: false,
          htmlUrl: "https://github.com/u/beta",
          description: "Beta tool",
        },
      ],
    };
    const data = cardData({ id: "alpha", kind: "repo" }, sample, null);
    expect(data.stats).toEqual({
      stars: 42,
      forks: 7,
      commits: 120,
      language: "Rust",
      sizeKb: 512,
      updated: "2026-08",
      isFork: true,
    });

    const host = document.createElement("div");
    const card = RepoCard(host);
    card.show(data);
    const statVals = [...host.querySelectorAll(".item-card-stats .item-stat-val")].map((el) => el.textContent);
    expect(statVals).toEqual(["42", "7", "120", "Rust", "512 KB", "2026-08"]);
    expect(statVals).not.toContain("942");
    expect(statVals).not.toContain("Python");
    const badges = [...host.querySelectorAll(".badge-row .badge")].map((el) => el.textContent);
    expect(badges).toContain("Fork");
  });

  it("shows summed group stats and top languages for an area", () => {
    const sampleAtlas = {
      nodes: [
        { repoName: "r1", clusterId: 2, stars: 10, forks: 1, commitCount: 50, language: "Python", size: 200, archived: false },
        { repoName: "r2", clusterId: 2, stars: 25, forks: 4, commitCount: 30, language: "Python", size: 300, archived: true },
        { repoName: "r3", clusterId: 2, stars: 5, forks: 2, language: "Go", size: 1500, archived: false },
        { repoName: "r4", clusterId: 2, stars: 1, forks: 0, language: "Rust", size: 100, archived: false },
        { repoName: "r5", clusterId: 2, stars: 0, forks: 0, language: "TypeScript", size: 50, archived: false },
        { repoName: "other", clusterId: 9, stars: 999, forks: 888, language: "Java", size: 9999, archived: false },
      ],
    };
    const sampleAnswers = {
      areas: [
        {
          id: "area-2",
          name: "Backend",
          summary: "Services and tools.",
          bestRepo: "r2",
          repoCount: 5,
          repos: ["r1", "r2", "r3", "r4", "r5"],
          clusterIds: [2],
        },
      ],
      urls: { r2: "https://github.com/u/r2" },
    };
    const data = cardData({ id: "area-2", kind: "area" }, sampleAtlas, sampleAnswers);
    expect(data.stats).toEqual({
      repos: 5,
      stars: 41,
      forks: 7,
      commits: 80,
      sizeKb: 2150,
      activeCount: 4,
      topLanguages: ["Python", "Go", "Rust"],
    });

    const host = document.createElement("div");
    const card = RepoCard(host);
    card.show(data);
    const stats = Object.fromEntries(
      [...host.querySelectorAll(".item-card-stats .item-stat")].map((cell) => [
        cell.querySelector(".item-stat-label").textContent,
        cell.querySelector(".item-stat-val").textContent,
      ]),
    );
    expect(stats).toEqual({
      Repos: "5",
      Stars: "41",
      Forks: "7",
      Commits: "80",
      Active: "4",
      Size: "2.1 MB",
      "Top languages": "Python, Go, Rust",
    });
  });

  it("falls back to clusterIds and returns null commits when none are present", () => {
    const sampleAtlas = {
      nodes: [
        { repoName: "a", clusterId: 3, stars: 3, forks: 1, language: "C", size: 100, archived: false },
        { repoName: "b", clusterId: 3, stars: 7, forks: 2, language: "C", size: 200, archived: false },
      ],
    };
    const sampleAnswers = {
      areas: [
        {
          id: "area-3",
          name: "Systems",
          summary: "Low-level code.",
          bestRepo: "b",
          repoCount: 2,
          repos: [],
          clusterIds: [3],
        },
      ],
      urls: {},
    };
    const data = cardData({ id: "area-3", kind: "area" }, sampleAtlas, sampleAnswers);
    expect(data.stats).toEqual({
      repos: 2,
      stars: 10,
      forks: 3,
      commits: null,
      sizeKb: 300,
      activeCount: 2,
      topLanguages: ["C"],
    });
  });
});

describe("area analysis and timeline", () => {
  it("computes method, confidence, deduplicated keywords, typeBreakdown, bridges, and chronological timeline", () => {
    const sampleAtlas = {
      method: "embeddings+tfidf",
      clusters: [
        { id: 1, confidence: 0.4, keywords: ["ml", "vision", "pytorch", "ml", "cnn", "gpu"] },
        { id: 2, confidence: 0.8, keywords: ["Vision", "cuda", "training", "distributed", "extra"] },
      ],
      bridgeRepos: [
        { repoName: "r-mid", primaryClusterId: 1, secondaryClusterId: 9 },
        { repoName: "unrelated", primaryClusterId: 7, secondaryClusterId: 8 },
      ],
      nodes: [
        { repoName: "r-late", clusterId: 1, createdAt: "2025-11-05T00:00:00Z", pushedAt: "2026-01-01T00:00:00Z", stars: 9, forks: 2, language: "Python", typeId: "library", archived: false, fork: false },
        { repoName: "r-mid", clusterId: 1, createdAt: "2023-05-10T00:00:00Z", pushedAt: "2024-02-01T00:00:00Z", stars: 3, forks: 0, language: "Python", typeId: "app", archived: true, fork: true },
        { repoName: "r-first", clusterId: 2, createdAt: "2021-01-20T00:00:00Z", pushedAt: "2021-06-01T00:00:00Z", stars: 1, forks: 1, language: "C++", typeId: "library", archived: false, fork: false },
        { repoName: "r-fourth", clusterId: 2, createdAt: "2024-03-01T00:00:00Z", pushedAt: "2025-03-01T00:00:00Z", stars: 4, forks: 0, language: "CUDA", typeId: "library", archived: false, fork: false },
        { repoName: "r-fifth", clusterId: 2, createdAt: "2026-02-01T00:00:00Z", pushedAt: "2026-02-10T00:00:00Z", stars: 0, forks: 0, language: "Python", typeId: "app", archived: false, fork: false },
      ],
    };
    const sampleAnswers = {
      areas: [
        {
          id: "area-ml",
          name: "Vision & ML",
          summary: "Deep learning projects.",
          bestRepo: "r-late",
          repoCount: 5,
          repos: ["r-late", "r-mid", "r-first", "r-fourth", "r-fifth"],
          clusterIds: [1, 2],
        },
      ],
      urls: { "r-late": "https://github.com/u/r-late" },
    };

    const data = cardData({ id: "area-ml", kind: "area" }, sampleAtlas, sampleAnswers);
    expect(data.analysis.method).toBe("embeddings+tfidf");
    expect(data.analysis.confidence).toBe(0.6);
    expect(data.analysis.keywords).toEqual(["ml", "vision", "pytorch", "cnn", "gpu", "cuda", "training", "distributed"]);
    expect(data.analysis.typeBreakdown).toEqual([
      { typeId: "library", count: 3 },
      { typeId: "app", count: 2 },
    ]);
    expect(data.analysis.bridges).toEqual(["r-mid"]);
    expect(data.analysis.timeline.map((t) => t.repo)).toEqual(["r-first", "r-mid", "r-fourth", "r-late", "r-fifth"]);
    expect(data.analysis.timeline[0]).toEqual({
      repo: "r-first",
      created: "2021-01",
      pushed: "2021-06",
      stars: 1,
      forks: 1,
      language: "C++",
      dormant: false,
      isFork: false,
    });
    expect(data.analysis.timeline[1]).toMatchObject({ repo: "r-mid", dormant: true, isFork: true });

    const host = document.createElement("div");
    const onDetails = vi.fn();
    const onPickRelated = vi.fn();
    const card = RepoCard(host, { onDetails, onPickRelated });
    card.show(data);

    const badges = [...host.querySelectorAll(".badge-row .badge")].map((b) => b.textContent);
    expect(badges).toContain("Method: MiniLM");
    expect(badges).toContain("Confidence: 60%");

    const kwPills = [...host.querySelectorAll(".item-card-keywords .keyword-pill")].map((k) => k.textContent);
    expect(kwPills).toEqual(data.analysis.keywords);

    const tlRows = [...host.querySelectorAll(".item-card-timeline .item-card-tl-row")];
    expect(tlRows).toHaveLength(4);
    expect(tlRows[0].querySelector(".tl-date").textContent).toBe("2021-01");
    expect(tlRows[0].querySelector(".tl-repo").textContent).toBe("r-first");

    tlRows[1].querySelector(".tl-repo").click();
    expect(onPickRelated).toHaveBeenCalledWith("r-mid");

    host.querySelector(".item-card-more").click();
    expect(onDetails).toHaveBeenCalledWith("area-ml", "area");
  });

  it("defaults analysis method to tfidf and handles missing confidence", () => {
    const sampleAtlas = {
      clusters: [{ id: 1, keywords: ["cli"] }],
      nodes: [{ repoName: "tool", clusterId: 1, stars: 0, forks: 0, archived: false }],
    };
    const sampleAnswers = {
      areas: [{ id: "area-cli", name: "CLI", summary: "Tools.", repoCount: 1, repos: ["tool"], clusterIds: [1] }],
      urls: {},
    };
    const data = cardData({ id: "area-cli", kind: "area" }, sampleAtlas, sampleAnswers);
    expect(data.analysis).toMatchObject({
      method: "tfidf",
      confidence: null,
      keywords: ["cli"],
      bridges: [],
    });
  });
});


