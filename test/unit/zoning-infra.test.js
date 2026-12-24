import { describe, expect, it } from "vitest";
import { MAX_SMOKE, easeToward, infraForYear, pairWeights, railSegmentsOpen } from "../../src/worlds/zoning/growth/infra.js";
import { ringRail, railLines, lifeBudget } from "../../src/worlds/zoning/life/plan.js";
import { GROW_MODE, builtBy, cityClearings, farmThreshold, houseThreshold, villageStart, wildTreeAt } from "../../src/worlds/zoning/land/grow.js";
import { createLandField } from "../../src/worlds/zoning/land/field.js";
import { buildChunk } from "../../src/worlds/zoning/land/chunk.js";

function repo(from, states) {
  return {
    activeFrom: from,
    activeTo: from,
    sizeAt: (y) => (y < from ? 0 : 1),
    state: (y) => states[y] ?? (y < from ? "none" : "dormant"),
  };
}

// Three districts: a, b in 0 (from 2018), c in 1 (from 2020), d in 2 (from 2022).
const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
const timeline = {
  years: [2018, 2019, 2020, 2021, 2022],
  repos: new Map([
    ["a", repo(2018, { 2018: "active", 2019: "active", 2022: "active" })],
    ["b", repo(2019, { 2019: "active", 2022: "active" })],
    ["c", repo(2020, { 2020: "active", 2022: "active" })],
    ["d", repo(2022, { 2022: "active" })],
    ["e", repo(2018, { 2018: "active" })],
    ["f", repo(2021, { 2021: "active", 2022: "active" })],
    ["g", repo(2022, { 2022: "active" })],
    ["h", repo(2022, { 2022: "active" })],
  ]),
};
const layout = {
  districts: [
    { id: 0, repos: ["a", "b", "e"] },
    { id: 1, repos: ["c", "f"] },
    { id: 2, repos: ["d", "g", "h"] },
  ],
  routes: [
    { fromId: 0, toId: 1 },
    { fromId: 1, toId: 2 },
  ],
  lines: [
    { fromId: 0, toId: 1 },
    { fromId: 1, toId: 2 },
  ],
  repoCount: names.length,
};
const edges = [
  { source: "a", target: "c", score: 0.9 },
  { source: "b", target: "f", score: 0.5 },
  { source: "f", target: "d", score: 0.7 },
];

describe("infrastructure by year", () => {
  it("starts as wild land: one district, no road, no rail", () => {
    const i = infraForYear(timeline, edges, layout, 2018);
    expect(i.districts.get(0).exists).toBe(true);
    expect(i.districts.get(1).exists).toBe(false);
    expect(i.routes).toEqual([false, false]);
    expect(i.rail).toBe(false);
    expect(i.stations.size).toBe(0);
    expect(i.buses).toBe(0);
    expect(i.growth).toBeCloseTo(2 / 8, 5);
    expect(i.smoke).toBeLessThan(MAX_SMOKE);
  });

  it("opens the road, then the railway and stations once two related districts stand", () => {
    const i = infraForYear(timeline, edges, layout, 2020);
    expect(i.routes).toEqual([true, false]);
    expect(i.lines.map((l) => l.open)).toEqual([true, false]);
    expect(i.rail).toBe(true);
    expect(i.railFull).toBe(false);
    expect([...i.stations].sort()).toEqual([0, 1]);
    expect(i.lines[0].cars).toBeGreaterThanOrEqual(1);
  });

  it("adds lines and longer trains as relations grow, and looks like today in the last year", () => {
    const mid = infraForYear(timeline, edges, layout, 2021);
    const last = infraForYear(timeline, edges, layout, 2022);
    expect(mid.lines[0].cars).toBeGreaterThan(infraForYear(timeline, edges, layout, 2020).lines[0].cars - 1);
    expect(last.lines.every((l) => l.open && l.cars === 3)).toBe(true);
    expect(last.railFull).toBe(true);
    expect(last.growth).toBe(1);
    const budget = lifeBudget(names.length);
    expect(last.buses).toBe(budget.buses);
    expect(last.boats).toBe(budget.boats);
    expect(last.flocks).toBe(budget.flocks);
    expect(last.smoke).toBe(MAX_SMOKE);
    expect(infraForYear(timeline, edges, layout, null)).toMatchObject({ year: 2022, growth: 1 });
  });

  it("grows boats, birds and smoke with the city, never shrinking as it grows", () => {
    let prev = null;
    for (const y of timeline.years) {
      const i = infraForYear(timeline, edges, layout, y);
      if (prev) {
        expect(i.growth).toBeGreaterThanOrEqual(prev.growth);
        expect(i.boats).toBeGreaterThanOrEqual(prev.boats);
        expect(i.smoke).toBeGreaterThanOrEqual(prev.smoke);
      }
      expect(i.boats).toBeGreaterThanOrEqual(1);
      prev = i;
    }
  });

  it("shows everything as today without a timeline", () => {
    const i = infraForYear(null, edges, layout, 2019);
    expect(i.growth).toBe(1);
    expect(i.routes).toEqual([true, true]);
    expect(i.lines.every((l) => l.open)).toBe(true);
  });

  it("counts relation weight only between standing repos", () => {
    const districtOf = new Map([["a", 0], ["c", 1], ["b", 0], ["f", 1]]);
    expect(pairWeights(edges, districtOf).get("0|1")).toBeCloseTo(1.4);
    expect(pairWeights(edges, districtOf, (n) => n !== "f").get("0|1")).toBeCloseTo(0.9);
  });
});

