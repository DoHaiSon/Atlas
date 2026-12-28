import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dependencyRarity } from "../../src/semantic/dependencies.js";
import { buildRelations, companionRole, reasonLine } from "../../src/semantic/relations.js";
import { districtLinks } from "../../src/worlds/zoning/roads/links.js";

function published(name) {
  return JSON.parse(readFileSync(new URL(`../../public/data/${name}.atlas.json`, import.meta.url)));
}

const cache = new Map();
function relationsOf(profile) {
  if (!cache.has(profile)) cache.set(profile, buildRelations(published(profile), []));
  return cache.get(profile);
}

function link(profile, a, b) {
  return relationsOf(profile).neighbours(a, 500).find((r) => r.repo === b) ?? null;
}

// Hand-labelled from the W36 audit of the bundled profiles.
const LINKED = [
  ["BurntSushi", "aho-corasick", "memchr", "uses", ["memchr"]],
  ["BurntSushi", "bttf", "jiff", "uses", ["jiff"]],
  ["BurntSushi", "rust-csv", "xsv", "uses", ["rust-csv"]],
  ["BurntSushi", "wingo", "xgb", "uses", ["xgb"]],
  ["BurntSushi", "ripgrep", "ripgrep-release-test", "tests", ["ripgrep"]],
  ["BurntSushi", "memchr", "memchr-2.6-mov-regression", "tests", ["memchr"]],
  ["karpathy", "nanochat", "rustbpe", "uses", ["rustbpe"]],
  ["karpathy", "neuraltalk", "neuraltalk2", "version", ["neuraltalk"]],
  ["karpathy", "autoresearch", "nanochat", "dependency", ["kernels", "pyarrow", "rustbpe", "tiktoken"]],
  ["karpathy", "arxiv-sanity-lite", "covid-sanity", "family", ["sanity"]],
  ["simonw", "datasette", "datasette.io", "docs", ["datasette"]],
  ["simonw", "llm", "llm-typesafe", "uses", ["llm"]],
  ["simonw", "click-app", "click-app-template-repository", "template", ["click-app"]],
  ["simonw", "simonwillisonblog", "simonwillisonblog-backup", "copy", ["simonwillisonblog"]],
  ["simonw", "pge-outages", "sf-tree-history", "dependency", ["csv-diff"]],
  ["DoHaiSon", "Graduate_Thesis", "Master_Thesis", "family", ["thesis"]],
  ["DoHaiSon", "filedrop", "reachable", "dependency", ["lucide", "resvg/resvg-js"]],
];

// Linked before W36 only by an everyday package, tooling, a prefix or the owner's name.
const NOT_LINKED = [
  ["karpathy", "deep-vector-quantization", "llm.c"], // torch
  ["karpathy", "autoresearch", "hn-time-capsule"], // requests
  ["karpathy", "autoresearch", "neuraltalk"], // numpy
  ["karpathy", "llm-council", "reader3"], // fastapi, uvicorn
  ["karpathy", "llm-council", "llm.c"], // "llm" prefix
  ["BurntSushi", "aho-corasick", "quickcheck"], // log
  ["BurntSushi", "toml", "rust-cmail"], // a Rust "toml" crate is not the Go repo
  ["DoHaiSon", "W2E_smart_contract", "dohaison.github.io"], // prettier
  ["DoHaiSon", "DoHaiSon", "dohaison.github.io"], // owner's name
  ["simonw", "simonw", "simonwillisonblog"], // owner's name
];

