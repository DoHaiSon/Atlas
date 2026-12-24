/**
 * Simple distance level of detail for cities and metropolises: each
 * district's windows, trims and outlines are their own meshes, hidden when
 * the camera is far from that district. Building bodies always stay.
 */
import * as THREE from "three";

/** Camera distance past which a district's detail is hidden, by tier. */
export const LOD_DISTANCE = Object.freeze({ city: 72, metropolis: 88 });

/**
 * Whether a district's detail shows from a camera distance.
 *
 * Parameters
 * ----------
 * distance
 *     Camera distance to the district's centre.
 * radius
 *     Half the district's diagonal.
 * limit
 *     LOD_DISTANCE value for the tier.
 *
 * Returns
 * -------
 * shown
 *     Boolean.
 */
export function detailShown(distance, radius, limit) {
  return distance - radius <= limit;
}

/**
 * Track detail meshes per district and switch them by camera distance.
 *
 * Parameters
 * ----------
 * tier
 *     Settlement tier; nothing happens unless tier.lod is set.
 *
 * Returns
 * -------
 * lod
 *     { enabled, add(object3D, center, radius), update(camera) -> changed, count() }.
 */
export function createDistrictLod(tier) {
  const enabled = Boolean(tier?.lod);
  const limit = LOD_DISTANCE[tier?.id] ?? 80;
  const items = [];
  const tmp = new THREE.Vector3();
  return {
    enabled,
    add(object3D, center, radius) {
      if (enabled && object3D) items.push({ object3D, center: center.clone(), radius });
    },
    count: () => items.length,
    update(camera) {
      if (!enabled || !camera) return false;
      let changed = false;
      for (const it of items) {
        const shown = detailShown(tmp.copy(camera.position).distanceTo(it.center), it.radius, limit);
        if (it.object3D.visible !== shown) {
          it.object3D.visible = shown;
          changed = true;
        }
      }
      return changed;
    },
  };
}
