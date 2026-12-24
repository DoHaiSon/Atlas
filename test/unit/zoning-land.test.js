import { describe, expect, it } from "vitest";
import {
  CHUNK_SIZE,
  WATER_LEVEL,
  chunkKey,
  chunkOf,
  chunksAround,
  cityBlend,
  createLandField,
  diffChunks,
  pickBiome,
} from "../../src/worlds/zoning/land/field.js";
import { CHUNK_VERTEX_BUDGET, buildChunk, villageHouses } from "../../src/worlds/zoning/land/chunk.js";
import { MAX_LOAD_RADIUS, createEndlessLand, viewRange } from "../../src/worlds/zoning/land/index.js";

describe("land chunks", () => {
  it("keys and finds the chunk of a point", () => {
    expect(chunkKey(2, -3)).toBe("2,-3");
    expect(chunkOf(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(chunkOf(-0.1, CHUNK_SIZE + 1)).toEqual({ cx: -1, cz: 1 });
  });

  it("lists chunks in range, nearest first, near ones in full detail", () => {
    const list = chunksAround(10, 10, 120, 40);
    expect(list[0]).toMatchObject({ cx: 0, cz: 0, dist: 0, lod: 0 });
    for (let i = 1; i < list.length; i += 1) expect(list[i].dist).toBeGreaterThanOrEqual(list[i - 1].dist);
    expect(list.every((c) => c.dist <= 120)).toBe(true);
    expect(list.every((c) => (c.dist <= 40) === (c.lod === 0))).toBe(true);
    expect(new Set(list.map((c) => c.key)).size).toBe(list.length);
  });

  it("loads what is new and unloads what left the range", () => {
    const before = chunksAround(0, 0, 100, 40).map((c) => c.key);
    const after = chunksAround(200, 0, 100, 40);
    const { load, unload } = diffChunks(before, after);
    expect(load.length).toBeGreaterThan(0);
    expect(unload).toContain("0,0:0");
    expect(load.some((c) => before.includes(c.key))).toBe(false);
    const same = diffChunks(after.map((c) => c.key), after);
    expect(same).toEqual({ load: [], unload: [] });
  });
});

describe("land field", () => {
  const field = createLandField({ seed: 4242, cityHalf: 30 });

  it("is flat under the city and blends smoothly at its edge", () => {
    expect(cityBlend(0, 0, 30)).toBe(0);
    expect(cityBlend(32, 0, 30)).toBe(0);
    expect(cityBlend(200, 0, 30)).toBe(1);
    expect(field.heightAt(5, -12)).toBeCloseTo(-0.05, 5);
    let prev = field.heightAt(30, 7);
    for (let x = 30.5; x < 100; x += 0.5) {
      const h = field.heightAt(x, 7);
      expect(Math.abs(h - prev)).toBeLessThan(0.6);
      prev = h;
    }
  });

  it("keeps the river and sea off the city", () => {
    for (let t = -36; t <= 36; t += 2) {
      for (const [x, z] of [[t, 36], [t, -36], [36, t], [-36, t]]) {
        const s = field.sample(x, z);
        expect(s.river).toBe(0);
        expect(s.height).toBeGreaterThan(WATER_LEVEL);
      }
    }
  });

  it("gives the same land for the same profile and other land for another", () => {
    const again = createLandField({ seed: 4242, cityHalf: 30 });
    const other = createLandField({ seed: 7, cityHalf: 30 });
    const pts = [[120, 40], [-300, 80], [60, -500]];
    for (const [x, z] of pts) expect(again.heightAt(x, z)).toBe(field.heightAt(x, z));
    expect(pts.some(([x, z]) => Math.abs(other.heightAt(x, z) - field.heightAt(x, z)) > 0.01)).toBe(true);
  });

  it("has water, farms, forest and hills somewhere around the city", () => {
    const seen = new Set();
    for (let x = -700; x <= 700; x += 10) {
      for (let z = -700; z <= 700; z += 10) seen.add(pickBiome(field.sample(x, z)));
    }
    for (const b of ["water", "farm", "forest", "hills", "meadow"]) expect(seen.has(b)).toBe(true);
  });
});

describe("biome pick", () => {
  const base = { height: 2, coast: -100, river: 0, city: 1, hills: 0, farm: 0, forest: 0 };
  it("names each biome", () => {
    expect(pickBiome({ ...base, height: WATER_LEVEL - 1 })).toBe("water");
    expect(pickBiome({ ...base, height: WATER_LEVEL + 0.3, coast: -5 })).toBe("beach");
    expect(pickBiome({ ...base, city: 0.1, farm: 1 })).toBe("meadow");
    expect(pickBiome({ ...base, height: 35 })).toBe("peak");
    expect(pickBiome({ ...base, height: 10, hills: 0.8 })).toBe("hills");
    expect(pickBiome({ ...base, farm: 0.6 })).toBe("farm");
    expect(pickBiome({ ...base, forest: 0.4 })).toBe("forest");
    expect(pickBiome(base)).toBe("meadow");
  });
});

describe("chunk geometry", () => {
  const field = createLandField({ seed: 99, cityHalf: 28 });

  it("is the same every time and fits its vertex room", () => {
    const a = buildChunk(field, 2, -1, 0);
    const b = buildChunk(field, 2, -1, 0);
    expect(a.count).toBe(b.count);
    expect(a.position).toEqual(b.position);
    expect(a.count).toBeLessThanOrEqual(CHUNK_VERTEX_BUDGET[0]);
    expect(a.count % 3).toBe(0);
    expect(buildChunk(field, 5, 5, 1).count).toBeLessThanOrEqual(CHUNK_VERTEX_BUDGET[1]);
  });

  it("lies flat under the city, a little below the roads", () => {
    const c = buildChunk(field, 0, 0, 0);
    let inside = 0;
    for (let i = 0; i < c.count; i += 1) {
      const x = c.position[i * 3];
      const z = c.position[i * 3 + 2];
      if (Math.max(Math.abs(x), Math.abs(z)) > 28 + 2) continue;
      inside += 1;
      expect(c.position[i * 3 + 1]).toBeCloseTo(-0.05, 5);
    }
    expect(inside).toBeGreaterThan(0);
  });

  it("builds village houses from the village seed", () => {
    const v = { x: 400, z: 400, seed: 123, radius: 30 };
    const h1 = villageHouses(field, v);
    expect(h1.length).toBeGreaterThan(3);
    expect(villageHouses(field, v)).toEqual(h1);
  });
});

describe("streamed land", () => {
  it("fits fog and load range to the camera, within the cap", () => {
    const close = viewRange(40);
    const far = viewRange(400);
    expect(close.near).toBeLessThan(close.far);
    expect(far.far).toBeGreaterThanOrEqual(close.far);
    expect(far.load).toBeLessThanOrEqual(MAX_LOAD_RADIUS);
  });

  it("loads chunks around a point and gives walkers ground above water", () => {
    const land = createEndlessLand({ seed: 5, cityHalf: 30 });
    land.fill(0, 0, 120);
    const st = land.stats();
    expect(st.chunks).toBe(chunksAround(0, 0, 120, 70).length);
    expect(st.near).toBeGreaterThan(0);
    for (const [x, z] of [[80, 0], [-200, 150], [0, -260]]) {
      expect(land.groundAt(x, z)).toBeGreaterThanOrEqual(WATER_LEVEL);
    }
    land.dispose();
  });
});