describe("railway pieces", () => {
  const districts = [
    { id: 0, x: 11, z: 10, padWidth: 16, padDepth: 14 },
    { id: 1, x: -11, z: 9, padWidth: 16, padDepth: 13 },
    { id: 2, x: 0, z: -10, padWidth: 14, padDepth: 14 },
  ];
  const ring = ringRail(districts, 4.5);
  const districtOf = new Map([["a", 0], ["c", 1], ["f", 1], ["d", 2]]);
  const lines = railLines(ring, districts, edges, districtOf, 3);

  it("builds only the arc an open line runs along, and the whole oval once all are open", () => {
    expect(lines.length).toBeGreaterThan(0);
    const none = railSegmentsOpen(ring, lines, lines.map(() => false));
    expect(none.some(Boolean)).toBe(false);
    const one = railSegmentsOpen(ring, lines, lines.map((_, i) => i === 0));
    const count = one.filter(Boolean).length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(ring.points.length - 1);
    const all = railSegmentsOpen(ring, lines, lines.map(() => ({ open: true })));
    expect(all.every(Boolean)).toBe(true);
    expect(railSegmentsOpen(null, [], [])).toEqual([]);
  });

  it("eases toward a target and snaps without time", () => {
    expect(easeToward(0, 1, 0)).toBe(1);
    const v = easeToward(0, 1, 0.1);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(1);
    expect(easeToward(0.999, 1, 0.1)).toBe(1);
  });
});

describe("land growing with the city", () => {
  const cityHalf = 30;

  it("ploughs farms near the city first and leaves far farms as they are", () => {
    const near = farmThreshold(50, 0, cityHalf, { pu: 1, pv: 1 }, 7);
    const far = farmThreshold(180, 0, cityHalf, { pu: 1, pv: 1 }, 7);
    expect(near).toBeLessThan(far);
    expect(far).toBeLessThan(1);
    expect(farmThreshold(400, 0, cityHalf, { pu: 1, pv: 1 }, 7)).toBeNull();
  });

  it("builds a village from its centre outward, later for villages farther out", () => {
    const v = { x: 140, z: 0, radius: 30 };
    const start = villageStart(v, cityHalf);
    expect(houseThreshold(v, { x: 140, z: 0, church: true }, cityHalf)).toBe(start);
    expect(houseThreshold(v, { x: 160, z: 0 }, cityHalf)).toBeGreaterThan(start);
    expect(villageStart({ x: 300, z: 0 }, cityHalf)).toBeGreaterThan(start);
    expect(villageStart({ x: 900, z: 0 }, cityHalf)).toBeNull();
    expect(builtBy(null, 0)).toBe(true);
    expect(builtBy(0.5, 0.4)).toBe(false);
  });

  it("clears the wood on and around the city: pads and roads first, then outward", () => {
    const clearings = cityClearings(
      [
        { id: 7, x: 12, z: 0, padWidth: 10, padDepth: 10 },
        { id: 9, x: -12, z: 0, padWidth: 10, padDepth: 10 },
      ],
      [{ fromId: 9, toId: 7, startX: -7, startZ: 0, endX: 7, endZ: 0, width: 2.3 }],
    );
    expect(wildTreeAt(12, 2, cityHalf, clearings, 3)).toEqual({ ref: 1, t: 0.01 });
    expect(wildTreeAt(0, 0.5, cityHalf, clearings, 3)).toEqual({ ref: 2, t: 0.01 });
    const near = wildTreeAt(20, 9, cityHalf, clearings, 3);
    const far = wildTreeAt(45, 20, cityHalf, clearings, 3);
    expect(near.ref).toBe(1);
    expect(wildTreeAt(-40, 0, cityHalf, clearings, 3).ref).toBe(2);
    expect(near.t).toBeLessThan(far.t);
    expect(far.t).toBeLessThan(1);
    expect(wildTreeAt(80, 0, cityHalf, clearings, 3)).toBeNull();
    expect(wildTreeAt(0, 20, cityHalf, cityClearings([], []), 3)).toBeNull();
  });

  it("tags chunk vertices, with wild trees only near the city", () => {
    const field = createLandField({ seed: 5, cityHalf });
    const clearings = cityClearings([{ id: 0, x: 10, z: 8, padWidth: 9, padDepth: 9 }, { id: 1, x: -12, z: -6, padWidth: 9, padDepth: 9 }]);
    const edge = buildChunk(field, 0, 0, 0, clearings);
    expect(edge.grow.length).toBe(edge.position.length);
    const modes = new Set();
    for (let i = 0; i < edge.count; i += 1) modes.add(edge.grow[i * 3]);
    expect(modes.has(GROW_MODE.clear)).toBe(true);
    const plain = buildChunk(field, 0, 0, 0, null);
    let cleared = 0;
    for (let i = 0; i < plain.count; i += 1) if (plain.grow[i * 3] === GROW_MODE.clear) cleared += 1;
    expect(cleared).toBe(0);
    // Every tree of today stays: the wild ones only fill the empty edge.
    expect(edge.trees).toBe(plain.trees);
  });
});

