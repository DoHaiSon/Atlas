import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_HOSTS,
  assertAllowedUrl,
  buildAtlasFromRaw,
  classifyRepoType,
  cleanReadme,
  compareProfiles,
  computeDependencySimilarity,
  extractTokens,
  fetchProfileData,
  parseManifests,
} from "../../src/semantic/index.js";
import { clusterDocuments } from "../../src/semantic/clustering.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC_DIR = join(ROOT, "src");

/**
 * Recursively list all files inside a directory.
 *
 * Parameters
 * ----------
 * dir
 *     Directory path to traverse.
 *
 * Returns
 * -------
 * Array of absolute file paths.
 */
function walkFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(full));
    else files.push(full);
  }
  return files;
}

/**
 * Build a minimal fetch response double with optional headers and body.
 *
 * Parameters
 * ----------
 * options
 *     Response configuration with status, ok, jsonBody, textBody, and headersMap.
 *
 * Returns
 * -------
 * Response-like object for ``fetchProfileData``.
 */
function fakeResponse({ status = 200, ok = true, jsonBody = [], textBody = "", headersMap = {} } = {}) {
  const normalized = Object.fromEntries(
    Object.entries(headersMap).map(([k, v]) => [k.toLowerCase(), String(v)]),
  );
  return {
    status,
    ok,
    headers: {
      get: (name) => normalized[name.toLowerCase()] ?? null,
    },
    json: async () => jsonBody,
    text: async () => textBody,
  };
}

/**
 * Create a realistic multi-topic synthetic repository fixture for clustering tests.
 *
 * Returns
 * -------
 * Array of raw repository objects spanning ML, CLI, and web topics.
 */
