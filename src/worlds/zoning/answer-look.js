/**
 * Plain functions that turn the five answers into the Zoning city's looks:
 * which repos form a district, which buildings stand tallest, which get a
 * crane, shutters or scaffolding, and where the camera sits. No three.js, so
 * the rules are unit-tested without a GPU.
 */
import { buildRepoHints } from "../kit/answer-hints.js";

/**
 * Decide how one building looks from its answer hint.
 *
 * Parameters
 * ----------
 * hint
 *     buildRepoHints() entry, or undefined.
 * node
 *     Atlas node (only `archived` is read).
 *
 * Returns
 * -------
 * look
 *     { startHere, activity, dormant, crane, shutters, scaffold, lit }.
 *     activity is "active", "slowing" or "dormant" (unknown dates read as slowing).
 */
export function lookForRepo(hint, node) {
  const dormant = hint?.activity === "dormant" || Boolean(node?.archived);
  const activity = dormant ? "dormant" : hint?.activity === "active" ? "active" : "slowing";
  const startHere = Boolean(hint?.isStartHere);
  return {
    startHere,
    activity,
    dormant,
    crane: activity === "active",
    shutters: dormant,
    scaffold: (hint?.tidyCount ?? 0) > 0,
    lit: startHere,
  };
}

/**
 * Regroup an atlas so each district is one area from the answers.
 *
 * Node copies carry the area index as clusterId and a `look`; bridges are
 * remapped and dropped when both ends land in the same area. The input atlas
 * is not changed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData with nodes, clusters and bridgeRepos.
 * answers
 *     buildAnswers() result, or null.
 *
 * Returns
 * -------
 * zoned
 *     Atlas-shaped object, or null when there are no areas.
 */
export function zoneAtlasByArea(atlas, answers) {
  const areas = answers?.areas ?? [];
  if (!atlas || areas.length === 0) return null;
  const hints = buildRepoHints(answers);

  const clusterToArea = new Map();
  const repoToArea = new Map();
  areas.forEach((area, idx) => {
    for (const cid of area.clusterIds ?? []) clusterToArea.set(cid, idx);
    for (const repo of area.repos ?? []) repoToArea.set(repo, idx);
  });

  const nodes = (atlas.nodes ?? []).map((node) => ({
    ...node,
    clusterId: repoToArea.get(node.repoName) ?? clusterToArea.get(node.clusterId) ?? -1,
    look: lookForRepo(hints.get(node.repoName), node),
  }));

  const clusterById = new Map((atlas.clusters ?? []).map((c) => [c.id, c]));
  const clusters = areas.map((area, idx) => {
    const members = (area.clusterIds ?? []).map((id) => clusterById.get(id)).filter(Boolean);
    const mean = (pick) =>
      members.length ? members.reduce((s, c) => s + Number(pick(c) ?? 0), 0) / members.length : 0;
    const areaNodes = nodes.filter((n) => n.clusterId === idx);
    return {
      id: idx,
      areaId: area.id,
      label: area.name,
      repoNames: areaNodes.map((n) => n.repoName),
      centroid: { x: mean((c) => c.centroid?.x), y: mean((c) => c.centroid?.y) },
      isDormant: areaNodes.length > 0 && areaNodes.every((n) => n.look.dormant),
    };
  });

  const bridgeRepos = [];
  for (const br of atlas.bridgeRepos ?? []) {
    const a = clusterToArea.get(br.primaryClusterId);
    const b = clusterToArea.get(br.secondaryClusterId);
    if (a === undefined || b === undefined || a === b) continue;
    bridgeRepos.push({ ...br, primaryClusterId: a, secondaryClusterId: b });
  }

  return { ...atlas, nodes, clusters, bridgeRepos };
}

/**
 * Height for a start-here landmark: taller than everything else in its district.
 *
 * Parameters
 * ----------
 * height
 *     Building height from size and stars.
 * districtMax
 *     Tallest ordinary building in the district.
 *
 * Returns
 * -------
 * height
 *     Landmark height, capped at 12.5.
 */
export function startHereHeight(height, districtMax) {
  return Math.min(12.5, Math.max(height * 1.2, districtMax + 1.4));
}

/**
 * Text on a district sign. Plain area names only: no keywords or ids.
 *
 * Parameters
 * ----------
 * cluster
 *     District cluster record (from zoneAtlasByArea, or the raw atlas when no answers).
 * repoCount
 *     Buildings in the district.
 *
 * Returns
 * -------
 * text
 *     { title, subtitle }.
 */
export function signText(cluster, repoCount) {
  let title;
  if (cluster?.areaId !== undefined && cluster?.label) title = String(cluster.label);
  else if (cluster?.id === -1) title = "Outskirts";
  else title = `Area ${Number(cluster?.id ?? 0) + 1}`;
  return { title, subtitle: repoCount === 1 ? "1 repo" : `${repoCount} repos` };
}

/**
 * Camera distance that fits a circle of the given radius on screen from the
 * iso angle, for any aspect ratio (phones pull back further).
 *
 * Parameters
 * ----------
 * radius
 *     Radius of what must fit, in world units.
 * aspect
 *     Viewport width / height.
 * fovDeg
 *     Vertical field of view in degrees.
 *
 * Returns
 * -------
 * distance
 *     Distance from the camera to its target.
 */
export function fitIsoDistance(radius, aspect, fovDeg = 48) {
  const r = Math.max(1, Number(radius) || 1);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const tanV = Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
  const tanH = tanV * safeAspect;
  // Seen from about 37 degrees up, the ground's depth shrinks to ~0.7 on screen.
  return Math.max(r / tanH, (r * 0.7) / tanV) + r * 0.5;
}

/** Unit direction of the iso camera from its target (matches the default view). */
export const ISO_DIRECTION = Object.freeze({ x: 0.5927, y: 0.5453, z: 0.5927 });

/**
 * Smallest radius around the origin that holds every district pad.
 *
 * Parameters
 * ----------
 * districts
 *     Array of { x, z, padWidth, padDepth }.
 *
 * Returns
 * -------
 * radius
 *     World units (at least 8).
 */
export function cityRadius(districts) {
  let r = 8;
  for (const d of districts ?? []) {
    const hx = Math.abs(d.x) + d.padWidth * 0.5;
    const hz = Math.abs(d.z) + d.padDepth * 0.5;
    r = Math.max(r, Math.hypot(hx, hz) * 0.82);
  }
  return r;
}
