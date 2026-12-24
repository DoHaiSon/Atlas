import { describe, expect, it } from "vitest";
import {
  DAY_SECONDS,
  busRoutes,
  duskAt,
  lifeBudget,
  newReposIn,
  nightAt,
  railLines,
  ringAt,
  ringRail,
  shouldCelebrate,
  startPhase,
  sunDirection,
  trainAt,
  trainPeriod,
  windowGlow,
} from "../../src/worlds/zoning/life/plan.js";

const districts = [
  { id: 0, x: 11, z: 10, padWidth: 16, padDepth: 14 },
  { id: 1, x: -11, z: 9, padWidth: 16, padDepth: 13 },
  { id: 2, x: 0, z: -10, padWidth: 14, padDepth: 14 },
];
const districtOf = new Map([
  ["a", 0],
  ["b", 0],
  ["c", 1],
  ["d", 2],
]);

describe("day and night", () => {
  it("starts at noon on light pages and at midnight on dark ones", () => {
    expect(nightAt(startPhase(false), false)).toBe(0);
    expect(nightAt(startPhase(true), true)).toBe(1);
  });

  it("keeps light pages from going fully dark and dark pages from going fully bright", () => {
    let lightMax = 0;
    let darkMin = 1;
    for (let i = 0; i <= 100; i += 1) {
      lightMax = Math.max(lightMax, nightAt(i / 100, false));
      darkMin = Math.min(darkMin, nightAt(i / 100, true));
    }
    expect(lightMax).toBeLessThan(0.8);
    expect(darkMin).toBeGreaterThan(0.3);
  });

  it("changes gently: no big jump between frames", () => {
    const step = 1 / 60 / DAY_SECONDS;
    for (let p = 0; p < 1; p += 0.01) {
      expect(Math.abs(nightAt(p + step, false) - nightAt(p, false))).toBeLessThan(0.001);
    }
  });

  it("keeps the sun above the city and lights windows more at night", () => {
    for (let p = 0; p < 1; p += 0.05) {
      const d = sunDirection(p);
      expect(d.y).toBeGreaterThan(0.5);
      expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 5);
      expect(duskAt(p)).toBeGreaterThanOrEqual(0);
    }
    expect(windowGlow(1)).toBeGreaterThan(windowGlow(0) * 3);
  });
});

describe("railway", () => {
  it("runs an oval around every district pad", () => {
    const ring = ringRail(districts, 4);
    for (const d of districts) {
      for (const p of ring.points) {
        const inside = Math.abs(p.x - d.x) < d.padWidth / 2 && Math.abs(p.z - d.z) < d.padDepth / 2;
        expect(inside).toBe(false);
      }
    }
    const a = ringAt(ring, 0);
    const b = ringAt(ring, ring.length);
    expect(a.x).toBeCloseTo(b.x, 5);
    expect(a.z).toBeCloseTo(b.z, 5);
    expect(ringRail([], 4)).toBeNull();
  });

  it("links only districts whose repos are related, strongest first", () => {
    const ring = ringRail(districts, 4);
    const edges = [
      { source: "a", target: "b", score: 0.9 },
      { source: "a", target: "d", score: 0.2 },
      { source: "b", target: "c", score: 0.6 },
      { source: "c", target: "a", score: 0.3 },
    ];
    const lines = railLines(ring, districts, edges, districtOf, 3);
    expect(lines.map((l) => [l.fromId, l.toId])).toEqual([
      [0, 1],
      [0, 2],
    ]);
    expect(lines[0].strength).toBe(1);
    expect(lines[1].strength).toBeCloseTo(0.2 / 0.9, 5);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(ring.length / 2 + 1e-6);
    expect(railLines(ring, districts, [{ source: "a", target: "b", score: 1 }], districtOf)).toEqual([]);
  });

  it("sends trains more often on stronger links", () => {
    const strong = { length: 30, strength: 1 };
    const weak = { length: 30, strength: 0.2 };
    expect(trainPeriod(strong)).toBeLessThan(trainPeriod(weak));
    expect(trainAt(strong, 0)).toMatchObject({ u: 0, dir: 1, moving: true });
    const far = trainAt(strong, trainPeriod(strong) / 2 - 0.01);
    expect(far.u).toBe(1);
    expect(far.moving).toBe(false);
    expect(trainAt(strong, trainPeriod(strong) * 0.75).dir).toBe(-1);
  });

  it("gives buses to the busiest live roads", () => {
    const roads = [
      { activity: 0.2, length: 10 },
      { activity: 0.9, length: 10 },
      { activity: 0.7, length: 10, isDormantRoute: true },
      { activity: 0.5, length: 10 },
      { activity: 0.95, length: 2 },
    ];
    expect(busRoutes(roads, 4)).toEqual([1, 3]);
  });
});

describe("life budget", () => {
  it("keeps a hamlet quiet and fills a big city", () => {
    const hamlet = lifeBudget(3);
    expect(hamlet.trains).toBe(0);
    expect(hamlet.buses).toBe(0);
    expect(hamlet.boats).toBe(2);
    const village = lifeBudget(12);
    expect(village.trains).toBe(0);
    expect(village.buses).toBeGreaterThan(0);
    const city = lifeBudget(26);
    expect(city.trains).toBe(2);
    expect(city.buses).toBe(3);
    const metro = lifeBudget(300);
    expect(metro).toEqual({ trains: 3, buses: 4, boats: 10, flocks: 4 });
    for (let n = 1; n < 200; n += 1) {
      expect(lifeBudget(n + 1).boats).toBeGreaterThanOrEqual(lifeBudget(n).boats);
    }
  });
});

describe("fireworks", () => {
  const timeline = {
    repos: new Map([
      ["old", { activeFrom: 2019 }],
      ["new1", { activeFrom: 2021 }],
      ["new2", { activeFrom: 2021 }],
      ["none", { activeFrom: null }],
    ]),
  };

  it("picks repos started in the year reached", () => {
    expect(newReposIn(timeline, 2021)).toEqual(["new1", "new2"]);
    expect(newReposIn(timeline, 2021, 1)).toEqual(["new1"]);
    expect(newReposIn(null, 2021)).toEqual([]);
  });

  it("fires only when Play moves one year forward, never under reduced motion", () => {
    expect(shouldCelebrate(2020, 2021, false)).toBe(true);
    expect(shouldCelebrate(2021, 2021, false)).toBe(false);
    expect(shouldCelebrate(2026, 2019, false)).toBe(false);
    expect(shouldCelebrate(2018, 2021, false)).toBe(false);
    expect(shouldCelebrate(null, 2021, false)).toBe(false);
    expect(shouldCelebrate(2020, 2021, true)).toBe(false);
  });
});
