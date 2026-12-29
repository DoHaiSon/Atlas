import { describe, expect, it } from "vitest";
import {
  AMBIENT_CAPS,
  BIRDS_PER_FLOCK,
  activityShare,
  ambientBudget,
  awakeAt,
  fireflyGlow,
  fishJump,
  flockMember,
  flockPass,
  pickSpots,
  planePass,
  shareByWeight,
} from "../../src/worlds/zoning/ambient/plan.js";

describe("ambient budget", () => {
  it("grows with the city and never passes the caps", () => {
    const small = ambientBudget(3, 0.5);
    const big = ambientBudget(400, 1);
    expect(big.flocks).toBeGreaterThanOrEqual(small.flocks);
    expect(big.sheep).toBeGreaterThan(small.sheep);
    expect(big.balloons).toBe(2);
    expect(small.balloons).toBe(1);
    for (const b of [small, big, ambientBudget(10_000, 1)]) {
      expect(b.flocks * b.birdsPerFlock).toBeLessThanOrEqual(AMBIENT_CAPS.birds);
      expect(b.birdsPerFlock).toBeLessThanOrEqual(BIRDS_PER_FLOCK);
      for (const k of ["gulls", "ducks", "herons", "balloons", "planes", "kites", "butterflies", "fireflies", "sheep", "deer", "fish"]) {
        expect(b[k]).toBeLessThanOrEqual(AMBIENT_CAPS[k]);
        expect(b[k]).toBeGreaterThan(0);
      }
    }
  });

  it("busier profiles get a few more butterflies and fireflies", () => {
    expect(ambientBudget(60, 1).fireflies).toBeGreaterThan(ambientBudget(60, 0).fireflies);
    expect(ambientBudget(60, 1).butterflies).toBeGreaterThanOrEqual(ambientBudget(60, 0).butterflies);
  });

  it("handles bad input", () => {
    expect(ambientBudget(undefined, NaN).flocks).toBe(1);
  });
});

describe("activity share", () => {
  it("counts repos pushed within a year of the newest push, with no clock", () => {
    const nodes = [{ pushedAt: "2026-06-01" }, { pushedAt: "2026-01-10" }, { pushedAt: "2023-01-01" }, {}];
    expect(activityShare(nodes)).toBeCloseTo(2 / 3);
    expect(activityShare([])).toBe(0.5);
  });
});

describe("day and night", () => {
  it("day kinds roost at night and fireflies come out", () => {
    expect(awakeAt(0)).toMatchObject({ day: true, butterflies: true, fireflies: false });
    expect(awakeAt(1)).toMatchObject({ day: false, butterflies: false, fireflies: true });
  });
});

describe("flocks", () => {
  it("pass now and then, start and end far from the centre, and pass near it", () => {
    const reach = 78;
    let active = 0;
    let nearest = Infinity;
    for (let t = 0; t < 600; t += 0.5) {
      const p = flockPass(t, 0, 42, reach);
      if (!p.active) continue;
      active += 1;
      nearest = Math.min(nearest, Math.hypot(p.x, p.z));
      expect(Math.hypot(p.x, p.z)).toBeLessThan(reach * 1.4);
      expect(p.y).toBeGreaterThan(6);
    }
    expect(active).toBeGreaterThan(200);
    expect(active).toBeLessThan(1200);
    expect(nearest).toBeLessThan(reach * 0.6);
  });

  it("is the same for the same profile", () => {
    expect(flockPass(123.4, 1, 7, 80)).toEqual(flockPass(123.4, 1, 7, 80));
  });

  it("keeps birds in a loose V behind the leader", () => {
    expect(flockMember(0, 5, 1)).toEqual({ right: 0, up: 0, back: 0 });
    const a = flockMember(1, 5, 1);
    const b = flockMember(2, 5, 1);
    expect(a.back).toBeGreaterThan(0.4);
    expect(Math.sign(a.right)).not.toBe(Math.sign(b.right));
    expect(flockMember(7, 5, 1).back).toBeGreaterThan(a.back);
  });
});

describe("plane", () => {
  it("crosses now and then and is gone in between", () => {
    let on = 0;
    let off = 0;
    for (let t = 0; t < 400; t += 1) (planePass(t, 9, 140, 11).active ? (on += 1) : (off += 1));
    expect(on).toBeGreaterThan(30);
    expect(off).toBeGreaterThan(on * 0.5);
  });
});

