// @vitest-environment jsdom
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createLabelSprite } from "../../src/worlds/kit/builders.js";
import { SharedRenderer, spreadLabels } from "../../src/worlds/kit/renderer.js";
import { createDistrictSign } from "../../src/worlds/zoning/signs.js";

describe("HTML world labels", () => {
  it("builds labels as sharp HTML text with the world's colours", () => {
    const label = createLabelSprite("Wireless signals", "9 repos", {
      bg: "rgb(1, 2, 3)",
      titleColor: "rgb(250, 250, 250)",
      scale: 0.5,
    });
    expect(label.isCSS2DObject).toBe(true);
    expect(label.element.textContent).toContain("Wireless signals");
    expect(label.element.textContent).toContain("9 repos");
    expect(label.element.style.background).toBe("rgb(1, 2, 3)");
    // Text never drops below 12 px, whatever the scale.
    expect(label.element.style.font).toContain("12px");
    expect(label.element.style.pointerEvents).toBe("none");
  });

  it("anchors district signs at their bottom centre", () => {
    const sign = createDistrictSign("Plaza", "3 repos", { bg: "#fff", border: "#000", title: "#111", subtitle: "#333" });
    expect(sign.isCSS2DObject).toBe(true);
    expect(sign.center.y).toBe(1);
  });

  it("drops label elements whose parent group left the scene", () => {
    const r = Object.create(SharedRenderer.prototype);
    const layer = document.createElement("div");
    r.scene = new THREE.Scene();
    r.camera = new THREE.PerspectiveCamera();
    r.camera.position.set(0, 0, 10);
    r.labelRenderer = { domElement: layer, render: () => {} };
    r.width = 1280;
    r.labelEpoch = 0;
    const group = new THREE.Group();
    const label = createLabelSprite("Shelf");
    group.add(label);
    r.scene.add(group);
    layer.appendChild(label.element);
    r.renderLabels();
    expect(layer.childElementCount).toBe(1);
    expect(label.element.style.fontSize).toBe("15px");
    // Zoomed out to twice the distance: the text shrinks, but not below 75%.
    r.camera.position.set(0, 0, 20);
    r.renderLabels();
    expect(label.element.style.fontSize).toBe("11.5px");
    // After a resize the current view becomes the reference again; phones get 90%.
    r.labelEpoch += 1;
    r.width = 390;
    r.renderLabels();
    expect(label.element.style.fontSize).toBe("13.5px");
    r.scene.remove(group);
    r.renderLabels();
    expect(layer.childElementCount).toBe(0);
  });

  it("moves an overlapping label just below the one it covers, and back when free", () => {
    const layer = document.createElement("div");
    const make = (top, left) => {
      const el = document.createElement("div");
      el.getBoundingClientRect = () => {
        const shift = Number(el.dataset.nudge || 0);
        return { left, right: left + 100, top: top + shift, bottom: top + shift + 20, width: 100, height: 20 };
      };
      layer.appendChild(el);
      return el;
    };
    const upper = make(100, 50);
    const lower = make(110, 80);
    const apart = make(110, 400);
    spreadLabels(layer);
    expect(upper.style.marginTop).toBe("");
    expect(lower.style.marginTop).toBe("12px");
    expect(apart.style.marginTop).toBe("");
    // Same result on the next frame (no jitter).
    spreadLabels(layer);
    expect(lower.style.marginTop).toBe("12px");
    upper.remove();
    spreadLabels(layer);
    expect(lower.style.marginTop).toBe("");
  });
});
