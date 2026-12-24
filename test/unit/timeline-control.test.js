// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clampYear,
  createTimelineControl,
  playStepMs,
  stepYear,
} from "../../src/ui/timeline.js";

const YEARS = [2019, 2020, 2021, 2022];

describe("timeline helpers", () => {
  it("keeps years on the timeline and steps by one", () => {
    expect(clampYear(YEARS, null)).toBe(2022);
    expect(clampYear(YEARS, 1990)).toBe(2019);
    expect(clampYear(YEARS, "2020")).toBe(2020);
    expect(clampYear([], 2020)).toBeNull();
    expect(stepYear(YEARS, 2022, 1)).toBe(2022);
    expect(stepYear(YEARS, 2020, -1)).toBe(2019);
  });

  it("plays a whole history in about 12 seconds", () => {
    expect(playStepMs(16) * 15).toBeGreaterThanOrEqual(10000);
    expect(playStepMs(16) * 15).toBeLessThanOrEqual(15000);
    expect(playStepMs(2)).toBe(2500);
    expect(playStepMs(100)).toBe(450);
  });
});

describe("timeline control", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("shows only when enabled, toggles with T and plays with Space to the last year", () => {
    vi.useFakeTimers();
    const picks = [];
    const control = createTimelineControl(document.body, { onChange: (y) => picks.push(y) });
    control.setYears(YEARS, { estimated: true });
    expect(control.isOpen()).toBe(false);
    control.enable(true);
    expect(control.isOpen()).toBe(true);
    expect(control.year()).toBe(2022);
    expect(document.querySelector(".tl-note").hidden).toBe(false);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "t" }));
    expect(control.isOpen()).toBe(false);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "T" }));
    expect(control.isOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
    expect(control.isPlaying()).toBe(true);
    expect(control.year()).toBe(2019);
    vi.advanceTimersByTime(playStepMs(YEARS.length) * 3);
    expect(control.year()).toBe(2022);
    expect(control.isPlaying()).toBe(false);
    expect(picks).toEqual([2019, 2020, 2021, 2022]);

    control.setYear(2020);
    expect(picks.at(-1)).toBe(2022);
    expect(document.querySelector(".tl-year").textContent).toBe("2020");
    control.enable(false);
    expect(control.isOpen()).toBe(false);
    control.dispose();
    expect(document.querySelector(".tl")).toBeNull();
  });

  it("steps a year with the arrow keys inside the control without reaching the page", () => {
    const control = createTimelineControl(document.body, {});
    control.setYears(YEARS);
    control.enable(true);
    const outside = vi.fn();
    window.addEventListener("keydown", outside);
    document.querySelector(".tl-play").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(control.year()).toBe(2021);
    expect(outside).not.toHaveBeenCalled();
    window.removeEventListener("keydown", outside);
    control.dispose();
  });
});
