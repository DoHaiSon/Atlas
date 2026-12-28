import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SLOW_FRAME_MS, disposeObject3D, shouldYieldFrame } from "../../src/worlds/kit/renderer.js";
import { CHUNK_VERTEX_BUDGET, buildChunk } from "../../src/worlds/zoning/land/chunk.js";
import { CHUNK_SIZE, chunksAround, createLandField } from "../../src/worlds/zoning/land/field.js";
import { MAX_LOAD_RADIUS, NEAR_RADIUS, createEndlessLand, landStartCapacity } from "../../src/worlds/zoning/land/index.js";

describe("land vertex room", () => {
  it("leaves room to spare in the biggest chunks, so nothing is cut", () => {
    let near = 0;
    let far = 0;
    for (let k = 0; k < 12; k += 1) {
      const field = createLandField({ seed: (k * 2654435761) >>> 0, cityHalf: [8, 22, 45, 80][k % 4] });
      for (const c of chunksAround(0, 0, 150, 0)) near = Math.max(near, buildChunk(field, c.cx, c.cz, 0).count);
      for (const c of chunksAround(0, 0, 300, 0)) far = Math.max(far, buildChunk(field, c.cx, c.cz, 1).count);
    }
    expect(near).toBeLessThan(CHUNK_VERTEX_BUDGET[0] * 0.9);
    expect(far).toBeLessThan(CHUNK_VERTEX_BUDGET[1] * 0.9);
  }, 15_000);

  it("starts with far less room and still loads the widest view", () => {
    const nearSlots = chunksAround(CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, NEAR_RADIUS + CHUNK_SIZE, 0).length + 4;
    const farSlots = chunksAround(CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, MAX_LOAD_RADIUS + CHUNK_SIZE, 0).length + 6;
    const full = nearSlots * CHUNK_VERTEX_BUDGET[0] + farSlots * CHUNK_VERTEX_BUDGET[1];
    expect(landStartCapacity(nearSlots, farSlots)).toBeLessThan(full * 0.8);

    const room = (land) => land.mesh.geometry.attributes.position.count;
    const land = createEndlessLand({ seed: 5, cityHalf: 30 });
    land.fill(0, 0, 60);
    const start = room(land);
    expect(start).toBe(landStartCapacity(nearSlots, farSlots));
    land.fill(0, 0, MAX_LOAD_RADIUS);
    expect(land.stats().chunks).toBe(chunksAround(0, 0, MAX_LOAD_RADIUS, NEAR_RADIUS).length);
    expect(room(land)).toBeGreaterThanOrEqual(start);
    expect(room(land)).toBeLessThanOrEqual(full);
    // Panning keeps the room it has: chunks that leave free slots for new ones.
    land.fill(400, -300, MAX_LOAD_RADIUS);
    expect(land.stats().chunks).toBe(chunksAround(400, -300, MAX_LOAD_RADIUS, NEAR_RADIUS).length);
    expect(room(land)).toBeLessThanOrEqual(full);
    land.dispose();
  });
});

describe("shaders kept across rebuilds", () => {
  it("hands the land's materials to the caller instead of dropping them", () => {
    const land = createEndlessLand({ seed: 5, cityHalf: 30 });
    land.fill(0, 0, 60);
    const released = [];
    land.dispose((m) => released.push(m));
    expect(released).toContain(land.mesh.material);
    expect(released.length).toBe(2);
  });

  it("retires shadow materials with the rest of a scene", () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
    const retired = new Set();
    let disposed = 0;
    mesh.customDepthMaterial.addEventListener("dispose", () => { disposed += 1; });
    disposeObject3D(mesh, retired);
    expect(retired.has(mesh.material)).toBe(true);
    expect(retired.has(mesh.customDepthMaterial)).toBe(true);
    expect(disposed).toBe(0);
  });
});

describe("slow frames", () => {
  it("leaves one frame to the page after each slow drawn frame", () => {
    expect(shouldYieldFrame(16, true)).toBe(false);
    expect(shouldYieldFrame(SLOW_FRAME_MS + 1, true)).toBe(true);
    expect(shouldYieldFrame(SLOW_FRAME_MS * 7, false)).toBe(false);
    expect(shouldYieldFrame(0, true)).toBe(false);
  });
});
