/// <reference types="vite/client" />
import { buildAtlas, type AtlasData } from "../semantic/index.js";
import { getClusterOverrides, getRepoClusterOverrides } from "./storage.js";

export type RouteState =
  | { mode: "single"; username: string }
  | { mode: "compare"; userA: string; userB: string };

export function parseHash(hash: string): RouteState {
  const cleaned = hash.replace(/^#+/, "");
  const params = new URLSearchParams(cleaned);
  const a = params.get("a")?.trim() ?? "";
  const b = params.get("b")?.trim() ?? "";
  if (a.length > 0 && b.length > 0) {
    return { mode: "compare", userA: a, userB: b };
  }

  const u = params.get("u")?.trim() ?? "";
  if (u.length > 0) {
    return { mode: "single", username: u };
  }

  return { mode: "single", username: "DoHaiSon" };
}

export function formatHash(state: RouteState): string {
  if (state.mode === "compare") {
    const params = new URLSearchParams({
      a: state.userA.trim(),
      b: state.userB.trim()
    });
    return `#${params.toString()}`;
  }

  const params = new URLSearchParams({
    u: state.username.trim()
  });
  return `#${params.toString()}`;
}

export function applyLocalOverrides(atlas: AtlasData): AtlasData {
  const repoOverrides = getRepoClusterOverrides(atlas.username);
  const clusterOverrides = getClusterOverrides(atlas.username);

  const nodes = atlas.nodes.map((node) => {
    const cloned = {
      ...node,
      typeEvidence: [...node.typeEvidence],
      topTerms: [...node.topTerms],
      dependencies: [...node.dependencies]
    };
    if (Object.prototype.hasOwnProperty.call(repoOverrides, cloned.repoName)) {
      const targetClusterId = repoOverrides[cloned.repoName];
      if (typeof targetClusterId === "number" && Number.isInteger(targetClusterId)) {
        cloned.clusterId = targetClusterId;
        cloned.isUncertain = targetClusterId < 0;
      }
    }
    return cloned;
  });

  const reposByCluster = new Map<number, string[]>();
  for (const node of nodes) {
    const list = reposByCluster.get(node.clusterId) ?? [];
    list.push(node.repoName);
    reposByCluster.set(node.clusterId, list);
  }

  const clusters = atlas.clusters.map((cluster) => {
    const labelOverride = clusterOverrides[cluster.id];
    const hasLabelOverride =
      typeof labelOverride === "string" && labelOverride.trim().length > 0;

    return {
      ...cluster,
      keywords: [...cluster.keywords],
      keywordDocCounts: { ...cluster.keywordDocCounts },
      repoNames: reposByCluster.get(cluster.id) ?? [],
      centroid: { ...cluster.centroid },
      labelVi: hasLabelOverride ? labelOverride.trim() : cluster.labelVi
    };
  });

  return {
    ...atlas,
    nodes,
    clusters
  };
}

export async function loadAtlas(
  username: string,
  options?: {
    token?: string;
    includeForks?: boolean;
    forceLive?: boolean;
    disableEmbeddings?: boolean;
  }
): Promise<{ atlas: AtlasData; source: "preloaded" | "live" }> {
  const shouldTryPreloaded =
    !options?.forceLive && !options?.token && !options?.includeForks;

  if (shouldTryPreloaded && typeof fetch === "function") {
    const baseUrl =
      typeof import.meta !== "undefined" &&
      import.meta.env &&
      import.meta.env.BASE_URL
        ? import.meta.env.BASE_URL
        : "./";
    const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    const url = `${normalizedBase}data/${encodeURIComponent(username)}.atlas.json`;

    try {
      const res = await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as AtlasData;
        if (data && Array.isArray(data.nodes) && Array.isArray(data.clusters)) {
          return {
            atlas: applyLocalOverrides(data),
            source: "preloaded"
          };
        }
      }
    } catch {
      // Fall back to live fetch if preloaded asset is unavailable
    }
  }

  const atlas = await buildAtlas(username, options);
  return {
    atlas: applyLocalOverrides(atlas),
    source: "live"
  };
}
