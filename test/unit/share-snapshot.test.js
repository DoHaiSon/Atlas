import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { profileSeed } from "../../src/semantic/clustering.js";
import {
  MAX_LINK_CHARS,
  buildSnapshot,
  decodeSnapshot,
  encodeSnapshot,
  expandSnapshot,
  fetchSnapshotFile,
  hasPrivateRepos,
  isSnapshotData,
  snapshotFromHash,
  shareSnapshot,
  snapshotLink,
  snapshotUrlFromSearch,
} from "../../src/share/snapshot.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sample = (name) => JSON.parse(readFileSync(join(ROOT, "public/data", `${name}.atlas.json`), "utf8"));

/** A copy of a sample with two private repos, one in an area of its own. */
function withPrivate() {
  const atlas = sample("DoHaiSon");
  atlas.nodes[0].private = true;
  atlas.nodes[0].topics = ["secret-topic"];
  atlas.nodes[0].homepage = "https://secret.example.com";
  atlas.nodes[0].readmeHeadings = ["Secret plan"];
  atlas.clusters.push({ id: 9, label: "hidden words", keywords: ["hidden"], centroid: { x: 0, y: 0 }, repoNames: [] });
  atlas.nodes[1].private = true;
  atlas.nodes[1].clusterId = 9;
  return atlas;
}

