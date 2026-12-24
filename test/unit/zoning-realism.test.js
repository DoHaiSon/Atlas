// @vitest-environment jsdom
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  addStyledBuilding,
  applySkyGlass,
  bakeWeather,
  detailLevel,
  groundStorey,
  rooftopPlan,
  variantFor,
  weatherShade,
} from "../../src/worlds/zoning/buildings/index.js";
import {
  MAX_RESIDENTS,
  PART,
  SLOT,
  buildFigureGeometry,
  buildSurveyor,
  circleHeading,
  createResidents,
  createVillagers,
  figureGeometry,
  planResidents,
  residentPlace,
  walkAngles,
} from "../../src/worlds/zoning/people/index.js";
import { ZONING_STYLE } from "../../src/worlds/zoning/style.js";

function seq(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

describe("building realism rules", () => {
  it("draws less per building in big cities", () => {
    expect(detailLevel("hamlet")).toBe("full");
    expect(detailLevel("town")).toBe("full");
    expect(detailLevel("city")).toBe("medium");
    expect(detailLevel("metropolis")).toBe("low");
    expect(detailLevel(undefined)).toBe("full");
  });

  it("makes the ground storey taller than the floors above, never most of a small house", () => {
    expect(groundStorey(8, 0.7)).toBeGreaterThan(0.7);
    expect(groundStorey(8, 0.7)).toBeLessThanOrEqual(1.05);
    expect(groundStorey(1, 0.8)).toBeLessThanOrEqual(0.46);
  });

  it("shades the base, the undersides and leaves the walls higher up lit", () => {
    expect(weatherShade(0, 0, 0.5)).toBeLessThan(0.8);
    expect(weatherShade(3, 0, 0.5)).toBeGreaterThan(0.95);
    expect(weatherShade(3, -1, 0.5)).toBeLessThan(0.7);
    const pos = new Float32Array([0, 0, 0, 0, 4, 0]);
    const nor = new Float32Array([1, 0, 0, 1, 0, 0]);
    const col = new Float32Array([1, 1, 1, 1, 1, 1]);
    bakeWeather(pos, nor, col, 0, 3);
    expect(col[0]).toBeLessThan(col[3]);
  });

  it("plans roof clutter inside the roof without overlaps, the same every time", () => {
    for (const level of ["full", "medium", "low"]) {
      const items = rooftopPlan(1234, 1.6, 1.4, "brick", level);
      expect(items.length).toBeGreaterThan(0);
      expect(rooftopPlan(1234, 1.6, 1.4, "brick", level)).toEqual(items);
      for (const a of items) {
        expect(Math.abs(a.x) + a.w / 2).toBeLessThanOrEqual(0.8);
        expect(Math.abs(a.z) + a.d / 2).toBeLessThanOrEqual(0.7);
        for (const b of items) {
          if (a === b) continue;
          const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2;
          expect(apart).toBe(true);
        }
      }
    }
    expect(rooftopPlan(1, 0.5, 0.5, "glass")).toEqual([]);
  });

  it("adds fewer parts to a metropolis building than to a town one", () => {
    const count = (detail) => {
      const col = { solid: [], accent: [], windowsActive: [], windowsDormant: [], style: ZONING_STYLE };
      let n = 0;
      col.addBox = () => (n += 1);
      col.addCylinder = () => (n += 1);
      col.addCone = () => (n += 1);
      col.addGeo = () => (n += 1);
      col.addEdges = () => {};
      const p = { x: 0, y: 0, z: 0, width: 1.8, depth: 1.6, height: 6, node: { repoName: "r" } };
      const variant = { ...variantFor("r", "brick", 1), facade: "grid", roof: "flat", balconies: true };
      addStyledBuilding(col, p, { family: "brick", variant, accent: "#3b82f6", detail });
      return n;
    };
    expect(count("low")).toBeLessThan(count("medium"));
    expect(count("medium")).toBeLessThan(count("full"));
  });

  it("mixes the sky into window glass and keeps the growth patch", () => {
    const mat = new THREE.MeshStandardMaterial();
    let grew = false;
    mat.onBeforeCompile = () => {
      grew = true;
    };
    mat.customProgramCacheKey = () => "atlas-grow-1";
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
    mesh.userData.growLit = true;
    const group = new THREE.Group();
    group.add(mesh);
    const glass = applySkyGlass(group);
    const shader = {
      uniforms: {},
      vertexShader: "",
      fragmentShader: "#include <common>\nvoid main(){\n#include <opaque_fragment>\n}",
    };
    mat.onBeforeCompile(shader);
    expect(grew).toBe(true);
    expect(shader.fragmentShader).toContain("uGlassTop");
    expect(shader.fragmentShader).toContain("#include <opaque_fragment>");
    expect(mat.customProgramCacheKey()).toBe("atlas-grow-1-skyglass");
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#ff0000");
    glass.update(scene);
    expect(shader.uniforms.uGlassTop.value.r).toBeCloseTo(1, 5);
  });
});

describe("people", () => {
  it("builds a figure with legs, arms, a head and every colour slot", () => {
    const geo = buildFigureGeometry();
    const parts = new Set(geo.getAttribute("aPart").array);
    const slots = new Set(geo.getAttribute("aSlot").array);
    for (const id of Object.values(PART)) expect(parts.has(id)).toBe(true);
    for (const id of [SLOT.skin, SLOT.hair, SLOT.top, SLOT.bottom, SLOT.shoes]) expect(slots.has(id)).toBe(true);
    geo.computeBoundingBox();
    expect(geo.boundingBox.max.y).toBeGreaterThan(0.95);
    expect(geo.boundingBox.max.y).toBeLessThan(1.05);
    expect(geo.boundingBox.min.y).toBeGreaterThanOrEqual(-0.001);
    expect(geo.getAttribute("position").count).toBeLessThan(1500);
  });

  it("swings legs against each other and arms against the legs", () => {
    const [ll, rl, la, ra] = walkAngles(Math.PI / 2, 1);
    expect(ll).toBeCloseTo(-rl, 6);
    expect(Math.sign(la)).toBe(-Math.sign(ll));
    expect(Math.sign(ra)).toBe(-Math.sign(rl));
    expect(walkAngles(1.2, 0)).toEqual([0, -0, -0, 0]);
  });

  it("keeps the crowd within its cap and gives more people to busy districts", () => {
    const district = (id, recency) => ({ id, x: id * 20, z: 0, elevation: 0, padWidth: 10, padDepth: 8, recency, isDormant: false });
    const quiet = planResidents([district(0, 0)], seq([0.3, 0.6, 0.1]));
    const busy = planResidents([district(0, 1)], seq([0.3, 0.6, 0.1]));
    expect(busy.length).toBeGreaterThan(quiet.length);
    const many = planResidents(Array.from({ length: 30 }, (_, i) => district(i, 1)), seq([0.4, 0.7]));
    expect(many.length).toBe(MAX_RESIDENTS);
  });

  it("walks at a person's pace and faces the way it goes", () => {
    const [w] = planResidents([{ id: 0, x: 0, z: 0, elevation: 0, padWidth: 10, padDepth: 10, recency: 0.5 }], seq([0.1, 0.5, 0.9]));
    const perimeter = 4 * (w.halfW + w.halfD);
    const pace = Math.abs(w.speed) * perimeter;
    expect(pace).toBeGreaterThan(0.3);
    expect(pace).toBeLessThan(0.7);
    const a = residentPlace({ ...w, phase: 0.1 });
    const b = residentPlace({ ...w, phase: 0.1 + Math.sign(w.speed) * 0.01 });
    const heading = Math.atan2(b.x - a.x, b.z - a.z);
    expect(Math.abs(Math.atan2(Math.sin(heading - a.yaw), Math.cos(heading - a.yaw)))).toBeLessThan(1e-6);
  });

  it("hides residents of districts that do not stand yet", () => {
    const crowd = createResidents([{ id: 3, x: 0, z: 0, elevation: 0, padWidth: 8, padDepth: 8, recency: 1 }], seq([0.2, 0.5, 0.8]));
    const meshes = crowd.group.children;
    expect(meshes.length).toBeGreaterThan(0);
    crowd.setDistricts(new Map([[3, { exists: false, activeRepos: 0 }]]));
    const m = new THREE.Matrix4();
    for (const mesh of meshes) {
      for (let i = 0; i < mesh.count; i += 1) {
        mesh.getMatrixAt(i, m);
        expect(Math.abs(m.elements[0])).toBe(0);
      }
    }
    crowd.update(0.5);
    crowd.dispose();
  });

  it("gives the planner limb pivots the controller can turn", () => {
    const planner = buildSurveyor();
    const { parts } = planner.userData;
    for (const key of ["leftLeg", "rightLeg", "leftArm", "rightArm", "head"]) expect(parts[key]).toBeTruthy();
    parts.leftLeg.rotation.x = 0.4;
    parts.rightArm.rotation.x = -0.2;
    planner.userData.sync();
    const mesh = planner.children.find((c) => c.isInstancedMesh);
    const limbs = mesh.userData.attrs.limbs;
    expect(limbs.getX(0)).toBeCloseTo(0.4, 6);
    expect(limbs.getW(0)).toBeCloseTo(-0.2, 6);
    // The shadow material and figure shapes are shared by every mount.
    const again = buildSurveyor().children.find((c) => c.isInstancedMesh);
    expect(again.customDepthMaterial).toBe(mesh.customDepthMaterial);
    expect(again.geometry.getAttribute("position")).toBe(mesh.geometry.getAttribute("position"));
    expect(again.geometry.getAttribute("aLimbs")).not.toBe(limbs);
  });

  it("caches figure shapes per option set", () => {
    expect(figureGeometry({ dress: true })).toBe(figureGeometry({ dress: true }));
    expect(figureGeometry({ dress: true })).not.toBe(figureGeometry());
  });

  it("walks villagers round the square facing forward and hides the rest", () => {
    for (const a of [0, 1, 2.5, -2]) {
      for (const cw of [false, true]) {
        const dir = cw ? -1 : 1;
        const p0 = [Math.cos(a), Math.sin(a)];
        const p1 = [Math.cos(a + dir * 0.001), Math.sin(a + dir * 0.001)];
        const heading = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
        const yaw = circleHeading(a, cw);
        expect(Math.abs(Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw)))).toBeLessThan(1e-3);
      }
    }
    const v = createVillagers(4);
    expect(v.mesh.visible).toBe(false);
    v.use(2);
    expect(v.mesh.count).toBe(2);
    expect(v.mesh.visible).toBe(true);
    v.paint(0, seq([0.1, 0.5, 0.9]));
    v.place(0, 1, 2, 3, 0.5, 1);
    v.commit();
    const m = new THREE.Matrix4();
    v.mesh.getMatrixAt(0, m);
    expect(m.elements[13]).toBeGreaterThan(1.99);
    v.mesh.getMatrixAt(1, m);
    expect(Math.abs(m.elements[0])).toBe(0);
    expect(v.mesh.geometry.getAttribute("position")).toBe(figureGeometry().getAttribute("position"));
  });
});
