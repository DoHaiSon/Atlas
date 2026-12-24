import { describe, expect, it } from "vitest";
import { composerSamplesFor, shadowNormalBias } from "../../src/worlds/kit/renderer.js";
import { SHELF_JOINT_LIFT, SPINE_LABEL_Z, buildBindingBands } from "../../src/worlds/library/index.js";
import { districtSlabTops } from "../../src/worlds/zoning/index.js";

describe("district slabs", () => {
  it("stacks curb, pad and inlay tops apart so no faces share a plane", () => {
    for (const e of [0.12, 0.3, 0.55]) {
      const t = districtSlabTops(e);
      expect(t.pad).toBe(e);
      expect(t.pad - t.curb).toBeGreaterThanOrEqual(0.005);
      expect(t.inlay - t.pad).toBeGreaterThanOrEqual(0.005);
    }
  });
});

describe("post-processing antialias", () => {
  it("multisamples only when the composer runs, fewer samples on dense screens", () => {
    expect(composerSamplesFor({ bloom: false, pixelRatio: 1 })).toBe(0);
    expect(composerSamplesFor({ bloom: true, pixelRatio: 1 })).toBe(4);
    expect(composerSamplesFor({ bloom: true, pixelRatio: 1.5 })).toBe(2);
    expect(composerSamplesFor({ bloom: true, pixelRatio: 2 })).toBe(2);
    expect(composerSamplesFor(null)).toBe(0);
  });
});

describe("shadow acne", () => {
  it("scales the normal bias with the shadow texel and keeps a world's own floor", () => {
    const cam = { left: -16, right: 16, top: 16, bottom: -16 };
    expect(shadowNormalBias(cam, 1024)).toBeCloseTo(32 / 1024);
    expect(shadowNormalBias(cam, 2048)).toBeLessThan(shadowNormalBias(cam, 1024));
    expect(shadowNormalBias(cam, 2048, 0.5)).toBe(0.5);
    expect(shadowNormalBias(null, 1024, 0.1)).toBe(0.1);
  });
});

describe("library surfaces", () => {
  it("keeps spine labels in front of every binding band", () => {
    const labelBack = SPINE_LABEL_Z - 0.006;
    for (const shape of ["square", "diamond", "ring", "triangle", "circle"]) {
      for (const band of buildBindingBands(shape, 0.12, 1.1)) {
        const bandFront = band.z - 0.72 / 2 + band.sz / 2;
        expect(SPINE_LABEL_Z + 0.006 - bandFront).toBeGreaterThanOrEqual(0.005);
        expect(labelBack).toBeGreaterThan(0);
      }
    }
  });

  it("lifts every other shelf enough to part overlapping tops", () => {
    expect(SHELF_JOINT_LIFT).toBeGreaterThanOrEqual(0.005);
    expect(SHELF_JOINT_LIFT).toBeLessThan(0.02);
  });
});
