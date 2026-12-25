// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  createSelectionModel,
  easeInOut,
  flyGoal,
  ignoreKey,
  inView,
  isClick,
  mixPoint,
  panGoal,
} from "../../src/worlds/kit/interaction-model.js";
import { REDUCED_MOTION_SCALE, SharedRenderer, motionDt } from "../../src/worlds/kit/renderer.js";
import { OPTIONAL_MODULE_METHODS } from "../../src/worlds/contract.js";
import { createWorldKit } from "../../src/worlds/kit/index.js";

const ITEMS = [
  { id: "a", kind: "area" },
  { id: "r1", kind: "repo" },
  { id: "r2", kind: "repo" },
];

function model() {
  const onHover = vi.fn();
  const onSelect = vi.fn();
  const onClose = vi.fn();
  const m = createSelectionModel({ getItems: () => ITEMS, onHover, onSelect, onClose });
  return { m, onHover, onSelect, onClose };
}

describe("selection model", () => {
  it("steps with arrows, wraps, opens with Enter and closes with Escape", () => {
    const { m, onHover, onSelect, onClose } = model();
    expect(m.handleKey("ArrowRight")).toBe(true);
    expect(onHover).toHaveBeenLastCalledWith(ITEMS[0], { fromKeyboard: true });
    m.handleKey("ArrowDown");
    m.handleKey("ArrowDown");
    m.handleKey("ArrowRight");
    expect(onHover).toHaveBeenLastCalledWith(ITEMS[0], { fromKeyboard: true });
    m.handleKey("ArrowLeft");
    expect(onHover).toHaveBeenLastCalledWith(ITEMS[2], { fromKeyboard: true });
    expect(m.handleKey("Enter")).toBe(true);
    expect(onSelect).toHaveBeenCalledWith(ITEMS[2], { local: true });
    expect(m.state.selectedId).toBe("r2");
    expect(m.handleKey("Escape")).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(m.handleKey("Escape")).toBe(false);
  });

  it("starts from the last item with ArrowLeft and ignores other keys", () => {
    const { m, onHover } = model();
    m.handleKey("ArrowUp");
    expect(onHover).toHaveBeenLastCalledWith(ITEMS[2], { fromKeyboard: true });
    expect(m.handleKey("x")).toBe(false);
  });

  it("continues from a clicked item and reports hover changes once", () => {
    const { m, onHover, onSelect } = model();
    expect(m.select("r1")).toBe(true);
    expect(onSelect).toHaveBeenCalledWith(ITEMS[1], undefined);
    m.handleKey("ArrowRight");
    expect(onHover).toHaveBeenLastCalledWith(ITEMS[2], { fromKeyboard: true });
    onHover.mockClear();
    m.hover("a");
    m.hover("a");
    m.hover("missing");
    expect(onHover.mock.calls).toEqual([[ITEMS[0]], [null]]);
    expect(m.select("missing")).toBe(false);
  });

  it("does nothing with no items, except Escape", () => {
    const m = createSelectionModel({ getItems: () => [] });
    expect(m.handleKey("ArrowRight")).toBe(false);
    expect(m.handleKey("Enter")).toBe(false);
  });
});

describe("pointer and keys", () => {
  it("tells a click from a drag", () => {
    expect(isClick({ x: 0, y: 0, time: 0 }, { x: 3, y: 2, time: 200 })).toBe(true);
    expect(isClick({ x: 0, y: 0, time: 0 }, { x: 30, y: 0, time: 200 })).toBe(false);
    expect(isClick({ x: 0, y: 0, time: 0 }, { x: 0, y: 0, time: 900 })).toBe(false);
    expect(isClick(null, { x: 0, y: 0, time: 0 })).toBe(false);
  });

  it("leaves typing, menus and panels alone", () => {
    const input = document.createElement("input");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const inner = document.createElement("span");
    dialog.appendChild(inner);
    const btn = document.createElement("button");
    const ev = (key, target, extra = {}) => ({ key, target, defaultPrevented: false, ...extra });
    expect(ignoreKey(ev("ArrowRight", input))).toBe(true);
    expect(ignoreKey(ev("ArrowRight", inner))).toBe(true);
    expect(ignoreKey(ev("Enter", btn))).toBe(true);
    expect(ignoreKey(ev("ArrowRight", btn))).toBe(false);
    expect(ignoreKey(ev("ArrowRight", document.body))).toBe(false);
    expect(ignoreKey(ev("ArrowRight", document.body, { ctrlKey: true }))).toBe(true);
  });
});