function sampleRawRepos() {
  return [
    {
      name: "neural-transformer",
      fullName: "alice/neural-transformer",
      description: "Transformer attention layers and tokenizers in PyTorch",
      language: "Python",
      topics: ["transformers", "pytorch", "attention"],
      fork: false,
      sizeKB: 420,
      createdAt: "2024-02-01T00:00:00Z",
      pushedAt: "2026-01-10T00:00:00Z",
      htmlUrl: "https://github.com/alice/neural-transformer",
      readme: "# Neural Transformer\nSelf-attention transformer blocks and training loops in PyTorch.",
      files: ["pyproject.toml", "src/attention.py"],
      manifests: { "pyproject.toml": 'dependencies = ["torch", "numpy"]' },
    },
    {
      name: "attention-bench",
      fullName: "alice/attention-bench",
      description: "Benchmark suite for PyTorch transformer attention kernels",
      language: "Python",
      topics: ["pytorch", "benchmark", "transformers"],
      fork: false,
      sizeKB: 240,
      createdAt: "2024-06-01T00:00:00Z",
      pushedAt: "2026-02-01T00:00:00Z",
      htmlUrl: "https://github.com/alice/attention-bench",
      readme: "# Attention Bench\nBenchmark results comparing PyTorch attention kernels and memory usage.",
      files: ["pyproject.toml", "bench.py"],
      manifests: { "pyproject.toml": 'dependencies = ["torch", "numpy"]' },
    },
    {
      name: "nanograd-from-scratch",
      fullName: "alice/nanograd-from-scratch",
      description: "Minimalist autograd engine and transformer training tutorial",
      language: "Python",
      topics: ["autograd", "pytorch", "transformers"],
      fork: false,
      sizeKB: 120,
      createdAt: "2024-09-01T00:00:00Z",
      pushedAt: "2026-03-01T00:00:00Z",
      htmlUrl: "https://github.com/alice/nanograd-from-scratch",
      readme: "# Nanograd\nBuilt for learning autograd and PyTorch transformer training from scratch.",
      files: ["requirements.txt", "train.py"],
      manifests: { "requirements.txt": "torch==2.3.0\nnumpy>=1.26" },
    },
    {
      name: "fastgrep-cli",
      fullName: "alice/fastgrep-cli",
      description: "Fast command-line regex search tool written in Rust",
      language: "Rust",
      topics: ["cli", "regex", "search"],
      fork: false,
      sizeKB: 310,
      createdAt: "2023-03-01T00:00:00Z",
      pushedAt: "2025-11-01T00:00:00Z",
      htmlUrl: "https://github.com/alice/fastgrep-cli",
      readme: "# Fastgrep CLI\nUsage: fastgrep pattern path. Terminal regex search powered by clap.",
      files: ["Cargo.toml", "src/main.rs"],
      manifests: { "Cargo.toml": '[dependencies]\nclap = "4.5"\nregex = "1.10"' },
    },
    {
      name: "csvcut-cli",
      fullName: "alice/csvcut-cli",
      description: "Command-line CSV filtering and terminal formatting utility",
      language: "Rust",
      topics: ["cli", "csv", "terminal"],
      fork: false,
      sizeKB: 180,
      createdAt: "2023-05-01T00:00:00Z",
      pushedAt: "2025-12-01T00:00:00Z",
      htmlUrl: "https://github.com/alice/csvcut-cli",
      readme: "# Csvcut CLI\nUsage: csvcut --columns a,b file.csv. Built with clap and regex.",
      files: ["Cargo.toml", "src/main.rs"],
      manifests: { "Cargo.toml": '[dependencies]\nclap = "4.5"\nregex = "1.10"' },
    },
    {
      name: "logparse-cli",
      fullName: "alice/logparse-cli",
      description: "Terminal utility for regex log parsing and JSON export",
      language: "Rust",
      topics: ["cli", "logs", "regex"],
      fork: false,
      sizeKB: 160,
      createdAt: "2023-08-01T00:00:00Z",
      pushedAt: "2026-01-20T00:00:00Z",
      htmlUrl: "https://github.com/alice/logparse-cli",
      readme: "# Logparse\nCommand-line regex parser for structured server logs.",
      files: ["Cargo.toml", "src/main.rs"],
      manifests: { "Cargo.toml": '[dependencies]\nclap = "4.5"\nregex = "1.10"' },
    },
    {
      name: "atlas-web-dashboard",
      fullName: "alice/atlas-web-dashboard",
      description: "Interactive React and Vite web app dashboard for telemetry charts",
      language: "JavaScript",
      topics: ["react", "vite", "dashboard"],
      fork: false,
      sizeKB: 510,
      createdAt: "2025-01-01T00:00:00Z",
      pushedAt: "2026-03-10T00:00:00Z",
      htmlUrl: "https://github.com/alice/atlas-web-dashboard",
      readme: "# Atlas Web Dashboard\nInteractive frontend charts built with React and Vite.",
      files: ["index.html", "vite.config.js", "package.json"],
      manifests: { "package.json": JSON.stringify({ dependencies: { react: "^19.0.0", vite: "^6.0.0" } }) },
    },
    {
      name: "metrics-web-viewer",
      fullName: "alice/metrics-web-viewer",
      description: "Frontend telemetry viewer web app using React and Vite",
      language: "JavaScript",
      topics: ["react", "vite", "frontend"],
      fork: false,
      sizeKB: 440,
      createdAt: "2025-02-01T00:00:00Z",
      pushedAt: "2026-03-15T00:00:00Z",
      htmlUrl: "https://github.com/alice/metrics-web-viewer",
      readme: "# Metrics Viewer\nReact frontend web app for inspecting chart snapshots.",
      files: ["index.html", "vite.config.js", "package.json"],
      manifests: { "package.json": JSON.stringify({ dependencies: { react: "^19.0.0", vite: "^6.0.0" } }) },
    },
  ];
}

