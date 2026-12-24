import { describe, expect, it } from "vitest";
import {
  buildTokenCreationUrl,
  loadProfileInput,
  validateExportJson,
} from "../../src/semantic/input-loader.js";

describe("Three input modes", () => {
  it("builds a prefilled read-only fine-grained PAT URL", () => {
    const url = new URL(buildTokenCreationUrl());
    expect(url.hostname).toBe("github.com");
    expect(url.pathname).toBe("/settings/personal-access-tokens/new");
    expect(url.searchParams.get("contents")).toBe("read");
    expect(url.searchParams.get("metadata")).toBe("read");
  });

  it("validates Mode C atlas-input.json and rejects malformed files", () => {
    const bad = validateExportJson({ username: "", repos: [] });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);

    const good = validateExportJson({
      username: "tester",
      user: { login: "tester", followers: 5, public_repos: 1 },
      repos: [
        {
          name: "demo-cli",
          description: "Command line utility",
          language: "Python",
          topics: ["cli"],
          fork: false,
          size: 40,
          stargazers_count: 3,
          created_at: "2025-01-01T00:00:00Z",
          pushed_at: "2026-01-01T00:00:00Z",
          readme: "CLI usage instructions",
          files: ["bin/demo"],
          manifests: {},
        },
      ],
    });
    expect(good.ok).toBe(true);
    expect(good.normalized.repos).toHaveLength(1);
  });

  it("loads Mode C offline without network and drives stages", async () => {
    const stages = [];
    const res = await loadProfileInput(
      {
        mode: "file",
        fileData: {
          username: "tester",
          repos: [
            { name: "alpha", description: "ML toolkit", readme: "Neural training", files: [], manifests: {} },
            { name: "beta", description: "Web app", readme: "Interactive frontend", files: ["index.html"], manifests: {} },
          ],
        },
      },
      { onStage: (s, st) => stages.push(`${s}:${st}`) },
    );
    expect(res.source).toBe("file");
    expect(res.atlas.repoCount).toBe(2);
    expect(stages).toContain("repos:done");
    expect(stages).toContain("grouping:done");
  });

  it("reports rate_limit cleanly in Mode A when GitHub returns 403 remaining=0", async () => {
    const mockFetch = async () =>
      new Response(JSON.stringify({ message: "API rate limit exceeded" }), {
        status: 403,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-limit": "60",
          "x-ratelimit-reset": "1800000000",
        },
      });

    await expect(
      loadProfileInput({ mode: "public", username: "someone", fetchImpl: mockFetch }),
    ).rejects.toMatchObject({ kind: "rate_limit" });
  });
});