describe("fireflies and fish", () => {
  it("fireflies blink with dark gaps", () => {
    const g = Array.from({ length: 200 }, (_, i) => fireflyGlow(i * 0.05, 0.3));
    expect(Math.max(...g)).toBeGreaterThan(0.9);
    expect(g.filter((v) => v === 0).length).toBeGreaterThan(50);
    for (const v of g) expect(v).toBeGreaterThanOrEqual(0);
  });

  it("fish leap briefly in an arc", () => {
    const js = Array.from({ length: 400 }, (_, i) => fishJump(i * 0.05, 0.2));
    const up = js.filter((j) => j.active);
    expect(up.length).toBeGreaterThan(5);
    expect(up.length).toBeLessThan(js.length / 4);
    for (const j of up) expect(j.up).toBeGreaterThanOrEqual(0);
    expect(Math.max(...up.map((j) => j.up))).toBeLessThanOrEqual(0.9);
  });
});

describe("spots", () => {
  it("shares counts by weight and sums exactly", () => {
    expect(shareByWeight([3, 1], 8)).toEqual([6, 2]);
    expect(shareByWeight([1, 1, 1], 4).reduce((a, b) => a + b, 0)).toBe(4);
    expect(shareByWeight([0, 0], 3).reduce((a, b) => a + b, 0)).toBe(3);
    expect(shareByWeight([], 3)).toEqual([]);
  });

  it("picks spread-out spots in a fixed order", () => {
    const list = Array.from({ length: 100 }, (_, i) => ({ x: (i % 10) * 4, z: Math.floor(i / 10) * 4 }));
    const a = pickSpots(list, 6, 10, 5);
    expect(a.length).toBe(6);
    for (let i = 0; i < a.length; i += 1)
      for (let j = i + 1; j < a.length; j += 1) expect(Math.hypot(a[i].x - a[j].x, a[i].z - a[j].z)).toBeGreaterThanOrEqual(10);
    expect(pickSpots(list, 6, 10, 5)).toEqual(a);
  });
});

describe("createAmbient", async () => {
  const THREE = await import("three");
  const { createAmbient } = await import("../../src/worlds/zoning/ambient/index.js");
  const { createLandField } = await import("../../src/worlds/zoning/land/field.js");

  it("surveys the land, places creatures by day and fireflies by night, and cleans up", () => {
    const scene = new THREE.Scene();
    const field = createLandField({ seed: 11, cityHalf: 30 });
    const placements = Array.from({ length: 26 }, (_, i) => ({ node: { repoName: `r${i}`, pushedAt: "2026-05-01" } }));
    const layout = { terrainHalf: 30, nodePlacements: placements, districts: [{ x: 0, z: 0, padWidth: 16, padDepth: 14, repoCount: 26 }] };
    let night = 0;
    const amb = createAmbient({ scene, field, layout, seed: 11, night: () => night });
    expect(scene.children).toContain(amb.group);
    for (let i = 0; i < 40; i += 1) amb.update(0.25, { x: 0, z: 0 });
    const day = amb.stats();
    expect(day.surveyed).toBe(true);
    expect(day.balloons).toBeGreaterThan(0);
    expect(day.butterflies).toBeGreaterThan(0);
    expect(day.fireflies).toBe(0);
    night = 1;
    for (let i = 0; i < 20; i += 1) amb.update(0.25, { x: 0, z: 0 });
    const dark = amb.stats();
    expect(dark.birds + dark.balloons + dark.butterflies + dark.kites + dark.plane).toBe(0);
    expect(dark.fireflies).toBeGreaterThan(0);
    amb.dispose();
    expect(scene.children).not.toContain(amb.group);
  });
});

