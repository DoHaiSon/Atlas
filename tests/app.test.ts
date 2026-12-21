import { describe, expect, it } from "vitest";
import { applyLocalOverrides, formatHash, parseHash } from "../src/app/router.js";
import {
  addJournalEntry,
  getClusterOverrides,
  getCompletedMissions,
  getJournal,
  getRepoClusterOverrides,
  markMissionDone,
  moveRepoToCluster,
  removeJournalEntry,
  renameCluster
} from "../src/app/storage.js";
import type { AtlasData, Cluster, ClusterNode } from "../src/semantic/types.js";

function makeNode(overrides: Partial<ClusterNode> = {}): ClusterNode {
  return {
    repoName: "repo-a",
    clusterId: 0,
    isUncertain: false,
    x: 0.1,
    y: 0.2,
    size: 1.5,
    brightness: 0.9,
    shape: "circle",
    language: "TypeScript",
    typeId: "tool",
    typeLabelVi: "Công cụ",
    typeConfidence: 0.85,
    typeEvidence: ["package.json"],
    hasReadme: true,
    topTerms: ["atlas", "graph"],
    dependencies: ["three"],
    agentContributors: 0,
    htmlUrl: "https://github.com/tester/repo-a",
    pushedAt: "2026-10-01T00:00:00Z",
    ...overrides
  };
}

function makeCluster(overrides: Partial<Cluster> = {}): Cluster {
  return {
    id: 0,
    isUncertain: false,
    keywords: ["atlas", "graph"],
    labelVi: "Đồ thị ngữ nghĩa",
    confidence: 0.9,
    keywordCoverage: 0.8,
    keywordDocCounts: { atlas: 2, graph: 1 },
    repoNames: ["repo-a"],
    centroid: { x: 0.1, y: 0.2 },
    lastPushedAt: "2026-10-01T00:00:00Z",
    isDormant: false,
    ...overrides
  };
}

function makeAtlas(username: string): AtlasData {
  return {
    schemaVersion: "1.0.0",
    username,
    generatedAt: "2026-10-15T00:00:00Z",
    embeddingModel: null,
    usedEmbeddings: false,
    disclaimerVi: "Suy từ văn bản công khai trên GitHub, độ chính xác không tuyệt đối.",
    summaryVi: "Hồ sơ mẫu gồm hai cụm chính.",
    repoCount: 2,
    nodes: [
      makeNode({ repoName: "repo-a", clusterId: 0, isUncertain: false }),
      makeNode({
        repoName: "repo-b",
        clusterId: 1,
        isUncertain: false,
        htmlUrl: "https://github.com/tester/repo-b"
      })
    ],
    clusters: [
      makeCluster({ id: 0, labelVi: "Cụm ban đầu A", repoNames: ["repo-a"] }),
      makeCluster({
        id: 1,
        labelVi: "Cụm ban đầu B",
        repoNames: ["repo-b"],
        centroid: { x: 0.5, y: 0.6 }
      })
    ],
    dependencyEdges: [],
    bridgeRepos: [],
    duplicatePairs: [],
    topicFlow: [],
    findings: [],
    similarityMatrix: [
      [1, 0.2],
      [0.2, 1]
    ]
  };
}

describe("Hash router (parseHash and formatHash)", () => {
  it("defaults to DoHaiSon for empty or whitespace hashes", () => {
    expect(parseHash("")).toEqual({ mode: "single", username: "DoHaiSon" });
    expect(parseHash("#")).toEqual({ mode: "single", username: "DoHaiSon" });
    expect(parseHash("###")).toEqual({ mode: "single", username: "DoHaiSon" });
    expect(parseHash("#u=")).toEqual({ mode: "single", username: "DoHaiSon" });
    expect(parseHash("#u=%20%20%20")).toEqual({ mode: "single", username: "DoHaiSon" });
  });

  it("parses single user hash", () => {
    expect(parseHash("#u=karpathy")).toEqual({ mode: "single", username: "karpathy" });
    expect(parseHash("u=karpathy")).toEqual({ mode: "single", username: "karpathy" });
  });

  it("parses compare mode hash", () => {
    expect(parseHash("#a=karpathy&b=simonw")).toEqual({
      mode: "compare",
      userA: "karpathy",
      userB: "simonw"
    });
  });

  it("handles whitespace, percent-encoding, and partial compare params", () => {
    expect(parseHash("#u=%20karpathy%20")).toEqual({ mode: "single", username: "karpathy" });
    expect(parseHash("#u=Do+Hai+Son")).toEqual({ mode: "single", username: "Do Hai Son" });
    expect(parseHash("#a=%20karpathy%20&b=%20simonw%20")).toEqual({
      mode: "compare",
      userA: "karpathy",
      userB: "simonw"
    });
    expect(parseHash("#a=karpathy&b=")).toEqual({ mode: "single", username: "DoHaiSon" });
    expect(parseHash("#a=&b=simonw&u=octocat")).toEqual({
      mode: "single",
      username: "octocat"
    });
  });

  it("formats single and compare routes with trimmed and encoded values", () => {
    expect(formatHash({ mode: "single", username: "karpathy" })).toBe("#u=karpathy");
    expect(formatHash({ mode: "single", username: "  karpathy  " })).toBe("#u=karpathy");
    expect(formatHash({ mode: "compare", userA: " karpathy ", userB: " simonw " })).toBe(
      "#a=karpathy&b=simonw"
    );

    const encodedSingle = formatHash({ mode: "single", username: "user name" });
    expect(encodedSingle).toBe("#u=user+name");
    expect(parseHash(encodedSingle)).toEqual({ mode: "single", username: "user name" });

    const encodedCompare = formatHash({
      mode: "compare",
      userA: "user one",
      userB: "user&two"
    });
    expect(parseHash(encodedCompare)).toEqual({
      mode: "compare",
      userA: "user one",
      userB: "user&two"
    });
  });
});

