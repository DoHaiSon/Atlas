import { describe, expect, it } from "vitest";
import {
  assertAllowedUrl,
  buildAtlasFromRaw,
  classifyRepoType,
  cleanReadme,
  compareProfiles,
  computeDependencySimilarity,
  detectPrefixGroups,
  extractTokens,
  fetchProfileData,
  parseManifests,
  type RawRepo
} from "../src/semantic/index.js";

function makeRepo(overrides: Partial<RawRepo> = {}): RawRepo {
  return {
    name: "sample-repo",
    fullName: "tester/sample-repo",
    description: "",
    language: "TypeScript",
    topics: [],
    fork: false,
    defaultBranch: "main",
    sizeKB: 120,
    stargazersCount: 5,
    createdAt: "2025-01-10T00:00:00Z",
    pushedAt: "2026-10-15T00:00:00Z",
    htmlUrl: "https://github.com/tester/sample-repo",
    readme: "",
    files: [],
    manifests: {},
    ...overrides
  };
}

describe("Host allowlist and token isolation", () => {
  it("allows only api.github.com, raw.githubusercontent.com, and data.jsdelivr.com over https", () => {
    expect(() => assertAllowedUrl("https://api.github.com/users/karpathy/repos")).not.toThrow();
    expect(() => assertAllowedUrl("https://raw.githubusercontent.com/karpathy/nanoGPT/master/README.md")).not.toThrow();
    expect(() => assertAllowedUrl("https://data.jsdelivr.com/v1/packages/gh/karpathy/nanoGPT@master?structure=flat")).not.toThrow();
    expect(() => assertAllowedUrl("https://evil.example.com/steal")).toThrow();
    expect(() => assertAllowedUrl("http://api.github.com/users/karpathy/repos")).toThrow();
  });

  it("never sends GitHub token to raw.githubusercontent.com or data.jsdelivr.com", async () => {
    const seenHeaders: Array<{ host: string; hasAuth: boolean }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const headers = new Headers(init?.headers);
      seenHeaders.push({ host: url.hostname, hasAuth: headers.has("Authorization") });

      if (url.hostname === "api.github.com") {
        return new Response(
          JSON.stringify([
            {
              name: "demo",
              full_name: "tester/demo",
              description: "Demo",
              language: "Python",
              topics: [],
              fork: false,
              default_branch: "main",
              size: 10,
              stargazers_count: 1,
              created_at: "2025-01-01T00:00:00Z",
              pushed_at: "2026-01-01T00:00:00Z",
              html_url: "https://github.com/tester/demo"
            }
          ]),
          { status: 200 }
        );
      }
      return new Response("", { status: 404 });
    };

    await fetchProfileData("tester", { token: "secret-pat", fetchImpl: mockFetch });

    const apiCalls = seenHeaders.filter((c) => c.host === "api.github.com");
    const nonApiCalls = seenHeaders.filter((c) => c.host !== "api.github.com");
    expect(apiCalls.length).toBeGreaterThan(0);
    expect(apiCalls.every((c) => c.hasAuth)).toBe(true);
    expect(nonApiCalls.length).toBeGreaterThan(0);
    expect(nonApiCalls.every((c) => !c.hasAuth)).toBe(true);
  });
});

describe("Text cleaning, stopword filtering, and dependency parsing", () => {
  it("strips code blocks, badges, BibTeX, and URLs from README", () => {
    const md = `
[![Build](https://img.shields.io/badge/build-passing-green)](https://example.com)
# My Project
Check [our guide](https://example.com/guide) for details.
\`\`\`python
print("ignore_this_code_token")
\`\`\`
@inproceedings{nguyen2024, title={Paper}, author={Nguyen, A and Tran, B}}
`;
    const cleaned = cleanReadme(md);
    expect(cleaned).not.toContain("ignore_this_code_token");
    expect(cleaned).not.toContain("img.shields.io");
    expect(cleaned).not.toContain("@inproceedings");
    expect(cleaned).toContain("our guide");
  });

  it("filters author names, boilerplate, and username tokens", () => {
    const repo = makeRepo({
      name: "nguyen-radio-estimation",
      description: "GitHub install license radio channel estimation by Nguyen and Tran",
      readme: "Using pytorch for channel estimation in wireless systems."
    });
    const { tokens } = extractTokens(repo, "DoHaiSon");
    expect(tokens).not.toContain("nguyen");
    expect(tokens).not.toContain("tran");
    expect(tokens).not.toContain("github");
    expect(tokens).not.toContain("install");
    expect(tokens).not.toContain("dohaison");
    expect(tokens).toContain("channel");
    expect(tokens).toContain("estimation");
  });

  it("parses package.json, requirements.txt, and computes Jaccard edges", () => {
    const depsA = parseManifests({
      "package.json": JSON.stringify({ dependencies: { react: "^18.0.0", three: "^0.170.0" } })
    });
    const depsB = parseManifests({
      "package.json": JSON.stringify({ dependencies: { three: "^0.170.0", vite: "^6.0.0" } })
    });
    const depsC = parseManifests({
      "requirements.txt": "torch>=2.0\nnumpy==1.26.0\n"
    });

    expect(depsA).toEqual(["react", "three"]);
    expect(depsC).toEqual(["numpy", "torch"]);

    const { edges } = computeDependencySimilarity(["a", "b", "c"], [depsA, depsB, depsC]);
    expect(edges).toHaveLength(1);
    expect(edges[0].sharedDeps).toEqual(["three"]);
    expect(edges[0].jaccard).toBeCloseTo(1 / 3, 3);
  });
});

