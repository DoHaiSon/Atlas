/**
 * Settlement tier: how big the place is drawn, from the number of repos.
 * A few repos make a close, detailed hamlet; hundreds make a metropolis.
 * Town (21-60 repos) keeps the values the city had before tiers.
 */

/** Tiers from small to large; `max` is the last repo count in the tier. */
export const TIERS = Object.freeze([
  Object.freeze({
    id: "hamlet",
    max: 5,
    buildingScale: 1.45,
    heightScale: 0.8,
    yard: 2.6,
    districtGap: 4.5,
    cityHalf: Object.freeze([16, 24]),
    viewLift: 0.44,
    fitScale: 1,
    walkCam: Object.freeze([13, 20]),
    rooms: 6,
    houseLabels: true,
    lanes: true,
    fields: true,
    stream: true,
    ringRoad: false,
    suburbs: 0,
    lod: false,
    houseFontPx: 13,
    districtLabels: false,
    cloudsAboveCamera: true,
    labelFontPx: 15,
    minDistrictRepos: 1,
    traffic: 0.25,
  }),
  Object.freeze({
    id: "village",
    max: 20,
    buildingScale: 1.22,
    heightScale: 0.9,
    yard: 1.5,
    districtGap: 5.2,
    cityHalf: Object.freeze([20, 34]),
    viewLift: 0.5,
    fitScale: 1,
    walkCam: Object.freeze([18, 30]),
    rooms: 6,
    houseLabels: true,
    lanes: true,
    fields: true,
    stream: true,
    ringRoad: false,
    suburbs: 0,
    lod: false,
    houseFontPx: 12,
    districtLabels: false,
    cloudsAboveCamera: true,
    labelFontPx: 15,
    minDistrictRepos: 1,
    traffic: 0.5,
  }),
  Object.freeze({
    id: "town",
    max: 60,
    buildingScale: 1,
    heightScale: 1,
    yard: 0,
    districtGap: 6,
    cityHalf: Object.freeze([24, 42]),
    viewLift: 0.5453,
    fitScale: 1,
    walkCam: Object.freeze([24, 42]),
    rooms: 0,
    houseLabels: false,
    lanes: false,
    fields: false,
    stream: false,
    ringRoad: false,
    suburbs: 0,
    lod: false,
    houseFontPx: 13,
    districtLabels: true,
    cloudsAboveCamera: false,
    labelFontPx: 15,
    minDistrictRepos: 1,
    traffic: 1,
  }),
  Object.freeze({
    id: "city",
    max: 150,
    buildingScale: 0.94,
    heightScale: 0.94,
    yard: 0,
    districtGap: 7,
    cityHalf: Object.freeze([34, 70]),
    viewLift: 0.6,
    fitScale: 1,
    walkCam: Object.freeze([30, 52]),
    rooms: 0,
    houseLabels: false,
    lanes: false,
    fields: false,
    stream: false,
    ringRoad: true,
    suburbs: 48,
    lod: true,
    houseFontPx: 13,
    districtLabels: true,
    cloudsAboveCamera: false,
    labelFontPx: 17,
    minDistrictRepos: 2,
    traffic: 1.4,
  }),
  Object.freeze({
    id: "metropolis",
    max: Infinity,
    buildingScale: 0.88,
    heightScale: 0.88,
    yard: 0,
    districtGap: 8,
    cityHalf: Object.freeze([44, 110]),
    viewLift: 0.66,
    fitScale: 1,
    walkCam: Object.freeze([34, 60]),
    rooms: 0,
    houseLabels: false,
    lanes: false,
    fields: false,
    stream: false,
    ringRoad: true,
    suburbs: 110,
    lod: true,
    houseFontPx: 13,
    districtLabels: true,
    cloudsAboveCamera: false,
    labelFontPx: 19,
    minDistrictRepos: 4,
    traffic: 1.8,
  }),
]);

/** The tier the city used before tiers existed. */
export const DEFAULT_TIER = TIERS[2];

/**
 * Tier for a repo count.
 *
 * Parameters
 * ----------
 * count
 *     Number of repos in the profile.
 *
 * Returns
 * -------
 * tier
 *     One of TIERS (hamlet for 0 or bad input).
 */