describe("camera fly-to", () => {
  it("keeps the view direction and the distance limits", () => {
    const goal = flyGoal({ x: 0, y: 10, z: 10 }, { x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 5 }, 100, { min: 4, max: 20 });
    expect(goal.target).toEqual({ x: 5, y: 0, z: 5 });
    const d = Math.hypot(goal.camera.x - 5, goal.camera.y, goal.camera.z - 5);
    expect(d).toBeCloseTo(20);
    expect(goal.camera.y).toBeCloseTo(goal.camera.z - 5);
    const same = flyGoal({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }, { x: 0, y: 0, z: 0 }, 1, { min: 4, max: 20 });
    expect(Math.hypot(same.camera.x, same.camera.y, same.camera.z)).toBeCloseTo(4);
  });

  it("slides sideways for a pick, keeping distance and height", () => {
    const goal = panGoal({ x: 0, y: 10, z: 10 }, { x: 0, y: 0, z: 0 }, { x: 30, y: 4, z: -6 });
    expect(goal).toEqual({ camera: { x: 30, y: 10, z: 4 }, target: { x: 30, y: 0, z: -6 } });
    expect(inView({ x: 0.2, y: -0.5, z: 0.9 })).toBe(true);
    expect(inView({ x: 0.95, y: 0, z: 0.9 })).toBe(false);
    expect(inView({ x: 0, y: 0, z: 1.2 })).toBe(false);
    expect(inView(null)).toBe(false);
  });

  it("eases and blends", () => {
    expect(easeInOut(-1)).toBe(0);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(2)).toBe(1);
    expect(mixPoint({ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 6 }, 0.5)).toEqual({ x: 1, y: 2, z: 3 });
  });
});

describe("reduced motion", () => {
  it("slows the worlds instead of stopping them", () => {
    expect(motionDt(0.016, false)).toBe(0.016);
    expect(motionDt(0.02, true)).toBeCloseTo(0.02 * REDUCED_MOTION_SCALE);
    expect(motionDt(0.02, true)).toBeGreaterThan(0);
  });

  it("passes a slowed dt and keeps rendering every frame", () => {
    const r = Object.create(SharedRenderer.prototype);
    const calls = [];
    let renders = 0;
    const hook = vi.fn();
    Object.assign(r, {
      paused: false,
      contextLost: false,
      fallback: false,
      reducedMotion: true,
      lastTimestamp: 1000,
      elapsed: 0,
      controls: null,
      frameHooks: new Set([hook]),
      renderCallback: (dt, elapsed) => calls.push([dt, elapsed]),
      renderOnce: () => { renders += 1; },
      animate: () => {},
    });
    globalThis.requestAnimationFrame = () => 1;
    r.tick(1020);
    r.tick(1040);
    expect(calls[0][0]).toBeCloseTo(0.02 * REDUCED_MOTION_SCALE);
    expect(calls[1][1]).toBeGreaterThan(calls[0][1]);
    expect(hook).toHaveBeenCalledWith(0.02);
    expect(renders).toBe(2);
    const remove = r.addFrameHook(() => {});
    expect(r.frameHooks.size).toBe(2);
    remove();
    expect(r.frameHooks.size).toBe(1);
  });
});

describe("kit hooks", () => {
  it("passes drag-to-regroup and selection details to the page", () => {
    const onRegroupRepo = vi.fn();
    const onSelectRepo = vi.fn();
    const kit = createWorldKit(null, { onRegroupRepo, onSelectRepo });
    kit.regroupRepo("cfp", 2);
    expect(onRegroupRepo).toHaveBeenCalledWith("cfp", 2);
    kit.selectRepo("cfp", { related: [{ repo: "filedrop", reasons: ["Shared topics"] }] });
    expect(onSelectRepo.mock.calls[0][1].related[0].repo).toBe("filedrop");
    kit.dispose();
  });
});

describe("contract", () => {
  it("lists the picking methods as optional", () => {
    for (const m of ["pickables", "onSelect", "onHover"]) expect(OPTIONAL_MODULE_METHODS).toContain(m);
  });
});
