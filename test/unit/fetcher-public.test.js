import { describe, expect, it } from "vitest";
import { fetchProfileData } from "../../src/semantic/fetcher.js";
import { classifyLoadError } from "../../src/semantic/input-loader.js";

/**
 * Build a minimal fetch Response stand-in.
 *
 * Parameters
 * ----------
 * body
 *     JSON body, or text when ``text`` is true.
 * status
 *     HTTP status code.
 * headers
 *     Header name to value map.
 * text
 *     Whether ``body`` is plain text.
 *
 * Returns
 * -------
 * Object with ``ok``, ``status``, ``headers.get``, ``json`` and ``text``.
 */
function res(body, { status = 200, headers = {}, text = false } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => (k in headers ? headers[k] : null) },
    json: async () => body,
    text: async () => (text ? body : JSON.stringify(body)),
  };
}

/**
 * Make ``count`` fake repo list items.
 *
 * Parameters
 * ----------
 * count
 *     Number of repos.
 *
 * Returns
 * -------
 * Array of GitHub REST repo objects.
 */
function repos(count) {
  return Array.from({ length: count }, (_, i) => ({
    name: `repo-${i}`,
    full_name: `alice/repo-${i}`,
    language: i % 2 ? "Python" : "JavaScript",
    fork: false,
    default_branch: "main",
    size: 10,
    stargazers_count: i,
    pushed_at: "2026-01-01T00:00:00Z",
    html_url: `https://github.com/alice/repo-${i}`,
  }));
}

/**
 * Fake GitHub with a quota counter for api.github.com.
 *
 * Parameters
 * ----------
 * repoCount
 *     Number of public repos the fake user has.
 * remaining
 *     Anonymous calls left before the first request.
 *
 * Returns
 * -------
 * Object with ``fetchImpl`` and recorded ``calls``.
 */
function fakeGitHub(repoCount, remaining = 60) {
  const all = repos(repoCount);
  const calls = [];
  let left = remaining;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ url, host: u.hostname, headers: init.headers || {} });
    if (u.hostname !== "api.github.com") {
      if (u.hostname === "data.jsdelivr.com") return res({ files: [] });
      return url.endsWith("/README.md") ? res("# Hi", { text: true }) : res(null, { status: 404 });
    }
    if (left <= 0) {
      return res({ message: "rate limit" }, { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-limit": "60" } });
    }
    left -= 1;
    const headers = { "x-ratelimit-remaining": String(left), "x-ratelimit-limit": "60", "x-ratelimit-reset": "1760000000" };
    if (u.pathname === "/users/alice") return res({ login: "alice", public_repos: repoCount, followers: 3 }, { headers });
    if (u.pathname === "/users/alice/repos") {
      const page = Number(u.searchParams.get("page") || 1);
      return res(all.slice((page - 1) * 100, page * 100), { headers });
    }
    return res({ message: "not expected" }, { status: 500, headers });
  };
  return { fetchImpl, calls };
}

const restCalls = (calls) => calls.filter((c) => c.host === "api.github.com");

describe("public mode REST use", () => {
  it("uses 2 REST calls for 30 repos and sends no Authorization", async () => {
    const gh = fakeGitHub(30);
    const out = await fetchProfileData("alice", { fetchImpl: gh.fetchImpl });
    const rest = restCalls(gh.calls);
    expect(rest).toHaveLength(2);
    expect(rest.map((c) => new URL(c.url).pathname)).toEqual(["/users/alice", "/users/alice/repos"]);
    for (const c of gh.calls) expect(c.headers.Authorization).toBeUndefined();
    expect(out.repos).toHaveLength(30);
    expect(out.user.login).toBe("alice");
    expect(out.rateLimit).toEqual({ remaining: 58, limit: 60, reset: 1760000000 });
  });

  it("uses 3 REST calls for 150 repos", async () => {
    const gh = fakeGitHub(150);
    const out = await fetchProfileData("alice", { fetchImpl: gh.fetchImpl, maxRepos: 200 });
    expect(restCalls(gh.calls)).toHaveLength(3);
    expect(out.repos).toHaveLength(150);
  });

  it("lists up to 300 repos but reads READMEs only for the best 100", async () => {
    const gh = fakeGitHub(320);
    const out = await fetchProfileData("alice", { fetchImpl: gh.fetchImpl });
    expect(restCalls(gh.calls)).toHaveLength(5);
    expect(out.repos).toHaveLength(300);
    const readmeHosts = new Set(gh.calls.filter((c) => c.url.endsWith("/README.md")).map((c) => c.url.split("/")[4]));
    expect(readmeHosts.size).toBe(100);
    // Highest stars rank first with equal push dates.
    expect(readmeHosts.has("repo-319")).toBe(true);
    expect(readmeHosts.has("repo-0")).toBe(false);
    const shallow = out.repos.find((r) => r.name === "repo-0");
    expect(shallow).toBeUndefined();
    const plain = out.repos.find((r) => r.name === "repo-100");
    expect(plain.readme).toBeNull();
    expect(plain.files).toEqual([]);
  });

  it("marks search and language stats as unavailable, not zero", async () => {
    const gh = fakeGitHub(5);
    const out = await fetchProfileData("alice", { fetchImpl: gh.fetchImpl });
    expect(out.searchCounts).toBeNull();
    expect(out.languageBytes).toBeNull();
    expect(out.repos[0].languages).toBeNull();
    expect(out.repos[0].language).toBe("JavaScript");
    expect(gh.calls.some((c) => /\/languages$|\/search\//.test(c.url))).toBe(false);
  });

  it("stops before calls the quota cannot cover", async () => {
    const gh = fakeGitHub(250, 2);
    const err = await fetchProfileData("alice", { fetchImpl: gh.fetchImpl }).catch((e) => e);
    expect(err.kind).toBe("rate_limit");
    expect(err.needed).toBe(3);
    expect(err.rateLimit.remaining).toBe(1);
    expect(restCalls(gh.calls)).toHaveLength(1);
    expect(classifyLoadError(err).kind).toBe("rate_limit");
  });

  it("reports an exhausted quota as rate_limit", async () => {
    const gh = fakeGitHub(10, 0);
    const err = await fetchProfileData("alice", { fetchImpl: gh.fetchImpl }).catch((e) => e);
    expect(err.status).toBe(403);
    expect(err.rateLimit.remaining).toBe(0);
    expect(classifyLoadError(err).kind).toBe("rate_limit");
    expect(restCalls(gh.calls)).toHaveLength(1);
  });
});
