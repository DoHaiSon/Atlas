import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAnswers, buildRelations } from "../../src/semantic/index.js";
import { zoneAtlasByArea } from "../../src/worlds/zoning/answer-look.js";
import { districtLinks, linkReasonLines, roadWidth } from "../../src/worlds/zoning/roads/links.js";
import { bridgeDeckY, crossesDistrict, planRoutes, ringStub, roadLegs } from "../../src/worlds/zoning/roads/route.js";
import { archRibY, deckPath, sweepBeam } from "../../src/worlds/zoning/roads/bridge.js";
import { bridgeHit, roadAt } from "../../src/worlds/zoning/roads/tips.js";
import { railLines, ringRail } from "../../src/worlds/zoning/life/plan.js";

const pad = (id, x, z, w = 6, d = 6) => ({ id, x, z, padWidth: w, padDepth: d, elevation: 0.08, recency: 0.5 });
const tr = (key, p = {}) => `${key}:${p.list ?? ""}`;

describe("district links", () => {
  const districtOf = new Map([["a1", 0], ["a2", 0], ["b1", 1], ["c1", 2], ["d1", 3]]);

  it("links only pairs with a real reason, merging reasons", () => {
    const edges = [
      { source: "a1", target: "b1", score: 0.6, why: [{ kind: "dependency", items: ["numpy", "torch"] }, { kind: "language", items: ["Python"] }] },
      { source: "a2", target: "b1", score: 0.3, why: [{ kind: "topics", items: ["ml"] }, { kind: "dependency", items: ["numpy"] }] },
      { source: "a1", target: "c1", score: 0.9, why: [{ kind: "language", items: ["Python"] }] },
      { source: "a1", target: "a2", score: 0.9, why: [{ kind: "readme", items: [] }] },
    ];
    const links = districtLinks(edges, districtOf, []);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ key: "0|1", a: 0, b: 1, pairs: 2, strength: 1 });
    expect(links[0].why).toEqual([
      { kind: "dependency", items: ["numpy", "torch"] },
      { kind: "topics", items: ["ml"] },
    ]);
    expect(linkReasonLines(links[0], tr)).toEqual(["road.shared:numpy, torch", "road.topics:ml"]);
  });

  it("a bridge repo links its two districts", () => {
    const links = districtLinks([], districtOf, [{ repoName: "c1", primaryClusterId: 2, secondaryClusterId: 3 }]);
    expect(links.map((l) => l.key)).toEqual(["2|3"]);
    expect(links[0].bridges).toEqual(["c1"]);
    expect(linkReasonLines(links[0], tr)[0]).toBe("road.bridge:c1");
    expect(linkReasonLines(null, tr)).toEqual(["road.alone:"]);
  });

  it("stronger links get wider roads", () => {
    expect(roadWidth(1)).toBeGreaterThan(roadWidth(0.2));
    expect(roadWidth(0)).toBe(1.7);
  });
});