describe("relations on the bundled profiles", () => {
  for (const [profile, a, b, kind, items] of LINKED) {
    it(`${profile}: ${a} and ${b} (${kind})`, () => {
      const rel = link(profile, a, b);
      expect(rel).not.toBeNull();
      expect(rel.why.find((w) => w.kind === kind)?.items).toEqual(items);
      expect(link(profile, b, a)?.score).toBe(rel.score);
    });
  }

  for (const [profile, a, b] of NOT_LINKED) {
    it(`${profile}: no link between ${a} and ${b}`, () => {
      expect(link(profile, a, b)).toBeNull();
    });
  }

  it("every edge has a concrete reason and no repo is a hub", () => {
    for (const profile of ["DoHaiSon", "karpathy", "simonw", "BurntSushi"]) {
      const edges = relationsOf(profile).edges(3);
      expect(edges.length).toBeGreaterThan(0);
      const degree = new Map();
      for (const e of edges) {
        expect(e.why.some((w) => w.kind !== "language")).toBe(true);
        expect(e.score).toBeGreaterThanOrEqual(0.2);
        for (const name of [e.source, e.target]) degree.set(name, (degree.get(name) ?? 0) + 1);
      }
      expect(Math.max(...degree.values())).toBeLessThanOrEqual(4);
      expect(edges).toEqual(buildRelations(published(profile), []).edges(3));
    }
  });
});

