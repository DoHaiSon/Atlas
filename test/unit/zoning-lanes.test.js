import { describe, expect, it } from "vitest";
import { LANE_WIDTH, addLaneGeometry, lanePairs, laneLook, planLanes } from "../../src/worlds/zoning/roads/lanes.js";
import { planRoutes } from "../../src/worlds/zoning/roads/route.js";

const pad = (id, x, z, w = 6, d = 6) => ({ id, x, z, padWidth: w, padDepth: d, elevation: 0.08, recency: 0.5 });
const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function connected(ids, pairs) {
  const adj = new Map(ids.map((id) => [id, []]));
  for (const [a, b] of pairs) {
    adj.get(a).push(b);
    adj.get(b).push(a);
  }
  const seen = new Set([ids[0]]);
  const stack = [ids[0]];
  while (stack.length) for (const n of adj.get(stack.pop())) if (!seen.has(n)) seen.add(n) && stack.push(n);
  return seen.size === ids.length;
}

describe("lanes", () => {
  const districts = [pad(0, -14, -14), pad(1, 0, -14), pad(2, 14, -14), pad(3, -14, 4), pad(4, 14, 4), pad(5, 0, 22)];

  it("join every district with the fewest lanes, shortest first", () => {
    const pairs = lanePairs(districts);
    expect(pairs).toHaveLength(districts.length - 1);
    expect(connected(districts.map((d) => d.id), pairs.map((p) => [p.a, p.b]))).toBe(true);
    // Neighbours, not the far corners.
    expect(pairs.map((p) => key(p.a, p.b))).not.toContain("0|4");
  });

  it("skip districts linked roads already join, never doubling a linked road", () => {
    const links = [{ key: "0|1", a: 0, b: 1, strength: 1, bridges: [] }, { key: "1|2", a: 1, b: 2, strength: 0.5, bridges: [] }];
    const { roadSegments, bridgeSpans } = planRoutes(districts, links);
    const lanes = planLanes(districts, [...roadSegments, ...bridgeSpans]);
    const lanePairsSeen = new Set(lanes.map((l) => key(l.fromId, l.toId)));
    expect(lanePairsSeen.has("0|1")).toBe(false);
    expect(lanePairsSeen.has("1|2")).toBe(false);
    expect(lanePairsSeen.size).toBe(districts.length - 3);
    const all = [[0, 1], [1, 2], ...[...lanePairsSeen].map((k) => k.split("|").map(Number))];
    expect(connected(districts.map((d) => d.id), all)).toBe(true);
    for (const l of lanes) {
      expect(l).toMatchObject({ lane: true, linkKey: null, width: LANE_WIDTH });
      expect(l.width).toBeLessThan(1.7 * 0.6);
    }
  });

  it("no lanes when linked roads already join the city, and a ring stub joins nothing", () => {
    const two = [pad(0, -8, 0), pad(1, 8, 0)];
    expect(planLanes(two, [{ fromId: 0, toId: 1 }])).toEqual([]);
    expect(planLanes(two, [{ fromId: 0, toId: 0, stub: true }])).toHaveLength(1);
    expect(planLanes([pad(0, 0, 0)], [])).toEqual([]);
  });

  it("skips a pair with no clear path and tries the next", () => {
    const blocked = (da, db) => (key(da.id, db.id) === "0|1" ? null : [[da.x, da.z, db.x, db.z]]);
    const pairs = lanePairs([pad(0, 0, 0), pad(1, 10, 0), pad(2, 0, 10)], [], blocked);
    expect(pairs.map((p) => key(p.a, p.b)).sort()).toEqual(["0|2", "1|2"]);
  });

  it("same city, same lanes", () => {
    expect(planLanes(districts, [])).toEqual(planLanes(districts, []));
  });

  it("dirt in small places, paved from towns up, one batch with no markings", () => {
    expect(laneLook("hamlet").edge).toBeNull();
    expect(laneLook("village").edge).toBeNull();
    expect(laneLook("town").edge).toBeTruthy();
    const boxes = [];
    const batch = { solid: [], accent: [], setSlot: () => {}, addBox: (target, ...rest) => boxes.push({ target, rest }) };
    const lanes = planLanes([pad(0, -8, 0), pad(1, 8, 0)], []);
    addLaneGeometry(lanes, batch, laneLook("hamlet"));
    expect(boxes).toHaveLength(1);
    addLaneGeometry(lanes, batch, laneLook("city"));
    expect(boxes).toHaveLength(3);
    expect(boxes.every((b) => b.target === batch.solid)).toBe(true);
    // Lanes sit under linked roads (sidewalk top 0.055).
    for (const b of boxes) expect(b.rest[4] + b.rest[1] / 2).toBeLessThan(0.055);
  });
});