export function tierForCount(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return TIERS.find((t) => n <= t.max) ?? TIERS[TIERS.length - 1];
}

/**
 * Tier for an atlas, from the repos it holds.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData with `nodes` (or a `repoCount`).
 *
 * Returns
 * -------
 * tier
 *     One of TIERS; `id` is "hamlet", "village", "town", "city" or "metropolis".
 */
export function getTier(atlas) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes.length : null;
  return tierForCount(nodes ?? atlas?.repoCount ?? 0);
}

/**
 * Unit direction of the opening camera for a tier: lower for small places,
 * higher for big ones, always on the same diagonal as the default view.
 *
 * Parameters
 * ----------
 * tier
 *     One of TIERS.
 *
 * Returns
 * -------
 * direction
 *     { x, y, z } of length 1.
 */
export function viewDirection(tier = DEFAULT_TIER) {
  const y = Math.min(0.9, Math.max(0.2, Number(tier?.viewLift) || DEFAULT_TIER.viewLift));
  const h = Math.sqrt(1 - y * y) / Math.SQRT2;
  return { x: h, y, z: h };
}

/**
 * Whether a district gets a floating name sign at this tier. A metropolis
 * names only its larger districts so the labels stay readable.
 *
 * Parameters
 * ----------
 * tier
 *     One of TIERS.
 * repoCount
 *     Repos in the district.
 * rank
 *     Position of the district when sorted by repo count, largest first.
 *
 * Returns
 * -------
 * shown
 *     Boolean.
 */
export function districtLabelShown(tier, repoCount, rank = 0) {
  // Hamlets and villages name their houses instead.
  if (tier?.districtLabels === false) return false;
  if (rank < 6) return true;
  return repoCount >= (tier?.minDistrictRepos ?? 1);
}

/**
 * Height band for drifting clouds that never sits in front of the opening
 * camera: the usual band when the camera is well above it, otherwise a band
 * a little above the camera, where clouds float in the distance. Small
 * places always keep them above the camera, also on phones.
 *
 * Parameters
 * ----------
 * cameraY
 *     Height of the opening camera.
 * tier
 *     Settlement tier (cloudsAboveCamera), optional.
 *
 * Returns
 * -------
 * band
 *     [low, high] heights.
 */
export function cloudBand(cameraY, tier = null) {
  const lo = 16.5;
  const hi = 23;
  if (!tier?.cloudsAboveCamera && !(cameraY < hi + 2)) return [lo, hi];
  return [cameraY + 5, cameraY + 11.5];
}

/**
 * Whether a cloud would sit between the opening camera and the city, inside
 * its view.
 *
 * Parameters
 * ----------
 * view
 *     { camera: { x, y, z }, target: { x, y, z }, fov (degrees), aspect }.
 * point
 *     Cloud centre { x, y, z }.
 * radius
 *     Cloud size, added to the view edges.
 *
 * Returns
 * -------
 * inView
 *     True when the cloud is nearer than the target and on screen.
 */
export function cloudInView(view, point, radius = 4) {
  const { camera: c, target: t } = view;
  let dx = t.x - c.x;
  let dy = t.y - c.y;
  let dz = t.z - c.z;
  const dist = Math.hypot(dx, dy, dz) || 1;
  dx /= dist;
  dy /= dist;
  dz /= dist;
  const vx = point.x - c.x;
  const vy = point.y - c.y;
  const vz = point.z - c.z;
  const along = vx * dx + vy * dy + vz * dz;
  if (along <= 0 || along >= dist) return false;
  // Right = dir x up, up' = right x dir.
  let rx = -dz;
  let rz = dx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = rz * dy;
  const uy = rx * dz - rz * dx;
  const uz = -rx * dy;
  const tanH = Math.tan(((view.fov ?? 50) * Math.PI) / 360);
  const pad = radius / along;
  const sx = Math.abs(vx * rx + vz * rz) / along;
  const sy = Math.abs(vx * ux + vy * uy + vz * uz) / along;
  return sx <= tanH * (view.aspect ?? 1) + pad && sy <= tanH + pad;
}