describe("semantic fetcher security and rate limits", () => {
  it("allows only the three public HTTPS hosts", () => {
    expect(Array.from(ALLOWED_HOSTS).sort()).toEqual([
      "api.github.com",
      "data.jsdelivr.com",
      "raw.githubusercontent.com",
    ]);

    expect(assertAllowedUrl("https://api.github.com/users/alice/repos").hostname).toBe("api.github.com");
    expect(assertAllowedUrl("https://raw.githubusercontent.com/alice/r/main/README.md").hostname).toBe(
      "raw.githubusercontent.com",
    );
    expect(assertAllowedUrl("https://data.jsdelivr.com/v1/packages/gh/alice/r@main").hostname).toBe(
      "data.jsdelivr.com",
    );

    expect(() => assertAllowedUrl("http://api.github.com/users/alice/repos")).toThrow(/disallowed host/i);
    expect(() => assertAllowedUrl("https://github.com/alice/r")).toThrow(/disallowed host/i);
    expect(() => assertAllowedUrl("https://evil.example.com/api")).toThrow(/disallowed host/i);
  });

  it("never sends a token from the public fetcher and parses rateLimit headers", async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const host = new URL(url).hostname;
      calls.push({ url, host, headers: init.headers || {} });

      if (host === "api.github.com") {
        return fakeResponse({
          headersMap: {
            "x-ratelimit-remaining": "4998",
            "x-ratelimit-limit": "5000",
            "x-ratelimit-reset": "1760000000",
          },
          jsonBody: [
            {
              name: "demo-repo",
              full_name: "alice/demo-repo",
              description: "Demo library",
              language: "JavaScript",
              topics: ["demo"],
              fork: false,
              default_branch: "main",
              size: 120,
              stargazers_count: 5,
              created_at: "2025-01-01T00:00:00Z",
              pushed_at: "2026-01-01T00:00:00Z",
              html_url: "https://github.com/alice/demo-repo",
            },
          ],
        });
      }

      if (host === "data.jsdelivr.com") {
        return fakeResponse({
          jsonBody: { files: [{ name: "/README.md" }, { name: "/package.json" }] },
        });
      }

      if (url.endsWith("/README.md")) {
        return fakeResponse({ textBody: "# Demo Repo\nSimple demo." });
      }
      if (url.endsWith("/package.json")) {
        return fakeResponse({ textBody: '{"dependencies":{"lucide":"^0.511.0"}}' });
      }
      return fakeResponse({ status: 404, ok: false });
    };

    const result = await fetchProfileData("alice", { token: "ghp_secret_test", fetchImpl });

    expect(result.rateLimit).toEqual({
      remaining: 4998,
      limit: 5000,
      reset: 1760000000,
    });
    expect(result.repos).toHaveLength(1);
    expect(result.repos[0].manifests["package.json"]).toContain("lucide");

    expect(calls.some((c) => c.url.includes("/languages"))).toBe(false);
    expect(calls.some((c) => c.url.includes("/graphql"))).toBe(false);
    expect(result.graphqlStats).toBeNull();
    expect(result.languageBytes).toBeNull();
    for (const call of calls) {
      expect(call.headers.Authorization).toBeUndefined();
      expect(JSON.stringify(call.headers)).not.toContain("ghp_secret_test");
    }
  });
});