describe("Declarative repo-type classifier", () => {
  it("classifies paper code, learning impl, scraper, plugin, dataset, and uncertain repos", () => {
    const prefixes = detectPrefixGroups(["llm-gemini", "llm-claude", "llm-ollama", "other"]);

    expect(
      classifyRepoType(
        makeRepo({ name: "MyPaper", description: 'Code for "Fast Attention" (NeurIPS 2024)' }),
        "tester",
        [],
        prefixes
      ).typeId
    ).toBe("paper-code");

    expect(
      classifyRepoType(
        makeRepo({ name: "nanoGPT", description: "Training GPT from scratch for learning" }),
        "tester",
        [],
        prefixes
      ).typeId
    ).toBe("learning-impl");

    expect(
      classifyRepoType(
        makeRepo({
          name: "scrape-outages",
          files: [".github/workflows/scrape.yml"],
          readme: "Scraped hourly via GitHub Actions cron"
        }),
        "tester",
        [],
        prefixes
      ).typeId
    ).toBe("scheduled-scraper");

    expect(
      classifyRepoType(
        makeRepo({ name: "llm-gemini", description: "Plugin for LLM adding Gemini support" }),
        "tester",
        [],
        prefixes
      ).typeId
    ).toBe("plugin");

    expect(
      classifyRepoType(
        makeRepo({
          name: "weather-corpus",
          description: "Weather dataset",
          files: ["a.csv", "b.csv", "c.parquet", "README.md"]
        }),
        "tester",
        [],
        prefixes
      ).typeId
    ).toBe("dataset");

    expect(
      classifyRepoType(makeRepo({ name: "misc-123", description: "" }), "tester", [], prefixes)
        .typeId
    ).toBe("uncertain");
  });
});

describe("End-to-end semantic atlas, findings, and comparison", () => {
  it("builds deterministic clusters with >= 60% keyword coverage, findings, and profile comparison", async () => {
    const repos: RawRepo[] = [
      makeRepo({
        name: "gpt-nano",
        description: "Minimal GPT transformer training in PyTorch",
        language: "Python",
        pushedAt: "2026-11-01T00:00:00Z",
        readme: "PyTorch transformer attention GPT training loop."
      }),
      makeRepo({
        name: "llm-trainer",
        description: "Distributed transformer training for GPT models",
        language: "Python",
        pushedAt: "2026-10-20T00:00:00Z",
        readme: "Training GPT transformer language models."
      }),
      makeRepo({
        name: "gpt-eval",
        description: "Benchmarking GPT transformer language models",
        language: "Python",
        pushedAt: "2026-10-10T00:00:00Z",
        readme: "Evaluation suite for GPT transformer models."
      }),
      makeRepo({
        name: "scrape-power",
        description: "Scheduled scraper for power grid outages",
        language: "Python",
        pushedAt: "2026-09-01T00:00:00Z",
        readme: "Automated outage scraper storing JSON history."
      }),
      makeRepo({
        name: "scrape-water",
        description: "Scheduled scraper for water reservoir levels",
        language: "Python",
        pushedAt: "2026-08-15T00:00:00Z",
        readme: "Automated reservoir scraper storing JSON history."
      }),
      makeRepo({
        name: "scrape-transit",
        description: "Scheduled scraper for transit delays",
        language: "Python",
        pushedAt: "2026-08-01T00:00:00Z",
        readme: "Automated transit scraper storing JSON history."
      }),
      makeRepo({
        name: "radio-sdr",
        description: "Software defined radio signal decoding",
        language: "C++",
        pushedAt: "2023-02-01T00:00:00Z",
        readme: "SDR antenna signal modulation and RF spectrum."
      }),
      makeRepo({
        name: "rf-antenna",
        description: "RF antenna array beamforming simulation",
        language: "C++",
        pushedAt: "2023-01-15T00:00:00Z",
        readme: "Antenna beamforming and radio RF propagation."
      }),
      makeRepo({
        name: "wireless-modem",
        description: "Wireless radio modulation decoder",
        language: "C++",
        pushedAt: "2022-12-01T00:00:00Z",
        readme: "Radio modulation and wireless RF signal processing."
      })
    ];

    const atlas1 = await buildAtlasFromRaw("tester", repos, { disableEmbeddings: true });
    const atlas2 = await buildAtlasFromRaw("tester", repos, { disableEmbeddings: true });

    expect(atlas1.nodes).toHaveLength(9);
    // Deterministic seeded layout
    expect(atlas1.nodes.map((n) => [n.x, n.y])).toEqual(atlas2.nodes.map((n) => [n.x, n.y]));

    // Every non-uncertain cluster has >= 60% keyword coverage
    for (const c of atlas1.clusters) {
      if (!c.isUncertain) {
        expect(c.keywordCoverage).toBeGreaterThanOrEqual(0.6);
      }
    }

    // Dormant cluster detected for 2022-2023 radio repos
    expect(atlas1.clusters.some((c) => c.isDormant)).toBe(true);
    // Summary must not contain semicolons
    expect(atlas1.summaryVi).not.toContain(";");

    const cmp = compareProfiles(atlas1, atlas2);
    expect(cmp.sharedMatches.length).toBeGreaterThan(0);
  });
});
