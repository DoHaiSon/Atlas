import { describe, expect, it } from "vitest";
import {
  adaptiveRenderSettings,
  composerSamplesFor,
  renderPreset,
  shadowNormalBias,
} from "../../src/worlds/kit/renderer.js";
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


describe("render quality", () => {
  it("always uses the High preset", () => {
    const p = renderPreset();
    expect(p).toMatchObject({ shadows: true, bloom: true, shadowMapSize: 2048, bloomStrength: 0.45 });
    expect(p.pixelRatio).toBeLessThanOrEqual(2);
  });
});

describe("adaptive render settings", () => {
  it("adapts pixel ratio and shadow map size across screen profiles", () => {
    expect(adaptiveRenderSettings(390, 844, 2)).toEqual({
      pixelRatio: 2,
      shadowMapSize: 1024,
      physicalWidth: 780,
      physicalHeight: 1688,
    });
    expect(adaptiveRenderSettings(1280, 720, 1)).toEqual({
      pixelRatio: 1,
      shadowMapSize: 2048,
      physicalWidth: 1280,
      physicalHeight: 720,
    });
    expect(adaptiveRenderSettings(1920, 1080, 2)).toEqual({
      pixelRatio: 2,
      shadowMapSize: 4096,
      physicalWidth: 3840,
      physicalHeight: 2160,
    });
    const uhd = adaptiveRenderSettings(3840, 2160, 2);
    expect(uhd.pixelRatio).toBeGreaterThanOrEqual(1);
    expect(uhd.pixelRatio).toBeLessThan(2);
    expect(uhd.shadowMapSize).toBe(4096);
    expect(uhd.physicalWidth).toBe(Math.round(3840 * uhd.pixelRatio));
    expect(uhd.physicalHeight).toBe(Math.round(2160 * uhd.pixelRatio));
    expect(adaptiveRenderSettings(1920, 1080, 2, 2048)).toMatchObject({
      pixelRatio: 2,
      shadowMapSize: 2048,
    });
  });
});
