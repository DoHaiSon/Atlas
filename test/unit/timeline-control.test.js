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

  it("plays ten years of months in 60 to 90 seconds", () => {
    expect(playStepMs(121) * 120).toBeGreaterThanOrEqual(60000);
    expect(playStepMs(121) * 120).toBeLessThanOrEqual(90000);
    expect(playStepMs(2)).toBe(900);
    expect(playStepMs(2000)).toBe(120);
  });

  it("snaps a time to the nearest month on the list", () => {
    const months = [2021 - 1 / 12, 2021, 2021 + 1 / 12];
    expect(clampYear(months, 2021.02)).toBe(2021);
    expect(stepYear(months, 2021, 1)).toBe(2021 + 1 / 12);
    expect(stepYear(months, 2021, -5)).toBe(2021 - 1 / 12);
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

  it("labels months, steps a year with Page Up and speeds Play up", () => {
    vi.useFakeTimers();
    const months = Array.from({ length: 30 }, (_, i) => +((2020 * 12 + i - 11) / 12).toFixed(6));
    const control = createTimelineControl(document.body, {});
    control.setYears(months, { monthly: true });
    control.enable(true);
    expect(document.querySelector(".tl-year").textContent).toMatch(/Jun.*2022/);
    control.setYear(months[0]);
    document.querySelector(".tl-play").dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
    expect(control.year()).toBe(months[12]);
    document.querySelector(".tl-speed").click();
    expect(control.speed()).toBe(2);
    control.play();
    vi.advanceTimersByTime(Math.round(playStepMs(months.length) / 2) * 3);
    expect(control.year()).toBe(months[15]);
    control.dispose();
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