describe("weather snow mode", async () => {
  const { createWeatherSystem } = await import("../../src/worlds/zoning/ambient/weather.js");

  it("creates falling snow particles and snowdrifts with dry surfaces", () => {
    const w = createWeatherSystem({
      seed: 123,
      radius: 60,
      isNight: true,
      reducedMotion: false,
      modeOverride: "snow",
    });
    expect(w.mode).toBe("snow");
    expect(w.windStrength).toBe(0.35);
    expect(w.wetness).toBe(0);
    const s = w.stats();
    expect(s.isSnow).toBe(true);
    expect(s.snowCount).toBe(1400);
    expect(s.rainCount).toBe(0);
    expect(s.splashCount).toBe(0);
    expect(s.puddleCount).toBe(0);
    expect(s.lightningEnabled).toBe(false);

    const flakes = w.group.getObjectByName("weather_snowflakes");
    expect(flakes).toBeTruthy();
    const beforeY = flakes.instanceMatrix.array[13];
    w.update(0.05, 1.0, false);
    const afterY = flakes.instanceMatrix.array[13];
    expect(afterY).not.toBe(beforeY);

    w.setNight(false);
    expect(flakes.material.uniforms.uOpacity.value).toBeCloseTo(0.85);
    w.dispose();
  });

  it("selects all weather modes with clear being the most frequent", () => {
    const counts = {};
    for (let seed = 0; seed < 400; seed += 1) {
      const w = createWeatherSystem({ seed });
      counts[w.mode] = (counts[w.mode] ?? 0) + 1;
      w.dispose();
    }
    for (const m of ["clear", "sunny", "sunrise", "sunset", "wind", "rain", "storm", "snow"]) {
      expect(counts[m] ?? 0).toBeGreaterThan(0);
    }
    const max = Math.max(...Object.values(counts));
    expect(counts.clear).toBe(max);
  });

  it("keeps rain splashes tiny and gives sun modes a glow", () => {
    const rain = createWeatherSystem({ seed: 1, modeOverride: "rain" });
    const mesh = rain.group.getObjectByName("weather_rain_splashes");
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    expect((box.max.x - box.min.x) * 0.9).toBeLessThan(0.3);
    rain.dispose();
    const sun = createWeatherSystem({ seed: 1, modeOverride: "sunset" });
    expect(sun.group.getObjectByName("weather_sun_glow_sunset")).toBeTruthy();
    sun.dispose();
  });
});

describe("christmas decorations", async () => {
  const THREE = await import("three");
  const { createChristmasDecorations } = await import(
    "../../src/worlds/zoning/ambient/christmas.js"
  );

  it("builds trees, overhead garlands, and lamp wreaths and handles updates", () => {
    const lampPositions = [
      { x: 0, y: 4, z: 0 },
      { x: 8, y: 4, z: 0 },
      { x: 16, y: 4, z: 0 },
      { x: 0, y: 4, z: 10 },
      { x: 8, y: 4, z: 10 },
    ];
    const fountainPos = new THREE.Vector3(2, 0.25, 2);
    const districts = [
      { x: 20, z: 0, padWidth: 12, padDepth: 10, elevation: 0.2, repoCount: 15 },
      { x: -20, z: 10, padWidth: 10, padDepth: 8, elevation: 0.2, repoCount: 9 },
    ];

    const deco = createChristmasDecorations({
      lampPositions,
      fountainPos,
      districts,
      seed: 42,
      isNight: true,
      reducedMotion: false,
    });
    const s = deco.stats();
    expect(s.treeCount).toBeGreaterThanOrEqual(2);
    expect(s.garlandCount).toBeGreaterThan(0);
    expect(s.bulbCount).toBe(s.garlandCount * 7);
    expect(s.wreathCount).toBe(lampPositions.length);
    expect(s.isNight).toBe(true);

    deco.setGrowth(0.01);
    expect(deco.group.visible).toBe(false);
    deco.setGrowth(1.0);
    expect(deco.group.visible).toBe(true);

    deco.setNight(false);
    expect(deco.stats().isNight).toBe(false);

    deco.update(0.03, 2.5, false);
    const bulbMesh = deco.group.getObjectByName("christmas_garland_bulbs");
    expect(bulbMesh.material.uniforms.uTime.value).toBeCloseTo(2.5);

    deco.dispose();
    expect(deco.group.children.length).toBe(0);
  });

  it("handles empty fountain, districts, and lamps gracefully", () => {
    const deco = createChristmasDecorations({
      lampPositions: [],
      fountainPos: null,
      districts: [],
      seed: 7,
    });
    expect(deco.stats()).toMatchObject({
      treeCount: 0,
      garlandCount: 0,
      bulbCount: 0,
      wreathCount: 0,
    });
    expect(deco.group.children.length).toBe(0);
    deco.update(0.02, 1.0, true);
    deco.setNight(false);
    deco.setGrowth(0.5);
    deco.dispose();
  });
});