describe("Local storage (Node in-memory fallback)", () => {
  it("stores, trims, and clears cluster overrides case-insensitively", () => {
    const user = "storage-cluster-user";
    expect(getClusterOverrides(user)).toEqual({});

    renameCluster(user, 0, "  Hệ thống AI  ");
    renameCluster(user, 2, "Công cụ CLI");
    expect(getClusterOverrides("STORAGE-CLUSTER-USER")).toEqual({
      0: "Hệ thống AI",
      2: "Công cụ CLI"
    });

    renameCluster(user, 0, "   ");
    expect(getClusterOverrides(user)).toEqual({
      2: "Công cụ CLI"
    });
  });

  it("stores and updates repo cluster overrides", () => {
    const user = "storage-repo-user";
    expect(getRepoClusterOverrides(user)).toEqual({});

    moveRepoToCluster(user, "nanoGPT", 1);
    moveRepoToCluster(user, "micrograd", -1);
    expect(getRepoClusterOverrides("Storage-Repo-User")).toEqual({
      nanoGPT: 1,
      micrograd: -1
    });

    moveRepoToCluster(user, "nanoGPT", 3);
    expect(getRepoClusterOverrides(user)).toEqual({
      nanoGPT: 3,
      micrograd: -1
    });
  });

  it("adds, lists in reverse chronological order, and removes journal entries", () => {
    const user = "storage-journal-user";
    expect(getJournal(user)).toEqual([]);

    const reposInput = ["repo-1"];
    const first = addJournalEntry(user, {
      username: user,
      title: "Ghi chú đầu tiên",
      note: "Kiểm tra cụm dữ liệu",
      relatedRepos: reposInput
    });
    reposInput.push("mutated-after-add");

    const second = addJournalEntry(user, {
      username: user,
      title: "Ghi chú thứ hai",
      note: "Đánh giá kết nối",
      relatedRepos: ["repo-2"]
    });

    expect(first.id.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(first.createdAt))).toBe(false);
    expect(first.relatedRepos).toEqual(["repo-1"]);

    const entries = getJournal(user);
    expect(entries).toHaveLength(2);
    expect(entries[0].id).toBe(second.id);
    expect(entries[1].id).toBe(first.id);

    removeJournalEntry(user, first.id);
    const remaining = getJournal(user);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe(second.id);
  });

  it("tracks completed missions without duplicates", () => {
    const user = "storage-mission-user";
    expect(getCompletedMissions(user)).toEqual([]);

    markMissionDone(user, "mission-explore");
    markMissionDone(user, "mission-explore");
    markMissionDone(user, "mission-compare");

    expect(getCompletedMissions("STORAGE-MISSION-USER")).toEqual([
      "mission-explore",
      "mission-compare"
    ]);
  });
});

describe("applyLocalOverrides", () => {
  it("renames clusters and moves repos in returned copy without mutating original AtlasData", () => {
    const user = "override-atlas-user";
    const original = makeAtlas(user);
    const originalSnapshot = structuredClone(original);

    renameCluster(user, 1, "  Cụm mới sau đổi tên  ");
    moveRepoToCluster(user, "repo-a", 1);

    const updated = applyLocalOverrides(original);

    expect(original).toEqual(originalSnapshot);
    expect(updated).not.toBe(original);
    expect(updated.nodes).not.toBe(original.nodes);
    expect(updated.clusters).not.toBe(original.clusters);

    const movedNode = updated.nodes.find((n) => n.repoName === "repo-a");
    expect(movedNode?.clusterId).toBe(1);
    expect(movedNode?.isUncertain).toBe(false);

    const cluster0 = updated.clusters.find((c) => c.id === 0);
    const cluster1 = updated.clusters.find((c) => c.id === 1);
    expect(cluster0?.labelVi).toBe("Cụm ban đầu A");
    expect(cluster0?.repoNames).toEqual([]);
    expect(cluster1?.labelVi).toBe("Cụm mới sau đổi tên");
    expect(cluster1?.repoNames).toEqual(["repo-a", "repo-b"]);

    expect(original.nodes[0].clusterId).toBe(0);
    expect(original.clusters[0].repoNames).toEqual(["repo-a"]);
    expect(original.clusters[1].labelVi).toBe("Cụm ban đầu B");
    expect(original.clusters[1].repoNames).toEqual(["repo-b"]);
  });

  it("marks a moved repo as uncertain when target clusterId is negative", () => {
    const user = "override-uncertain-user";
    const original = makeAtlas(user);

    moveRepoToCluster(user, "repo-b", -1);
    const updated = applyLocalOverrides(original);

    const nodeB = updated.nodes.find((n) => n.repoName === "repo-b");
    expect(nodeB?.clusterId).toBe(-1);
    expect(nodeB?.isUncertain).toBe(true);
    expect(updated.clusters.find((c) => c.id === 1)?.repoNames).toEqual([]);
    expect(original.nodes[1].clusterId).toBe(1);
    expect(original.nodes[1].isUncertain).toBe(false);
  });
});
