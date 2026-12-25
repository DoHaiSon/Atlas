import { describe, expect, it } from "vitest";
import {
  DAY_SECONDS,
  busRoutes,
  duskAt,
  lifeBudget,
  newReposIn,
  nightAt,
  shouldCelebrate,
  startPhase,
  sunDirection,
  windowGlow,
} from "../../src/worlds/zoning/life/plan.js";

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

describe("buses", () => {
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
    expect(hamlet.buses).toBe(0);
    expect(hamlet.boats).toBe(2);
    const village = lifeBudget(12);
    expect(village.buses).toBeGreaterThan(0);
    const city = lifeBudget(26);
    expect(city.buses).toBe(3);
    const metro = lifeBudget(300);
    expect(metro).toEqual({ buses: 4, boats: 10, flocks: 4 });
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
