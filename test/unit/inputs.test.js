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

  it("uses Mode B token only in Authorization header to api.github.com and never leaks it", async () => {
    const secret = "github_pat_TEST_SECRET_VALUE";
    const calls = [];
    const mockFetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({ url, auth: headers.get("Authorization") });
      if (url.includes("/repos?")) {
        return new Response(
          JSON.stringify([
            {
              name: "private-proj",
              full_name: "tester/private-proj",
              description: "Private repo",
              language: "Rust",
              topics: [],
              fork: false,
              default_branch: "main",
              size: 50,
              stargazers_count: 1,
              forks_count: 0,
              open_issues_count: 0,
              created_at: "2025-01-01T00:00:00Z",
              pushed_at: "2026-06-01T00:00:00Z",
              html_url: "https://github.com/tester/private-proj",
            },
          ]),
          { status: 200, headers: { "x-ratelimit-remaining": "4999", "x-ratelimit-limit": "5000" } },
        );
      }
      if (url.endsWith("/users/tester")) {
        return new Response(JSON.stringify({ login: "tester", followers: 2, public_repos: 1 }), { status: 200 });
      }
      if (url.endsWith("/graphql")) {
        return new Response(
          JSON.stringify({
            data: {
              user: {
                pullRequests: { totalCount: 2 },
                mergedPRs: { totalCount: 1 },
                issues: { totalCount: 1 },
                contributionsCollection: {
                  totalCommitContributions: 10,
                  totalPullRequestReviewContributions: 1,
                  contributionCalendar: { weeks: [] },
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response("", { status: 404 });
    };

    const res = await loadProfileInput({ mode: "token", username: "tester", token: secret, fetchImpl: mockFetch });
    expect(res.source).toBe("token");
    expect(JSON.stringify(res.atlas)).not.toContain(secret);
    const nonApiCalls = calls.filter((c) => !c.url.startsWith("https://api.github.com/"));
    expect(nonApiCalls.every((c) => c.auth === null)).toBe(true);
  });
});
