/**
 * Scale of the city with the size of the profile. See tier.js.
 */
export { TIERS, DEFAULT_TIER, tierForCount, getTier, viewDirection, districtLabelShown, cloudBand, cloudInView } from "./tier.js";
export { addRepoDetail, gardenSize, forkCopies, roomNames, shopSpots } from "./detail.js";
export { planOutskirts, buildOutskirts, outskirtsClearance } from "./outskirts.js";
export { createDistrictLod, detailShown, LOD_DISTANCE } from "./lod.js";
export { convexHull, labelRect, pickLabelSpot, rectHitsPolygon, rectsOverlap } from "./labels.js";