describe("relation rules", () => {
  const atlasOf = (nodes) => ({ username: "me", nodes: nodes.map((n) => ({ topTerms: [], dependencies: [], ...n })) });

  it("everyday packages and tooling alone make no link", () => {
    const atlas = atlasOf([
      { repoName: "alpha", language: "Python", dependencies: ["numpy", "pytest", "requests"], description: "Weather maps" },
      { repoName: "beta", language: "Python", dependencies: ["numpy", "pytest", "requests"], description: "Chess engine" },
      { repoName: "gamma", language: "Python", dependencies: ["filterpy", "motmetrics", "numpy"], description: "Tracker" },
      { repoName: "delta", language: "Python", dependencies: ["filterpy", "motmetrics", "numpy"], description: "Radar" },
      { repoName: "eps", language: "Python", dependencies: [], description: "Notes" },
    ]);
    const rel = buildRelations(atlas, []);
    expect(rel.neighbours("alpha")).toEqual([]);
    const [near] = rel.neighbours("gamma");
    expect(near.repo).toBe("delta");
    expect(near.reasons[0]).toBe("shared rare deps: filterpy, motmetrics");
  });

  it("a repo used by another, a README link and a fork parent are reasons", () => {
    const atlas = atlasOf([
      { repoName: "mot-tracker", language: "Python" },
      { repoName: "radar-app", language: "Python", dependencies: ["mot-tracker"] },
      { repoName: "site", language: "HTML" },
    ]);
    const raw = [{ name: "site", readme: "See [the tracker](https://github.com/me/mot-tracker)." }];
    const rel = buildRelations(atlas, raw);
    expect(rel.neighbours("radar-app")[0].reasons[0]).toBe("uses mot-tracker");
    expect(rel.neighbours("site")[0]).toMatchObject({ repo: "mot-tracker", reasons: ["links to mot-tracker"] });
  });

  it("companion names", () => {
    expect(companionRole("gr-ofdm", "gr-ofdm-docs")).toBe("docs");
    expect(companionRole("ripgrep", "ripgrep-release-test")).toBe("tests");
    expect(companionRole("neuraltalk", "neuraltalk2")).toBe("version");
    expect(companionRole("xgb", "xgbutil")).toBe("builds");
    expect(companionRole("nanoGPT", "build-nanogpt")).toBe("builds");
    expect(companionRole("llm.c", "llm-council")).toBeNull();
    expect(companionRole("tools", "tools-extra")).toBeNull();
    expect(companionRole("me", "me.github.io", "me")).toBeNull();
  });

  it("dependency rarity", () => {
    const lists = [["pytest", "numpy", "filterpy"], ["pytest", "numpy", "filterpy"], ["pytest"], ["pytest"], ["x"]];
    const { weight, rare } = dependencyRarity(lists);
    expect(weight("pytest")).toBe(0);
    expect(weight("numpy")).toBeLessThan(weight("filterpy"));
    expect(rare("filterpy")).toBe(true);
    expect(rare("numpy")).toBe(false);
  });

  it("reason lines in both languages use the road keys", () => {
    const t = (key, p) => `${key}=${p.list}`;
    expect(reasonLine({ kind: "uses", items: ["mot-tracker"] }, t)).toBe("road.uses=mot-tracker");
    expect(reasonLine({ kind: "dependency", items: ["a", "b", "c", "d"] }, t)).toBe("road.shared=a, b, c +1");
    expect(reasonLine({ kind: "nope", items: [] }, t)).toBe("");
  });

  it("domain bigrams, broader mentions, and stemmed family matching", () => {
    const atlas = atlasOf([
      {
        repoName: "mimo-sim",
        language: "Python",
        description: "Channel estimation for massive MIMO receivers",
      },
      {
        repoName: "ofdm-est",
        language: "Python",
        description: "OFDM channel estimation benchmark suite",
      },
      {
        repoName: "orbit-tracker",
        language: "Rust",
        description: "Satellite orbit tracker daemon",
      },
      {
        repoName: "orbit-tracking",
        language: "Rust",
        description: "Telemetry pipeline",
      },
      {
        repoName: "portal",
        language: "HTML",
        description: "Hosted at https://me.github.io/mimo-sim and documents `orbit-tracker`",
      },
      {
        repoName: "noise-a",
        language: "Python",
        description: "Alpha beta gamma delta",
      },
      {
        repoName: "noise-b",
        language: "Python",
        description: "Epsilon zeta eta theta",
      },
    ]);
    const rel = buildRelations(atlas, []);
    const mimoMatch = rel.neighbours("mimo-sim").find((r) => r.repo === "ofdm-est");
    expect(mimoMatch).toBeDefined();
    expect(mimoMatch.why.find((w) => w.kind === "about")?.items).toContain("channel_estimation");

    const portalLinks = rel.neighbours("portal").map((r) => [r.repo, r.why.find((w) => w.kind === "mentions")?.items]);
    expect(portalLinks).toContainEqual(["mimo-sim", ["mimo-sim"]]);
    expect(portalLinks).toContainEqual(["orbit-tracker", ["orbit-tracker"]]);

    const stemMatch = rel.neighbours("orbit-tracker").find((r) => r.repo === "orbit-tracking");
    expect(stemMatch).toBeDefined();
    expect(stemMatch.why.find((w) => w.kind === "family")?.items).toContain("track");
  });

  it("intra-group MST backbone keeps cohesive areas connected", () => {
    const nodes = [
      { repoName: "a1", clusterId: 1, dependencies: ["dep-a12", "dep-a13", "dep-bridge"] },
      { repoName: "a2", clusterId: 1, dependencies: ["dep-a12", "dep-a23"] },
      { repoName: "a3", clusterId: 1, dependencies: ["dep-a13", "dep-a23"] },
      { repoName: "b1", clusterId: 1, dependencies: ["dep-b12", "dep-b13", "dep-bridge"] },
      { repoName: "b2", clusterId: 1, dependencies: ["dep-b12", "dep-b23"] },
      { repoName: "b3", clusterId: 1, dependencies: ["dep-b13", "dep-b23"] },
      { repoName: "noise-1", clusterId: 2, dependencies: ["dep-n1"] },
      { repoName: "noise-2", clusterId: 2, dependencies: ["dep-n2"] },
      { repoName: "noise-3", clusterId: 2, dependencies: ["dep-n3"] },
      { repoName: "noise-4", clusterId: 2, dependencies: ["dep-n4"] },
    ];
    const atlas = atlasOf(nodes);
    const answers = { areas: [{ id: "area-1", repos: ["a1", "a2", "a3", "b1", "b2", "b3"] }] };
    const areaEdges = buildRelations(atlas, [], { answers }).edgesForArea("area-1", 2);

    const adj = new Map(["a1", "a2", "a3", "b1", "b2", "b3"].map((name) => [name, []]));
    for (const e of areaEdges) {
      adj.get(e.source).push(e.target);
      adj.get(e.target).push(e.source);
    }
    const visited = new Set(["a1"]);
    const queue = ["a1"];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const next of adj.get(cur) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    expect(visited.size).toBe(6);
    expect(Math.max(...[...adj.values()].map((list) => list.length))).toBeLessThanOrEqual(4);
  });

  it("cross-group filter rejects weak text-only noise and keeps structural or strong links", () => {
    const atlas = atlasOf([
      {
        repoName: "alpha-one",
        clusterId: 1,
        description: "radar telemetry solver bravo charlie",
      },
      {
        repoName: "beta-two",
        clusterId: 2,
        description: "radar telemetry notebook india juliet",
      },
      {
        repoName: "strong-one",
        clusterId: 1,
        description: "zero knowledge circuit compiler verifier",
      },
      {
        repoName: "other-two",
        clusterId: 2,
        description: "zero knowledge circuit compiler verifier",
      },
      {
        repoName: "dep-first",
        clusterId: 1,
        dependencies: ["rare-quantum-sdk"],
      },
      {
        repoName: "pkg-second",
        clusterId: 2,
        dependencies: ["rare-quantum-sdk"],
      },
    ]);
    const rel = buildRelations(atlas, []);
    const weakPair = rel.neighbours("alpha-one").find((r) => r.repo === "beta-two");
    expect(weakPair).toBeDefined();
    expect(weakPair.why.every((w) => w.kind === "about" || w.kind === "language")).toBe(true);
    expect(weakPair.score).toBeLessThan(0.3);

    const strongPair = rel.neighbours("strong-one").find((r) => r.repo === "other-two");
    expect(strongPair).toBeDefined();
    expect(strongPair.score).toBeGreaterThanOrEqual(0.3);

    const edges = rel.edges(3);
    const hasEdge = (a, b) => edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
    expect(hasEdge("alpha-one", "beta-two")).toBe(false);
    expect(hasEdge("strong-one", "other-two")).toBe(true);
    expect(hasEdge("dep-first", "pkg-second")).toBe(true);
  });

  it("districtLinks prioritizes structural bridges over noisy weak-text pairs", () => {
    const districtOf = new Map([
      ["s1", 1],
      ["s2", 2],
      ["t1", 3],
      ["t2", 3],
      ["t3", 3],
      ["t4", 3],
      ["t5", 3],
      ["u1", 4],
      ["u2", 4],
      ["u3", 4],
      ["u4", 4],
      ["u5", 4],
    ]);
    const edges = [
      { source: "s1", target: "s2", score: 0.8, why: [{ kind: "uses", items: ["s2"] }] },
      { source: "t1", target: "u1", score: 0.25, why: [{ kind: "about", items: ["alpha", "beta"] }] },
      { source: "t2", target: "u2", score: 0.25, why: [{ kind: "about", items: ["gamma", "delta"] }] },
      { source: "t3", target: "u3", score: 0.25, why: [{ kind: "about", items: ["epsilon", "zeta"] }] },
      { source: "t4", target: "u4", score: 0.25, why: [{ kind: "about", items: ["eta", "theta"] }] },
      { source: "t5", target: "u5", score: 0.25, why: [{ kind: "about", items: ["iota", "kappa"] }] },
    ];
    const links = districtLinks(edges, districtOf, []);
    expect(links).toHaveLength(2);
    expect(links[0].key).toBe("1|2");
    expect(links[0].weight).toBeGreaterThan(links[1].weight);
    expect(links[0].why[0].kind).toBe("uses");
  });

  it("districtLinks ranks why reasons by cumulative weight per kind", () => {
    const districtOf = new Map([
      ["a1", 1],
      ["b1", 2],
      ["a2", 1],
      ["b2", 2],
      ["a3", 1],
      ["b3", 2],
    ]);
    const edges = [
      { source: "a1", target: "b1", score: 0.22, why: [{ kind: "mentions", items: ["b1"] }] },
      { source: "a2", target: "b2", score: 0.8, why: [{ kind: "dependency", items: ["rare-pkg"] }] },
      { source: "a3", target: "b3", score: 0.75, why: [{ kind: "dependency", items: ["rare-pkg-2"] }] },
    ];
    const [link] = districtLinks(edges, districtOf, []);
    expect(link.why[0].kind).toBe("dependency");
    expect(link.why[1].kind).toBe("mentions");
  });
});