describe("outskirts growing with the city", () => {
  it("ploughs fields and builds houses nearer the city first, opens the ring road with two districts", async () => {
    const { tierForCount, planOutskirts } = await import("../../src/worlds/zoning/scale/index.js");
    const { outskirtsTimes, outskirtsShown, buildOutskirts } = await import("../../src/worlds/zoning/scale/outskirts.js");
    const plan = planOutskirts(tierForCount(300), { half: 60 }, 70, 7);
    const times = outskirtsTimes(plan, 70, 7);
    expect(times.suburbs).toHaveLength(plan.suburbs.length);
    const near = plan.suburbs.reduce((b, h, i) => (Math.hypot(h.x, h.z) < Math.hypot(plan.suburbs[b].x, plan.suburbs[b].z) ? i : b), 0);
    const far = plan.suburbs.reduce((b, h, i) => (Math.hypot(h.x, h.z) > Math.hypot(plan.suburbs[b].x, plan.suburbs[b].z) ? i : b), 0);
    expect(times.suburbs[near]).toBeLessThan(times.suburbs[far]);

    const one = { growth: 0.1, districts: new Map([[0, { exists: true }], [1, { exists: false }]]) };
    const early = outskirtsShown(times, one);
    expect(early.ring).toBe(false);
    expect(early.spokes.some(Boolean)).toBe(false);
    expect(early.suburbs.filter(Boolean).length).toBeLessThan(plan.suburbs.length);
    const today = outskirtsShown(times, { growth: 1, districts: new Map([[0, { exists: true }], [1, { exists: true }]]) });
    expect(today.ring).toBe(true);
    expect([...today.fields, ...today.spokes, ...today.suburbs].every(Boolean)).toBe(true);
    expect(outskirtsShown(times, null).ring).toBe(true);

    const group = buildOutskirts(plan, () => 0.5, 70, 7);
    const mesh = group.getObjectByName("zoning-outskirts-mesh");
    expect(mesh.geometry.getAttribute("aGrow").count).toBe(mesh.geometry.getAttribute("position").count);
    group.userData.timeline.applyInfra(one, { snap: true });
    expect(group.userData.timeline.shown().ring).toBe(false);
    group.userData.timeline.dispose();

    // Wild trees make way for the ring road, spokes and houses when they are built.
    const clearAt = group.userData.timeline.clearAt;
    expect(clearAt(plan.ring.half, 0)).toBe(times.ring);
    expect(clearAt(0, 0)).toBeNull();
    const h = plan.suburbs[near];
    const clearings = cityClearings([{ id: 0, x: 0, z: 0, padWidth: 10, padDepth: 10 }]);
    clearings.extra = clearAt;
    expect(wildTreeAt(h.x, h.z, 70, clearings, 7)).toEqual({ ref: 0, t: clearAt(h.x, h.z) });
  });
});
