import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { portraitFov, signFitDistance } from "../../src/worlds/kit/framing.js";
import { applySceneLook, pageIsDark, sceneLook } from "../../src/worlds/kit/scene-theme.js";
import { SharedRenderer } from "../../src/worlds/kit/renderer.js";
import { createDistrictSign, signHalfTan, signWidthPx } from "../../src/worlds/zoning/signs.js";
import { ISO_DIRECTION } from "../../src/worlds/zoning/answer-look.js";
import { LIBRARY_STYLE } from "../../src/worlds/library/style.js";
import { ZONING_STYLE } from "../../src/worlds/zoning/style.js";
import { aboutContentHtml } from "../../src/pages-content.js";

const fakeDoc = (theme) => ({ documentElement: { getAttribute: () => theme } });
const fakeWin = (dark) => ({ matchMedia: () => ({ matches: dark }) });

describe("phone framing", () => {
  it("keeps the base field of view on wide screens and widens it on tall ones", () => {
    expect(portraitFov(48, 1.6, 0.33)).toBe(48);
    const phone = portraitFov(48, 390 / 844, 0.33);
    expect(phone).toBeGreaterThan(48);
    expect(Math.tan((phone * Math.PI) / 360) * (390 / 844)).toBeCloseTo(0.33, 2);
    expect(portraitFov(48, 0.2, 0.33)).toBe(72);
  });

  it("steps back on narrow screens so edge signs fit", () => {
    const signs = [{ x: -11, y: 8, z: 9.6, halfTan: 0.08 }];
    const phone = signFitDistance(signs, ISO_DIRECTION, 390 / 844, 48);
    const desktop = signFitDistance(signs, ISO_DIRECTION, 1280 / 800, 48);
    expect(phone).toBeGreaterThan(desktop);
    // At that distance the sign's outer edge sits inside the view.
    const right = { x: ISO_DIRECTION.z, z: -ISO_DIRECTION.x };
    const len = Math.hypot(right.x, right.z);
    const across = Math.abs((signs[0].x * right.x + signs[0].z * right.z) / len);
    const along = signs[0].x * ISO_DIRECTION.x + signs[0].y * ISO_DIRECTION.y + signs[0].z * ISO_DIRECTION.z;
    const tanH = Math.tan((48 * Math.PI) / 360) * (390 / 844);
    expect(across / (phone - along) + signs[0].halfTan).toBeLessThanOrEqual(tanH);
    expect(signFitDistance([], ISO_DIRECTION, 1, 48)).toBe(0);
  });

  it("sizes HTML signs for camera fitting", () => {
    const short = signWidthPx("Wireless signals", "9 repos");
    expect(signWidthPx("Blockchain and security", "10 repos")).toBeGreaterThan(short);
    expect(signWidthPx("A", "", () => 100)).toBe(122);
    // Same pixel width covers a wider angle on a shorter screen.
    expect(signHalfTan(200, 568, 48)).toBeGreaterThan(signHalfTan(200, 844, 48));
    expect(signHalfTan(200, 0, 48)).toBe(0);
    expect(createDistrictSign("Plaza", "3 repos", {}).userData.widthPx).toBeGreaterThan(0);
  });
});

describe("scene theme", () => {
  it("follows data-theme, then the device setting", () => {
    expect(pageIsDark(fakeDoc("dark"), fakeWin(false))).toBe(true);
    expect(pageIsDark(fakeDoc("light"), fakeWin(true))).toBe(false);
    expect(pageIsDark(fakeDoc(null), fakeWin(true))).toBe(true);
    expect(pageIsDark(fakeDoc(null), fakeWin(false))).toBe(false);
  });

  it("swaps in the night look and retints existing lights without new objects", () => {
    const day = { background: "#ffffff", fogColor: "#eeeeee", sunColor: "#ffffff", sunIntensity: 2, hemiGround: "#00ff00" };
    const night = { background: "#000010", sunIntensity: 0.5 };
    expect(sceneLook(day, night, false)).toEqual(day);
    const look = sceneLook(day, night, true);
    expect(look.sunIntensity).toBe(0.5);
    expect(look.fogColor).toBe("#eeeeee");

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#ffffff");
    scene.fog = new THREE.FogExp2("#ffffff", 0.01);
    const background = scene.background;
    const sun = new THREE.DirectionalLight("#ffffff", 2);
    const hemi = new THREE.HemisphereLight("#ffffff", "#ffffff", 1);
    applySceneLook(scene, { sun, hemi }, look);
    expect(scene.background).toBe(background);
    expect(scene.background.getHexString()).toBe("000010");
    expect(sun.intensity).toBe(0.5);
    expect(hemi.groundColor.getHexString()).toBe("00ff00");
  });

  it("gives Library and Zoning a night look, keeps the Observatory as is", () => {
    for (const style of [LIBRARY_STYLE, ZONING_STYLE]) {
      expect(style.nightLook.background).toMatch(/^#/);
      expect(style.nightLook.sunIntensity).toBeLessThan(style.keyLightIntensity ?? style.sunIntensity);
    }
  });
});

describe("renderer stats", () => {
  it("sums draw calls over every pass of a frame", () => {
    const r = Object.create(SharedRenderer.prototype);
    const info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 3, textures: 2 }, reset() { this.render.calls = 0; this.render.triangles = 0; } };
    const pass = () => { info.render.calls += 1; info.render.triangles += 100; };
    Object.assign(r, {
      fallback: false,
      contextLost: false,
      bloomEnabled: true,
      bloomPass: { strength: 0.2 },
      composer: { render() { pass(); pass(); pass(); } },
      renderer: { info, render: pass },
      tier: "medium",
    });
    r.renderOnce();
    r.renderOnce();
    expect(r.getStats()).toMatchObject({ drawCalls: 3, triangles: 300, geometries: 3, textures: 2 });
  });
});

describe("about page", () => {
  it("links the licence card to the GPL page, not the private repo", () => {
    const html = aboutContentHtml({
      text: (tag, key, attrs = "") => `<${tag} ${attrs}>${key}</${tag}>`,
      icon: () => "",
      escapeHtml: (s) => String(s),
    });
    expect(html).toContain('href="https://www.gnu.org/licenses/gpl-3.0.html"');
    expect(html).not.toContain("github.com/DoHaiSon/Atlas");
  });
});
