// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPrivatePage, startTag } from "../../src/gtag.js";
import { fetchViewerGraphql } from "../../src/semantic/fetcher.js";
import { buildTokenCreationUrl, loadProfileInput } from "../../src/semantic/input-loader.js";
import { forgetToken, hasToken, heldTokenValue, holdToken } from "../../src/semantic/token-memory.js";
import { OverlayController } from "../../src/ui/overlay.js";
import { CSP, PRIVATE_CSP, injectCsp } from "../../tools/csp.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAGES = JSON.parse(readFileSync(join(ROOT, "test/fixtures/swarm-pages.json"), "utf8"));
const SECRET = "github_pat_TEST_SECRET_VALUE";

/** Mock fetch that serves the two fixture pages by endCursor and records calls. */
function graphqlFetch(calls) {
  return async (input, init) => {
    const url = String(input);
    const body = JSON.parse(init?.body || "{}");
    calls.push({ url, method: init?.method, auth: new Headers(init?.headers).get("Authorization"), body });
    const page = body.variables?.endCursor === "c1" ? PAGES[1] : PAGES[0];
    return new Response(JSON.stringify(page), {
      status: 200,
      headers: { "x-ratelimit-remaining": "4990", "x-ratelimit-limit": "5000" },
    });
  };
}

afterEach(() => {
  forgetToken();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("token page", () => {
  it("prefills a 1-day read-only token form", () => {
    const url = new URL(buildTokenCreationUrl());
    expect(url.origin + url.pathname).toBe("https://github.com/settings/personal-access-tokens/new");
    expect(url.searchParams.get("name")).toBe("Atlas read-only");
    expect(url.searchParams.get("name").length).toBeLessThanOrEqual(40);
    expect(url.searchParams.get("description")).toBeTruthy();
    expect(url.searchParams.get("expires_in")).toBe("1");
    expect(url.searchParams.get("contents")).toBe("read");
    expect(url.searchParams.get("metadata")).toBe("read");
  });

  it("gives private.html a CSP with no third-party host and no Google tag", () => {
    const src = readFileSync(join(ROOT, "private.html"), "utf8");
    const html = injectCsp(src, { filename: join(ROOT, "private.html") });
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
    expect(csp).toBe(PRIVATE_CSP);
    const hosts = csp.match(/https:\/\/[^\s;]+/g);
    expect(hosts).toEqual(["https://api.github.com"]);
    expect(csp).toMatch(/script-src 'self';/);
    expect(html).not.toMatch(/gtag|googletagmanager|google-analytics/);
    expect(src).toMatch(/data-access="private"/);
    // Other pages keep their own CSP.
    const index = injectCsp(readFileSync(join(ROOT, "index.html"), "utf8"), { filename: join(ROOT, "index.html") });
    expect(index).toContain(CSP);
  });

  it("never starts the Google tag on the token page", () => {
    const doc = document.implementation.createHTMLDocument("x");
    doc.documentElement.dataset.access = "private";
    const win = { location: { hostname: "dohaison.github.io", pathname: "/Atlas/" }, addEventListener() {} };
    expect(isPrivatePage(win, doc)).toBe(true);
    expect(startTag(win, doc)).toBe(false);
    expect(win.dataLayer).toBeUndefined();
    const byPath = { location: { hostname: "dohaison.github.io", pathname: "/Atlas/private.html" }, addEventListener() {} };
    expect(startTag(byPath, document.implementation.createHTMLDocument("y"))).toBe(false);
  });

  it("follows endCursor across pages and sends the token only to api.github.com/graphql", async () => {
    const calls = [];
    const { pages, rateLimit } = await fetchViewerGraphql(SECRET, {
      query: "query($endCursor: String) { viewer { login } }",
      fetchImpl: graphqlFetch(calls),
    });
    expect(pages).toHaveLength(2);
    expect(calls.map((c) => c.body.variables.endCursor)).toEqual([null, "c1"]);
    expect(calls.every((c) => c.url === "https://api.github.com/graphql" && c.method === "POST")).toBe(true);
    expect(calls.every((c) => c.auth === `Bearer ${SECRET}`)).toBe(true);
    expect(rateLimit.remaining).toBe(4990);
  });

  it("loads private repos through the shared pipeline with the held token", async () => {
    const calls = [];
    holdToken(SECRET);
    const res = await loadProfileInput({ mode: "token", fetchImpl: graphqlFetch(calls) });
    expect(res.source).toBe("token");
    expect(res.atlas.username).toBe("tester");
    const names = res.atlas.nodes.map((n) => n.repoName);
    expect(names).toContain("private-notes");
    expect(names.some((n) => n.includes("lab-org"))).toBe(true);
    expect(calls[0].body.query).toContain("viewer");
    expect(JSON.stringify(res.atlas)).not.toContain(SECRET);
  });

  it("rejects a bad token as an auth error", async () => {
    const fetchImpl = async () => new Response('{"message":"Bad credentials"}', { status: 401 });
    await expect(loadProfileInput({ mode: "token", token: "nope", fetchImpl })).rejects.toMatchObject({ kind: "auth" });
  });

  it("keeps the token out of storage, the URL and the console", () => {
    document.documentElement.dataset.access = "private";
    try {
      const root = document.createElement("div");
      document.body.appendChild(root);
      const logs = ["log", "info", "warn", "error", "debug"].map((m) => vi.spyOn(console, m));
      const requests = [];
      const overlay = OverlayController(root, { onLoadProfile: (req) => requests.push(req) });
      overlay.openLoadDrawer("token");

      const tabs = [...root.querySelectorAll('[role="tab"]')];
      expect(tabs).toHaveLength(2);
      const input = root.querySelector('input[type="password"]');
      const link = [...root.querySelectorAll("a")].find((a) => a.href.includes("personal-access-tokens"));
      expect(new URL(link.href).searchParams.get("expires_in")).toBe("1");

      input.value = SECRET;
      input.closest("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      expect(input.value).toBe("");
      expect(requests).toEqual([{ mode: "token", includeForks: true }]);
      expect(heldTokenValue()).toBe(SECRET);
      for (const store of [localStorage, sessionStorage]) {
        for (let i = 0; i < store.length; i += 1) expect(store.getItem(store.key(i))).not.toContain(SECRET);
      }
      expect(location.href).not.toContain(SECRET);
      expect(document.cookie).not.toContain(SECRET);
      for (const spy of logs) expect(JSON.stringify(spy.mock.calls)).not.toContain(SECRET);

      overlay.openLoadDrawer("token");
      const forget = [...root.querySelectorAll("button")].find((b) => b.textContent === "Forget token");
      forget.click();
      expect(hasToken()).toBe(false);
    } finally {
      delete document.documentElement.dataset.access;
    }
  });

  it("on the main page the Token tab only links to the token page", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const overlay = OverlayController(root, {});
    overlay.openLoadDrawer("token");
    expect(root.querySelector('input[type="password"]')).toBeNull();
    const link = [...root.querySelectorAll("a")].find((a) => a.getAttribute("href") === "private.html");
    expect(link).toBeTruthy();
  });

  it("merges private repos from REST /user/repos when GraphQL omits them", async () => {
    const calls = [];
    const publicOnlyPage = structuredClone(PAGES[0]);
    publicOnlyPage.data.viewer.repositories.nodes = publicOnlyPage.data.viewer.repositories.nodes.filter(
      (n) => n && !n.isPrivate,
    );
    publicOnlyPage.data.viewer.repositories.pageInfo = { hasNextPage: false, endCursor: null };

    const restRepos = [
      {
        name: "secret-project",
        full_name: "tester/secret-project",
        owner: { login: "tester" },
        description: "Hidden internal tooling",
        language: "JavaScript",
        topics: ["internal"],
        fork: false,
        archived: false,
        private: true,
        created_at: "2025-01-01T00:00:00Z",
        pushed_at: "2026-12-01T00:00:00Z",
        size: 120,
        stargazers_count: 3,
        forks_count: 0,
        open_issues_count: 1,
        license: { spdx_id: "MIT" },
        html_url: "https://github.com/tester/secret-project",
        homepage: null,
      },
      {
        name: "org-vault",
        full_name: "lab-org/org-vault",
        owner: { login: "lab-org" },
        description: "Organization private repo",
        language: "Python",
        topics: [],
        fork: false,
        archived: false,
        private: true,
        created_at: "2025-02-01T00:00:00Z",
        pushed_at: "2026-11-15T00:00:00Z",
        size: 64,
        stargazers_count: 0,
        forks_count: 0,
        open_issues_count: 0,
        license: null,
        html_url: "https://github.com/lab-org/org-vault",
        homepage: null,
      },
    ];

    const fetchImpl = async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method || "GET", auth: new Headers(init?.headers).get("Authorization") });
      if (url === "https://api.github.com/graphql") {
        return new Response(JSON.stringify(publicOnlyPage), {
          status: 200,
          headers: { "x-ratelimit-remaining": "4995", "x-ratelimit-limit": "5000" },
        });
      }
      if (url.startsWith("https://api.github.com/user/repos?")) {
        return new Response(JSON.stringify(restRepos), {
          status: 200,
          headers: { "x-ratelimit-remaining": "4994", "x-ratelimit-limit": "5000" },
        });
      }
      if (url === "https://api.github.com/repos/tester/secret-project/readme") {
        return new Response("# Secret Project\n\nPrivate documentation.", { status: 200 });
      }
      if (url === "https://api.github.com/repos/lab-org/org-vault/readme") {
        return new Response("# Org Vault\n\nOrg notes.", { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    holdToken(SECRET);
    const res = await loadProfileInput({ mode: "token", fetchImpl });
    expect(res.source).toBe("token");
    const secretNode = res.atlas.nodes.find((n) => n.repoName === "secret-project");
    const orgNode = res.atlas.nodes.find((n) => n.repoName === "org-vault");
    expect(secretNode).toBeTruthy();
    expect(secretNode.private).toBe(true);
    expect(orgNode).toBeTruthy();
    expect(orgNode.private).toBe(true);
    expect(calls.some((c) => c.url === "https://api.github.com/repos/tester/secret-project/readme")).toBe(true);
    expect(calls.some((c) => c.url === "https://api.github.com/repos/lab-org/org-vault/readme")).toBe(true);
    expect(calls.every((c) => new URL(c.url).origin === "https://api.github.com")).toBe(true);
    expect(JSON.stringify(res.atlas)).not.toContain(SECRET);
  });

  it("falls back to REST /user/repos with READMEs when GraphQL returns a non-401 error", async () => {
    const restRepos = [
      {
        name: "private-tracker",
        full_name: "tester/private-tracker",
        owner: { login: "tester" },
        description: "Multi-object tracking notes",
        language: "Python",
        topics: ["object-tracking"],
        fork: false,
        archived: false,
        private: true,
        created_at: "2025-01-01T00:00:00Z",
        pushed_at: "2026-12-01T00:00:00Z",
        size: 80,
        stargazers_count: 1,
        forks_count: 0,
        open_issues_count: 0,
        license: null,
        html_url: "https://github.com/tester/private-tracker",
        homepage: null,
      },
      {
        name: "org-fl",
        full_name: "lab-org/org-fl",
        owner: { login: "lab-org" },
        description: "Federated learning experiments",
        language: "Python",
        topics: ["federated-learning"],
        fork: false,
        archived: false,
        private: true,
        created_at: "2025-03-01T00:00:00Z",
        pushed_at: "2026-11-01T00:00:00Z",
        size: 90,
        stargazers_count: 2,
        forks_count: 0,
        open_issues_count: 0,
        license: null,
        html_url: "https://github.com/lab-org/org-fl",
        homepage: null,
      },
    ];

    const fetchImpl = async (input) => {
      const url = String(input);
      if (url === "https://api.github.com/graphql") {
        return new Response('{"message":"Server Error"}', { status: 500 });
      }
      if (url.startsWith("https://api.github.com/user/repos?")) {
        return new Response(JSON.stringify(restRepos), {
          status: 200,
          headers: { "x-ratelimit-remaining": "4990", "x-ratelimit-limit": "5000" },
        });
      }
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ login: "tester" }), { status: 200 });
      }
      if (url === "https://api.github.com/repos/tester/private-tracker/readme") {
        return new Response("# Private Tracker\n\nKalman filter tracking.", { status: 200 });
      }
      if (url === "https://api.github.com/repos/lab-org/org-fl/readme") {
        return new Response("# Org FL\n\nDifferential privacy training.", { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    holdToken(SECRET);
    const res = await loadProfileInput({ mode: "token", fetchImpl });
    expect(res.source).toBe("token");
    expect(res.atlas.username).toBe("tester");
    const names = res.atlas.nodes.map((n) => n.repoName);
    expect(names).toContain("private-tracker");
    expect(names).toContain("org-fl");
    expect(res.atlas.nodes.find((n) => n.repoName === "private-tracker").hasReadme).toBe(true);
    expect(res.atlas.nodes.find((n) => n.repoName === "org-fl").private).toBe(true);
  });

  it("never auto-loads a sample on private.html even when #profile= is in the URL", async () => {
    const prevHash = location.hash;
    const doc = document.implementation.createHTMLDocument("private");
    doc.documentElement.dataset.access = "private";
    for (const id of ["world-stage", "world-overlay", "atlas-loader"]) {
      const el = doc.createElement("div");
      el.id = id;
      doc.body.appendChild(el);
    }
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    location.hash = "#profile=DoHaiSon";
    try {
      const { startAtlasApp } = await import("../../src/main.js");
      await startAtlasApp(doc);
      expect(doc.getElementById("atlas-loader").dataset.state).toBe("choose");
      expect(window.__atlasDebug.getState().waitingForInput).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      location.hash = prevHash;
    }
  });
});