describe("semantic text, manifests, and repo classification", () => {
  it("strips code blocks, BibTeX, badges, HTML, and URLs in cleanReadme", () => {
    const raw = [
      "<!-- hidden comment -->",
      "[![Build](https://img.shields.io/badge/build-ok-green.svg)](https://example.com/build)",
      "![Diagram](https://example.com/img.png)",
      "<h1>Semantic Atlas</h1>",
      "Read the [documentation](https://example.com/docs) or visit https://example.com/live.",
      "```js\nconst secret = 123\n```",
      "~~~py\nprint('ignored')\n~~~",
      "@article{demo2026, title={Ignored Paper}, author={Doe}}",
      "Use `inline_code` for parsing graphs.",
    ].join("\n");

    const cleaned = cleanReadme(raw, 200);
    expect(cleaned).toContain("Semantic Atlas");
    expect(cleaned).toContain("documentation");
    expect(cleaned).toContain("for parsing graphs");
    expect(cleaned).not.toContain("secret = 123");
    expect(cleaned).not.toContain("ignored");
    expect(cleaned).not.toContain("Ignored Paper");
    expect(cleaned).not.toContain("https://");
    expect(cleaned).not.toContain("<h1>");
    expect(cleaned).not.toContain("inline_code");
    expect(cleaned.length).toBeLessThanOrEqual(200);
  });

  it("filters author names and username tokens in extractTokens", () => {
    const extracted = extractTokens(
      {
        name: "do-hai-son-graph-explorer",
        description: "Built by Nguyen Tran John Smith for semantic clustering",
        topics: ["semantic-graph", "DoHaiSon"],
        language: "JavaScript",
        readme: "Author DoHaiSon and alice-dev built this clustering engine.",
      },
      "DoHaiSon",
    );

    expect(extracted.tokens).toContain("semantic");
    expect(extracted.tokens).toContain("clustering");
    expect(extracted.tokens).toContain("explorer");
    for (const filtered of ["dohaison", "hai", "son", "nguyen", "tran", "john", "smith"]) {
      expect(extracted.tokens).not.toContain(filtered);
    }
  });

  it("excludes raw language tokens when topic tokens suffice and emits domain bigrams", () => {
    const rich = extractTokens(
      {
        name: "object-tracking",
        description: "Multi sensor federated learning with channel estimation",
        topics: ["smart-contract", "differential-privacy"],
        language: "Python",
        readme: "Written in Python and JavaScript for tracking.",
      },
      "alice",
    );

    expect(rich.tokens).not.toContain("python");
    expect(rich.tokens).not.toContain("javascript");
    expect(rich.tokens).toContain("object_tracking");
    expect(rich.tokens).toContain("federated_learning");
    expect(rich.tokens).toContain("channel_estimation");
    expect(rich.tokens).toContain("smart_contract");
    expect(rich.tokens).toContain("differential_privacy");
    expect(rich.tokens).not.toContain("contract_differential");

    const sparse = extractTokens(
      {
        name: "demo",
        description: "",
        topics: [],
        language: "Rust",
        readme: "",
      },
      "alice",
    );
    expect(sparse.tokens).toContain("rust");
  });

  it("parses package manifests and computes pairwise dependency Jaccard similarity", () => {
    const pkgsA = parseManifests({
      "package.json": JSON.stringify({
        dependencies: { "@huggingface/transformers": "^3.5.1", three: "^0.174.0" },
        devDependencies: { vite_plugin: "^1.0.0" },
      }),
      "requirements.txt": "# comment\nnumpy>=1.26\ntorch==2.3.0\n-r base.txt",
    });
    expect(pkgsA).toEqual([
      "huggingface/transformers",
      "numpy",
      "three",
      "torch",
      "vite-plugin",
    ]);

    const pkgsB = parseManifests({
      "pyproject.toml": 'dependencies = ["torch>=2.0", "fastapi"]',
      "Cargo.toml": '[package]\nname = "demo"\n[dependencies]\nclap_derive = "4.0"\n[dev-dependencies]\ntokio = "1"',
      "go.mod": "module example.com/app\nrequire github.com/spf13/cobra v1.8.0",
    });
    expect(pkgsB).toEqual(["clap-derive", "fastapi", "github.com/spf13/cobra", "torch"]);

    const { matrix, edges } = computeDependencySimilarity(["repoA", "repoB", "repoC"], [
      ["torch", "numpy"],
      ["torch", "fastapi"],
      ["react"],
    ]);
    expect(matrix[0][0]).toBe(1);
    expect(matrix[0][1]).toBeCloseTo(1 / 3, 4);
    expect(matrix[1][0]).toBeCloseTo(1 / 3, 4);
    expect(matrix[0][2]).toBe(0);
    expect(edges).toEqual([
      {
        source: "repoA",
        target: "repoB",
        sharedDeps: ["torch"],
        jaccard: 0.3333,
      },
    ]);
  });

  it("classifies repository types with English labels", () => {
    const profile = classifyRepoType({ name: "alice", files: ["README.md"] }, "alice");
    expect(profile.typeId).toBe("profile-readme");
    expect(profile.label).toBe("Profile README");

    const cli = classifyRepoType(
      { name: "fastgrep-cli", description: "Command-line regex utility", files: ["Cargo.toml"], readme: "## Usage" },
      "alice",
      ["clap"],
    );
    expect(cli.typeId).toBe("cli-tool");
    expect(cli.label).toBe("CLI tool");

    const web = classifyRepoType(
      { name: "web-view", description: "Interactive web app dashboard", files: ["index.html", "vite.config.js"] },
      "alice",
      ["react", "vite"],
    );
    expect(web.typeId).toBe("web-app");
    expect(web.label).toBe("Web app");

    const paper = classifyRepoType(
      { name: "attention-paper", description: "Code for NeurIPS 2024 paper", files: ["paper.pdf"] },
      "alice",
    );
    expect(paper.typeId).toBe("paper-code");
    expect(paper.label).toBe("Paper code");

    const unknown = classifyRepoType({ name: "misc", description: "", readme: "", files: [] }, "alice");
    expect(unknown.typeId).toBe("uncertain");
    expect(unknown.label).toBe("Uncertain");

    for (const item of [profile, cli, web, paper, unknown]) {
      expect(item.label).not.toMatch(/[àáâãèéêìíòóôõùúýăđĩũơưạ-ỹ]/iu);
    }
  });
});

