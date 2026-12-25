import { describe, expect, it } from "vitest";
import {
  endOfMonthMs,
  monthKey,
  monthLabel,
  monthOf,
  monthRange,
  monthTime,
  parseMonthKey,
  snapMonth,
  timeOfMs,
} from "../../src/semantic/months.js";
import { buildTimeline } from "../../src/semantic/timeline.js";
import { builtHeight, stepBuild } from "../../src/worlds/zoning/growth-field.js";
import { moveMode } from "../../src/worlds/zoning/history.js";
import { layOrder } from "../../src/worlds/zoning/growth/infra.js";
import { newReposIn, shouldCelebrate } from "../../src/worlds/zoning/life/plan.js";

const atlas = {
  generatedAt: "2024-06-20T00:00:00Z",
  nodes: [
    { repoName: "old", createdAt: "2021-03-10T00:00:00Z", pushedAt: "2023-01-05T00:00:00Z" },
    { repoName: "mid", createdAt: "2022-11-02T00:00:00Z", pushedAt: "2024-06-01T00:00:00Z" },
  ],
};

describe("months as time values", () => {
  it("makes a whole year its December and reads keys both ways", () => {
    expect(monthTime(2021, 11)).toBe(2021);
    expect(monthOf(monthTime(2021, 2))).toEqual({ year: 2021, month: 2 });
    expect(monthKey(monthTime(2021, 2))).toBe("2021-03");
    expect(monthKey(2024)).toBe("2024-12");
    expect(parseMonthKey("2021-03")).toBe(monthTime(2021, 2));
    expect(parseMonthKey("2021-00")).toBeNull();
    expect(snapMonth(monthTime(2021, 2) + 0.01)).toBe(monthTime(2021, 2));
    expect(timeOfMs(Date.UTC(2021, 2, 10))).toBe(monthTime(2021, 2));
    expect(endOfMonthMs(2021)).toBe(Date.UTC(2022, 0, 1) - 1);
    expect(endOfMonthMs(monthTime(2024, 1))).toBe(Date.UTC(2024, 2, 1) - 1);
    expect(monthRange(monthTime(2021, 10), monthTime(2022, 1))).toEqual([2021 - 1 / 12, 2021, 2021 + 1 / 12, 2021 + 2 / 12].map((t) => +t.toFixed(6)));
    expect(monthLabel(monthTime(2021, 2), "en")).toMatch(/Mar.*2021/);
  });

  it("lists every month from the first start to the fetch, years stay the same", () => {
    const tl = buildTimeline(atlas, [], null, {});
    expect(tl.years).toEqual([2021, 2022, 2023, 2024]);
    expect(monthKey(tl.months[0])).toBe("2021-03");
    expect(monthKey(tl.months.at(-1))).toBe("2024-06");
    expect(tl.months.length).toBe(40);
    const old = tl.repos.get("old");
    // Not there the month before it was made, there in that month, full after the last push.
    expect(old.state(monthTime(2021, 1))).toBe("none");
    expect(old.state(monthTime(2021, 2))).not.toBe("none");
    expect(old.sizeAt(monthTime(2021, 2))).toBeLessThan(old.sizeAt(monthTime(2022, 2)));
    expect(old.sizeAt(monthTime(2023, 1))).toBe(1);
    // Whole years read as before.
    expect(old.sizeAt(2021)).toBeGreaterThan(0);
    expect(old.state(2020)).toBe("none");
  });
});

describe("building over time", () => {
  it("stands whole floors as a building rises, with a foundation slab first", () => {
    expect(builtHeight(0, 4, 1)).toBeCloseTo(0.04);
    expect(builtHeight(0.5, 4, 1)).toBe(2);
    expect(builtHeight(0.6, 4, 1)).toBeGreaterThanOrEqual(2);
    expect(builtHeight(0.6, 4, 1)).toBeLessThan(2.4);
    expect(builtHeight(1, 4, 1)).toBe(4);
  });

  it("builds at a steady pace and takes down a little faster", () => {
    expect(stepBuild(0, 1, 0.75, 1.5)).toBeCloseTo(0.5);
    expect(stepBuild(0.9, 1, 1, 1.5)).toBe(1);
    expect(stepBuild(1, 0, 0.5, 1.5)).toBeCloseTo(1 - (0.5 / 1.5) * 1.6);
    expect(stepBuild(0.3, 1, 0)).toBe(1);
  });

  it("grows on small steps, settles on a jump, snaps under reduced motion", () => {
    expect(moveMode(2021, 2021 + 1 / 12)).toBe("grow");
    expect(moveMode(2021, 2021 - 1 / 12)).toBe("grow");
    expect(moveMode(2021, 2024)).toBe("settle");
    expect(moveMode(2021, 2021 + 1 / 12, true)).toBe("snap");
    expect(moveMode(null, 2021)).toBe("snap");
  });

  it("lays new track from the start of each run", () => {
    expect(layOrder([5, 3, 4, 9], 10)).toEqual([3, 4, 5, 9]);
    expect(layOrder([0, 9, 1], 10)).toEqual([9, 0, 1]);
    expect(layOrder([], 10)).toEqual([]);
  });

  it("fires for repos made in the month Play reached", () => {
    const tl = buildTimeline(atlas, [], null, {});
    expect(newReposIn(tl, monthTime(2022, 10), 8, monthTime(2022, 9))).toEqual(["mid"]);
    expect(newReposIn(tl, monthTime(2022, 11), 8, monthTime(2022, 10))).toEqual([]);
    expect(shouldCelebrate(2021, 2021 + 1 / 12, false)).toBe(true);
    expect(shouldCelebrate(2021, 2021 + 3 / 12, false)).toBe(false);
  });
});