describe("share snapshot", () => {
  it("round-trips a profile through the link and keeps the city's data", async () => {
    const atlas = sample("DoHaiSon");
    const snap = buildSnapshot(atlas, { view: { year: 2024, repo: "cfp" }, play: true, sharedAt: "2026-12-24T10:00:00Z" });
    const text = await encodeSnapshot(snap);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    const back = expandSnapshot(await decodeSnapshot(text));
    expect(back.ok).toBe(true);
    expect(back.username).toBe("DoHaiSon");
    expect(back.view).toEqual({ year: 2024, repo: "cfp", area: null });
    expect(back.play).toBe(true);
    // A month on the timeline travels as YYYY-MM.
    const march = 2024 - 9 / 12;
    const monthBack = expandSnapshot(await decodeSnapshot(await encodeSnapshot(buildSnapshot(atlas, { view: { year: march } }))));
    expect(monthBack.view.year).toBeCloseTo(march, 5);
    const { atlas: out } = back;
    expect(out.nodes.map((n) => n.repoName)).toEqual(atlas.nodes.map((n) => n.repoName));
    expect(out.clusters.map((c) => c.repoNames.length)).toEqual(atlas.clusters.map((c) => c.repoNames.length));
    const a = atlas.nodes[0];
    const b = out.nodes[0];
    for (const key of ["clusterId", "language", "stars", "forks", "openIssues", "archived", "license", "description", "typeLabel"]) {
      expect(b[key]).toEqual(a[key]);
    }
    expect(b.pushedAt).toBe(a.pushedAt.slice(0, 10));
    expect(b.x).toBeCloseTo(a.x, 2);
    expect(b.readmeExcerpt).toBe("");
    expect(out.similarityMatrix[0][1]).toBeCloseTo(atlas.similarityMatrix[0][1], 2);
    expect(out.dependencyEdges.length).toBe(atlas.dependencyEdges.length);
    expect(out.stats.followers.value).toBe(atlas.stats.followers.value);
  });

  it("keeps the owner's world seed, even with private names hidden", () => {
    const atlas = withPrivate();
    const owner = profileSeed(atlas);
    const out = expandSnapshot(buildSnapshot(atlas));
    expect(out.ok).toBe(true);
    expect(out.atlas.nodes[0].repoName).toBe("Private repo 1");
    expect(profileSeed(out.atlas)).toBe(owner);
    // Sharing the shared city again keeps the same seed.
    expect(expandSnapshot(buildSnapshot(out.atlas)).atlas.profileSeed).toBe(owner);
    // An odd seed is refused; an old snapshot without one still opens.
    const snap = buildSnapshot(atlas);
    for (const bad of [-1, 1.5, 2 ** 32, "7"]) expect(expandSnapshot({ ...snap, sd: bad }).ok).toBe(false);
    const { sd, ...old } = snap;
    expect(sd).toBe(owner);
    const plain = expandSnapshot(old);
    expect(plain.ok).toBe(true);
    expect(plain.atlas.profileSeed).toBeUndefined();
  });

  it("keeps repos left outside every area (area -1)", () => {
    const atlas = sample("DoHaiSon");
    atlas.clusters.push({ id: -1, label: "Other", keywords: [], centroid: { x: 0, y: 0 } });
    atlas.nodes[3].clusterId = -1;
    const out = expandSnapshot(buildSnapshot(atlas));
    expect(out.ok).toBe(true);
    expect(out.atlas.nodes[3].clusterId).toBe(-1);
  });

  it("never carries README text or tokens", () => {
    const atlas = sample("DoHaiSon");
    atlas.token = "ghp_secret";
    const json = JSON.stringify(buildSnapshot(atlas));
    expect(json).not.toContain("ghp_secret");
    expect(json).not.toContain(atlas.nodes[0].readmeExcerpt.slice(0, 40));
  });

  it("hides private repo names unless asked, and keeps them when asked", () => {
    const atlas = withPrivate();
    expect(hasPrivateRepos(atlas)).toBe(true);
    const realName = atlas.nodes[0].repoName;
    const hidden = buildSnapshot(atlas, { view: { repo: realName } });
    const json = JSON.stringify(hidden);
    for (const secret of [realName, atlas.nodes[1].repoName, "secret-topic", "secret.example.com", "Secret plan", "hidden words"]) {
      expect(json).not.toContain(secret);
    }
    const out = expandSnapshot(hidden);
    expect(out.ok).toBe(true);
    expect(out.atlas.nodes[0].repoName).toBe("Private repo 1");
    expect(out.atlas.nodes[0].htmlUrl).toBeNull();
    expect(out.atlas.clusters.find((c) => c.id === 9).label).toBe("Private");
    expect(out.view.repo).toBe("Private repo 1");

    const shown = expandSnapshot(buildSnapshot(atlas, { includePrivate: true }));
    expect(shown.atlas.nodes[0].repoName).toBe(realName);
    expect(shown.atlas.nodes[0].topics).toEqual(["secret-topic"]);
  });

  it("rejects bad, HTML-bearing and oversized input", async () => {
    const good = buildSnapshot(sample("DoHaiSon"));
    expect(isSnapshotData(good)).toBe(true);
    expect(expandSnapshot({ username: "x", repos: [] }).ok).toBe(false);
    expect(expandSnapshot({ ...good, atlasSnapshot: 99 }).ok).toBe(false);
    expect(expandSnapshot({ ...good, u: "<script>" }).ok).toBe(false);

    const html = structuredClone(good);
    html.n[0].d = "<img src=x onerror=alert(1)>";
    expect(expandSnapshot(html).ok).toBe(false);

    const js = structuredClone(good);
    js.n[0].hp = "javascript:alert(1)";
    expect(expandSnapshot(js).ok).toBe(false);

    const far = structuredClone(good);
    far.n[0].st = -5;
    expect(expandSnapshot(far).ok).toBe(false);

    const many = structuredClone(good);
    many.n = Array.from({ length: 501 }, (_, i) => ({ ...good.n[0], n: `r${i}` }));
    expect(expandSnapshot(many).ok).toBe(false);

    const orphan = structuredClone(good);
    orphan.n[0].c = 77;
    expect(expandSnapshot(orphan).ok).toBe(false);

    await expect(decodeSnapshot("not base64!")).rejects.toThrow();
    // A tiny link that inflates past the size cap is refused.
    const bomb = await encodeSnapshot({ pad: "a".repeat(4_000_000) });
    await expect(decodeSnapshot(bomb)).rejects.toThrow(/too big/);
  });

  it("strips angle brackets when building, so its own links always load", () => {
    const atlas = sample("DoHaiSon");
    atlas.nodes[0].description = "fast -> <b>bold</b>";
    const snap = buildSnapshot(atlas);
    expect(snap.n[0].d).not.toMatch(/[<>]/);
    expect(expandSnapshot(snap).ok).toBe(true);
  });

  it("says when the link is too long for chat apps", async () => {
    const small = await snapshotLink("https://x.test/Atlas/", buildSnapshot(sample("DoHaiSon")));
    expect(small.tooLong).toBe(false);
    expect(small.url).toMatch(/^https:\/\/x\.test\/Atlas\/#s=/);
    expect(snapshotFromHash(new URL(small.url).hash)).toBeTruthy();
    const big = await snapshotLink("https://x.test/Atlas/", buildSnapshot(sample("simonw")));
    expect(big.length).toBeGreaterThan(MAX_LINK_CHARS);
    expect(big.tooLong).toBe(true);

    // A big profile falls back to a lean link, and a huge one to the file.
    const lean = await shareSnapshot("https://x.test/Atlas/", sample("simonw"));
    expect(lean).toMatchObject({ tooLong: false, lean: true });
    expect(expandSnapshot(await decodeSnapshot(snapshotFromHash(new URL(lean.url).hash))).ok).toBe(true);
    const huge = sample("simonw");
    const extra = huge.nodes.map((n, i) => ({ ...n, repoName: `${n.repoName}-copy${i}` }));
    huge.nodes = [...huge.nodes, ...extra, ...extra.map((n) => ({ ...n, repoName: `${n.repoName}x` }))];
    huge.similarityMatrix = null;
    const file = await shareSnapshot("https://x.test/Atlas/", huge);
    expect(file.tooLong).toBe(true);
    expect(file.url).toBeNull();
    expect(expandSnapshot(file.snapshot).ok).toBe(true);
  });

  it("loads snapshot files only from the allowed hosts", async () => {
    expect(snapshotUrlFromSearch("?snapshot=https://gist.githubusercontent.com/u/1/raw/a.json")).toMatch(/^https:\/\/gist/);
    expect(snapshotUrlFromSearch("?snapshot=https://cdn.jsdelivr.net/gh/u/r/a.json")).toBeTruthy();
    expect(snapshotUrlFromSearch("?snapshot=http://raw.githubusercontent.com/a.json")).toBeNull();
    expect(snapshotUrlFromSearch("?snapshot=https://evil.example.com/a.json")).toBeNull();
    expect(snapshotUrlFromSearch("?snapshot=https://raw.githubusercontent.com.evil.com/a.json")).toBeNull();
    const snap = buildSnapshot(sample("DoHaiSon"));
    const fetchImpl = async () => new Response(JSON.stringify(snap));
    const got = await fetchSnapshotFile("https://raw.githubusercontent.com/u/r/main/atlas-snapshot.json", { fetchImpl });
    expect(expandSnapshot(got).ok).toBe(true);
    await expect(fetchSnapshotFile("https://evil.example.com/a.json", { fetchImpl })).rejects.toThrow();
  });
});
