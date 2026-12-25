// @vitest-environment jsdom
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createInteraction } from "../../src/worlds/kit/interaction.js";

function setup({ reducedMotion = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 });
  document.body.appendChild(canvas);
  const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 100);
  camera.position.set(0, 0, 20);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const hooks = new Set();
  const renderer = {
    camera,
    controls: { target: new THREE.Vector3(), minDistance: 3, maxDistance: 85 },
    renderer: { domElement: canvas },
    reducedMotion,
    addFrameHook: (fn) => { hooks.add(fn); return () => hooks.delete(fn); },
  };
  const box = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4));
  box.position.set(0, 0, 0);
  box.updateMatrixWorld();
  const world = {
    pickables: () => [{ id: "repoA", kind: "repo", object3D: box }],
    onSelect: vi.fn(),
    onHover: vi.fn(),
  };
  const onHover = vi.fn();
  const onSelect = vi.fn();
  const ix = createInteraction(renderer, { getWorld: () => world, onHover, onSelect, onClose: vi.fn(), doc: document });
  ix.refresh();
  const fire = (type, x, y, extra = {}) => {
    const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
    Object.defineProperty(e, "buttons", { value: extra.buttons ?? 0 });
    canvas.dispatchEvent(e);
  };
  return { ix, world, onHover, onSelect, fire, hooks, renderer };
}

describe("kit interaction with three.js", () => {
  it("makes DOM labels clickable and clears their listeners on refresh", () => {
    const { ix, world, onSelect } = setup();
    const label = document.createElement("div");
    const anchor = new THREE.Object3D();
    anchor.position.set(3, 0, 0);
    anchor.updateMatrixWorld();
    world.pickables = () => [{ id: "area1", kind: "area", object3D: anchor, element: label }];
    ix.refresh();
    expect(label.style.pointerEvents).toBe("auto");
    label.dispatchEvent(new MouseEvent("pointerenter", { bubbles: true }));
    expect(world.onHover).toHaveBeenCalledWith("area1");
    label.click();
    expect(onSelect.mock.calls.at(-1)[0].id).toBe("area1");
    world.pickables = () => [];
    ix.refresh();
    const count = onSelect.mock.calls.length;
    label.click();
    expect(onSelect.mock.calls.length).toBe(count);
    ix.dispose();
  });

  it("hovers and clicks an object under the pointer and selects it without moving the camera", () => {
    const { ix, world, onHover, onSelect, fire, hooks, renderer } = setup();
    fire("pointermove", 100, 50);
    expect(world.onHover).toHaveBeenCalledWith("repoA");
    expect(onHover.mock.calls[0][0].id).toBe("repoA");
    fire("pointermove", 2, 2);
    expect(world.onHover).toHaveBeenLastCalledWith(null);

    fire("pointerdown", 100, 50);
    fire("pointerup", 101, 50);
    expect(world.onSelect).toHaveBeenCalledWith("repoA");
    expect(onSelect.mock.calls[0][0].id).toBe("repoA");
    expect(hooks.size).toBe(0);
    expect(renderer.camera.position.toArray()).toEqual([0, 0, 20]);
    expect(renderer.controls.target.length()).toBe(0);
    ix.dispose();
  });

  it("slides over an off-screen pick at the same distance, and flies for outside opens", () => {
    const { ix, world, hooks, renderer } = setup();
    const label = document.createElement("div");
    const far = new THREE.Object3D();
    far.position.set(40, 0, 0);
    far.updateMatrixWorld();
    world.pickables = () => [{ id: "far", kind: "repo", object3D: far, element: label }];
    ix.refresh();
    label.click();
    expect(hooks.size).toBe(1);
    for (let i = 0; i < 60; i += 1) for (const h of [...hooks]) h(0.05);
    expect(hooks.size).toBe(0);
    expect(renderer.controls.target.x).toBeCloseTo(40);
    expect(renderer.camera.position.distanceTo(renderer.controls.target)).toBeCloseTo(20);

    renderer.camera.position.set(0, 0, 20);
    renderer.controls.target.set(0, 0, 0);
    expect(ix.select("far")).toBe(true);
    for (let i = 0; i < 60; i += 1) for (const h of [...hooks]) h(0.05);
    expect(renderer.controls.target.x).toBeCloseTo(40);
    expect(renderer.camera.position.distanceTo(renderer.controls.target)).toBeCloseTo(12);
    ix.dispose();
  });

  it("selects from the keyboard without moving an item already in view", () => {
    const { ix, onSelect, hooks, renderer } = setup({ reducedMotion: true });
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onSelect).toHaveBeenCalled();
    expect(hooks.size).toBe(0);
    expect(renderer.controls.target.length()).toBeCloseTo(0);
    expect(ix.select("missing")).toBe(false);
    ix.dispose();
  });
});
