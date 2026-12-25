import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dependencyRarity } from "../../src/semantic/dependencies.js";
import { buildRelations, companionRole, reasonLine } from "../../src/semantic/relations.js";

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
});