describe("buildAtlasFromRaw, compareProfiles, and language hygiene", () => {
  it("produces deterministic clusters with >= 60% keyword coverage and the same layout whatever the old seed", async () => {
    const rawRepos = sampleRawRepos();

    const atlas42 = await buildAtlasFromRaw("alice", rawRepos, {
      disableEmbeddings: true,
      seed: 42,
    });
    const atlas42Again = await buildAtlasFromRaw("alice", rawRepos, {
      disableEmbeddings: true,
      seed: 42,
    });
    const atlas99 = await buildAtlasFromRaw("alice", rawRepos, {
      disableEmbeddings: true,
      seed: 99,
    });

    expect(atlas42.method).toBe("tfidf");
    expect(atlas42.usedEmbeddings).toBe(false);
    expect(atlas42.repoCount).toBe(rawRepos.length);
    expect(atlas42.clusters.length).toBeGreaterThanOrEqual(2);

    for (const cluster of atlas42.clusters) {
      if (!cluster.isUncertain) {
        expect(cluster.keywordCoverage, `cluster ${cluster.id}`).toBeGreaterThanOrEqual(0.6);
      }
    }

    // Identical seed gives identical layout coordinates and cluster assignments.
    expect(atlas42.nodes).toEqual(atlas42Again.nodes);
    expect(atlas42.clusters).toEqual(atlas42Again.clusters);

    // The old seed is ignored: the layout comes from the profile itself.
    expect(atlas42.nodes.map((n) => ({ repoName: n.repoName, clusterId: n.clusterId, isUncertain: n.isUncertain })))
      .toEqual(atlas99.nodes.map((n) => ({ repoName: n.repoName, clusterId: n.clusterId, isUncertain: n.isUncertain })));
    expect(atlas42.clusters.map((c) => ({ id: c.id, repoNames: c.repoNames, keywords: c.keywords, confidence: c.confidence })))
      .toEqual(atlas99.clusters.map((c) => ({ id: c.id, repoNames: c.repoNames, keywords: c.keywords, confidence: c.confidence })));
    expect(atlas42.dependencyEdges).toEqual(atlas99.dependencyEdges);
    expect(atlas42.bridgeRepos).toEqual(atlas99.bridgeRepos);
    expect(atlas42.duplicatePairs).toEqual(atlas99.duplicatePairs);
    expect(atlas42.topicFlow).toEqual(atlas99.topicFlow);
    expect(atlas42.similarityMatrix).toEqual(atlas99.similarityMatrix);

    const coords42 = atlas42.nodes.map((n) => `${n.x},${n.y}`).join("|");
    const coords99 = atlas99.nodes.map((n) => `${n.x},${n.y}`).join("|");
    expect(coords42).toBe(coords99);
  });

  it("filters weak edges and marks isolated outliers uncertain in clusterDocuments", () => {
    const names = ["a1", "a2", "a3", "b1", "b2", "b3", "outlier"];
    const docs = names.map((name) => ({
      name,
      fullName: `alice/${name}`,
      tokenSet: new Set([name]),
      hasReadme: true,
      pushedAt: "2026-01-01T00:00:00Z",
    }));
    const sim = Array.from({ length: names.length }, (_, i) =>
      Array.from({ length: names.length }, (_, j) => {
        if (i === j) return 1;
        if (i < 3 && j < 3) return 0.8;
        if (i >= 3 && i < 6 && j >= 3 && j < 6) return 0.8;
        if (i === 6 || j === 6) return 0.03;
        return 0.02;
      }),
    );
    const tfidfVectors = names.map((name) => new Map([[name, 1]]));
    const globalMeanTfidf = new Map(names.map((name) => [name, 1 / names.length]));

    const result = clusterDocuments(docs, sim, tfidfVectors, globalMeanTfidf, 42);
    expect(result.assignments[6]).toBe(-1);
    expect(result.isUncertainFlags[6]).toBe(true);
    expect(result.assignments[0]).toBe(result.assignments[1]);
    expect(result.assignments[1]).toBe(result.assignments[2]);
    expect(result.assignments[3]).toBe(result.assignments[4]);
    expect(result.assignments[4]).toBe(result.assignments[5]);
    expect(result.assignments[0]).not.toBe(result.assignments[3]);
  });

  it("summarizes overlapping and disjoint profiles in English via compareProfiles", async () => {
    const rawA = sampleRawRepos();
    const rawB = rawA.slice(0, 4).map((repo) => ({ ...repo, fullName: `bob/${repo.name}` }));
    const rawC = [
      {
        name: "kernel-module",
        fullName: "carol/kernel-module",
        description: "Linux block device driver in C",
        language: "C",
        topics: ["linux", "kernel"],
        fork: false,
        sizeKB: 100,
        pushedAt: "2026-01-01T00:00:00Z",
        htmlUrl: "https://github.com/carol/kernel-module",
        readme: "Kernel block driver.",
        files: ["Makefile"],
        manifests: {},
      },
      {
        name: "usb-firmware",
        fullName: "carol/usb-firmware",
        description: "Embedded USB microcontroller driver in C",
        language: "C",
        topics: ["embedded", "firmware"],
        fork: false,
        sizeKB: 90,
        pushedAt: "2026-01-02T00:00:00Z",
        htmlUrl: "https://github.com/carol/usb-firmware",
        readme: "Microcontroller USB driver.",
        files: ["Makefile"],
        manifests: {},
      },
    ];

    const atlasA = await buildAtlasFromRaw("alice", rawA, { disableEmbeddings: true, seed: 42 });
    const atlasB = await buildAtlasFromRaw("bob", rawB, { disableEmbeddings: true, seed: 42 });
    const atlasC = await buildAtlasFromRaw("carol", rawC, { disableEmbeddings: true, seed: 42 });

    const overlap = compareProfiles(atlasA, atlasB);
    expect(overlap.userA).toBe("alice");
    expect(overlap.userB).toBe("bob");
    expect(overlap.sharedMatches.length).toBeGreaterThan(0);
    expect(overlap.summary).toContain("alice and bob share");
    expect(overlap.summary).not.toMatch(/[àáâãèéêìíòóôõùúýăđĩũơưạ-ỹ]/iu);

    const disjoint = compareProfiles(atlasA, atlasC);
    expect(disjoint.sharedMatches).toEqual([]);
    expect(disjoint.summary).toContain("little topic overlap");
  });

  it("contains zero Vietnamese diacritics anywhere in src/ outside Vietnamese locale files", () => {
    const vietnameseDiacritic = /[àáâãèéêìíòóôõùúýăđĩũơưạ-ỹ]/iu;
    const excluded = new Set(["src/i18n/vi.js", "src/i18n/pages-vi.js"]);

    for (const fullPath of walkFiles(SRC_DIR)) {
      const rel = relative(ROOT, fullPath).replaceAll("\\", "/");
      if (excluded.has(rel)) continue;

      let content = readFileSync(fullPath, "utf8");
      if (rel === "src/i18n/index.js") {
        content = content.replaceAll("Tiếng Việt", "");
      }
      if (rel === "src/rules/stopwords.json") {
        const parsed = JSON.parse(content);
        delete parsed.vietnamese;
        content = JSON.stringify(parsed);
      }

      expect(content, `unexpected Vietnamese diacritic in ${rel}`).not.toMatch(vietnameseDiacritic);
    }
  });
});
