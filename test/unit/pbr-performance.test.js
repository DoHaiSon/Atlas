// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { SharedRenderer } from "../../src/worlds/kit/renderer.js";
import { NEAR_RADIUS, createEndlessLand } from "../../src/worlds/zoning/land/index.js";
import {
  disposeZoningPbrTextures,
  getZoningPbrTextures,
} from "../../src/worlds/zoning/pbr-textures.js";

describe("Zoning PBR textures and rendering performance", () => {
  it("caches procedural PBR texture bundle and supports clean disposal", () => {
    disposeZoningPbrTextures();
    const first = getZoningPbrTextures();
    const second = getZoningPbrTextures();
    expect(first).toBe(second);
    expect(typeof first.dispose).toBe("function");
    disposeZoningPbrTextures();
    const third = getZoningPbrTextures();
    expect(third).not.toBe(first);
    disposeZoningPbrTextures();
  });

  it("bypasses EffectComposer allocation when bloom strength is zero", () => {
    const container = document.createElement("div");
    const sr = new SharedRenderer(container);
    expect(sr.composer).toBeNull();
    sr.setBloomOptions({ strength: 0 });
    expect(sr.composer).toBeNull();
    sr.renderOnce();
    expect(sr.composer).toBeNull();
    sr.dispose();
  });

  it("bounds initial land.fill() to NEAR_RADIUS so Frame 1 stays responsive", () => {
    const land = createEndlessLand({ seed: 42, cityHalf: 18 });
    land.fill(0, 0, NEAR_RADIUS, 28);
    const stats = land.stats();
    expect(stats.chunks).toBeGreaterThan(0);
    expect(stats.near).toBe(stats.chunks);
    expect(NEAR_RADIUS).toBeLessThanOrEqual(80);
    land.dispose();
  });
});