describe("road layout", () => {
  it("no link, no road; isolated districts get a stub only with a ring road", () => {
    const districts = [pad(0, -12, 0), pad(1, 12, 0), pad(2, 0, 14)];
    const links = [{ key: "0|1", a: 0, b: 1, strength: 1, bridges: [], why: [] }];
    const plain = planRoutes(districts, links);
    expect(plain.roadSegments.every((r) => r.linkKey === "0|1")).toBe(true);
    expect(plain.roadSegments.length).toBeGreaterThan(0);
    expect(plain.bridgeSpans).toEqual([]);
    const ringed = planRoutes(districts, links, { ringHalf: 24 });
    const stubs = ringed.roadSegments.filter((r) => r.stub);
    expect(stubs).toHaveLength(1);
    expect(stubs[0]).toMatchObject({ fromId: 2, toId: 2, linkKey: null });
    expect(stubs[0].endZ).toBe(24);
    expect(planRoutes(districts, []).roadSegments).toEqual([]);
  });

  it("goes round a district in the way, or gives up", () => {
    const a = pad(0, -14, 0);
    const b = pad(1, 0, 14);
    const mid = pad(2, -7, 7);
    const legs = roadLegs(a, b, [a, b, mid]);
    expect(legs).toHaveLength(2);
    for (const [sx, sz, ex, ez] of legs) expect(crossesDistrict(sx, sz, ex, ez, [mid], new Set())).toBe(false);
    const far = pad(1, 14, 0);
    const block = pad(2, 0, 0, 6, 10);
    const around = roadLegs(a, far, [a, far, block]);
    expect(around.length).toBeGreaterThan(2);
    for (const [sx, sz, ex, ez] of around) {
      expect(sx === ex || sz === ez).toBe(true);
      expect(crossesDistrict(sx, sz, ex, ez, [block], new Set())).toBe(false);
    }
    const boxed = [a, far, pad(3, 14, 8, 14, 4), pad(4, 14, -8, 14, 4), pad(5, 8, 0, 4, 20), pad(6, 20, 0, 4, 20)];
    expect(roadLegs(a, far, boxed)).toBeNull();
    expect(planRoutes(boxed, [{ key: "0|1", a: 0, b: 1, strength: 1, bridges: [], why: [] }]).unrouted).toEqual(["0|1"]);
  });

  it("a bridge repo link becomes a bridge resting on both pad edges", () => {
    const districts = [pad(0, -8, 0), pad(1, 8, 0)];
    const { bridgeSpans, roadSegments } = planRoutes(districts, [{ key: "0|1", a: 0, b: 1, strength: 1, bridges: ["x"], why: [] }]);
    expect(roadSegments).toEqual([]);
    expect(bridgeSpans).toHaveLength(1);
    const br = bridgeSpans[0];
    expect(br.startX).toBeCloseTo(-5.15);
    expect(br.endX).toBeCloseTo(5.15);
    expect(bridgeDeckY(br, 0)).toBeCloseTo(0.13);
    expect(bridgeDeckY(br, 1)).toBeCloseTo(0.13);
    expect(bridgeDeckY(br, 0.5)).toBeGreaterThan(bridgeDeckY(br, 0.25));
    // The arch stays under the deck all the way along.
    for (let t = 0.1; t <= 0.9; t += 0.05) expect(archRibY(br, t)).toBeLessThan(bridgeDeckY(br, t) - 0.24);
  });

  it("ring stub runs outward and skips a blocked side", () => {
    const d = pad(0, 6, 1);
    expect(ringStub(d, [d], 20)).toEqual([8.85, 1, 20, 1]);
    const block = pad(1, 14, 1, 4, 8);
    const leg = ringStub(d, [d, block], 20);
    expect(leg[0]).toBe(6);
    expect(leg[3]).toBe(20);
  });
});

describe("bridge geometry and picking", () => {
  const br = planRoutes([pad(0, 0, -8), pad(1, 0, 8)], [{ key: "0|1", a: 0, b: 1, strength: 1, bridges: ["x"], why: [] }]).bridgeSpans[0];

  it("sweeps a closed beam with outward normals", () => {
    const geo = sweepBeam(deckPath(br, 6), { x: br.nx, z: br.nz }, 1, 0.24);
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    expect(pos.count).toBe((6 * 4 + 2) * 6);
    // Top faces point up.
    expect(nor.getY(0)).toBeGreaterThan(0.5);
    geo.dispose();
  });

  it("finds roads and bridges under the pointer", () => {
    const roads = planRoutes([pad(0, -10, 0), pad(1, 10, 0)], [{ key: "0|1", a: 0, b: 1, strength: 1, bridges: [], why: [] }]).roadSegments;
    expect(roadAt(0, 0.5, roads)).toBe(0);
    expect(roadAt(0, 4, roads)).toBe(-1);
    const top = bridgeDeckY(br, 0.5);
    expect(bridgeHit({ x: 10, y: top, z: 0 }, { x: -1, y: 0, z: 0 }, br)).toBeCloseTo(10);
    expect(bridgeHit({ x: 10, y: top + 3, z: 0 }, { x: -1, y: 0, z: 0 }, br)).toBeNull();
  });
});

describe("roads and trains on real profiles", () => {
  for (const name of ["karpathy", "simonw", "BurntSushi", "DoHaiSon"]) {
    it(`${name}: every road and train joins linked districts`, () => {
      const atlas = JSON.parse(fs.readFileSync(`public/data/${name}.atlas.json`, "utf8"));
      const answers = buildAnswers(atlas, {});
      const zoned = zoneAtlasByArea(atlas, answers);
      const edges = buildRelations(atlas, [], { answers }).edges(3);
      const districtOf = new Map(zoned.nodes.map((n) => [n.repoName, n.clusterId]));
      const links = districtLinks(edges, districtOf, zoned.bridgeRepos);
      const keys = new Set(links.map((l) => l.key));
      const districts = zoned.clusters.map((c, i) => ({ id: c.id, x: Math.cos(i) * 20, z: Math.sin(i) * 20 }));
      const ring = ringRail(districts.map((d) => ({ ...d, padWidth: 4, padDepth: 4 })), 4);
      for (const l of railLines(ring, districts, edges, districtOf, 3)) {
        expect(keys.has(l.fromId < l.toId ? `${l.fromId}|${l.toId}` : `${l.toId}|${l.fromId}`)).toBe(true);
      }
      for (const l of links) expect(l.pairs + l.bridges.length).toBeGreaterThan(0);
    });
  }
});
