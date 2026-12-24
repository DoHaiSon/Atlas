/**
 * Forks of other people's repos live in their own suburb at the edge of the
 * city. Plain functions, no three.js.
 */

export const FORK_DISTRICT_ID = -2;
export const FORK_SUBURB_LABEL = "Forks";
const GAP = 6;

/**
 * True when two district pads (with a gap) overlap.
 */
function overlaps(a, b, gap) {
  return (
    Math.abs(a.x - b.x) < (a.padWidth + b.padWidth) / 2 + gap &&
    Math.abs(a.z - b.z) < (a.padDepth + b.padDepth) / 2 + gap
  );
}

/**
 * Move the fork district out to the city edge, in a direction from the
 * profile seed, until it no longer overlaps any other district.
 *
 * Parameters
 * ----------
 * districts
 *     Districts with { id, x, z, padWidth, padDepth }; changed in place.
 * angle
 *     Direction in radians.
 *
 * Returns
 * -------
 * suburb
 *     The moved district, or null when there is none or it is alone.
 */
export function placeForkSuburb(districts, angle = 0) {
  const suburb = districts.find((d) => d.id === FORK_DISTRICT_ID);
  const others = districts.filter((d) => d.id !== FORK_DISTRICT_ID);
  if (!suburb || others.length === 0) return null;
  let reach = 0;
  for (const d of others) {
    reach = Math.max(reach, Math.hypot(d.x, d.z) + Math.hypot(d.padWidth, d.padDepth) / 2);
  }
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  let r = reach + Math.max(suburb.padWidth, suburb.padDepth) / 2 + GAP;
  suburb.x = +(dx * r).toFixed(3);
  suburb.z = +(dz * r).toFixed(3);
  for (let i = 0; i < 200 && others.some((d) => overlaps(d, suburb, GAP)); i += 1) {
    r += 1;
    suburb.x = +(dx * r).toFixed(3);
    suburb.z = +(dz * r).toFixed(3);
  }
  return suburb;
}
