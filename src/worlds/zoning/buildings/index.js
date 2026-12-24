/**
 * Zoning buildings: style families, variants, sizes and data signs.
 */
export { STYLE_FAMILIES, buildingSize, familyFor, hashString, variantFor } from "./styles.js";
export {
  BEACON_COUNT,
  MAX_CONES,
  beaconRepos,
  billboardText,
  buildingSigns,
  coneCount,
  isForkNode,
  shopSignText,
} from "./data-signs.js";
export { FORK_DISTRICT_ID, FORK_SUBURB_LABEL, placeForkSuburb } from "./suburb.js";
export { addStyledBuilding } from "./facade.js";
export { addDataSigns, createSignBoard } from "./marks.js";
