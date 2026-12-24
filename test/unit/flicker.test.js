import { describe, expect, it } from "vitest";
import { composerSamplesFor } from "../../src/worlds/kit/renderer.js";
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
