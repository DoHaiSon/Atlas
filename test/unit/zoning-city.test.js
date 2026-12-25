// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  districtServices,
  districtStats,
  mainZone,
  rushAt,
  rushCount,
  scaleStep,
  viewColor,
  viewContext,
  viewLegend,
  viewValue,
  VIEW_IDS,
  VIEW_NEUTRAL,
  ZONE_COLORS,
  zoneOf,
} from "../../src/worlds/zoning/city/zones.js";
import { createViewTint, planServices, serviceSpots, viewEntries } from "../../src/worlds/zoning/city/index.js";
import { renderLegend, requestView, VIEW_CHOICES } from "../../src/ui/legend.js";

const node = (over = {}) => ({ repoName: "r", typeId: "library", language: "Python", stars: 0, openIssues: 0, pushedAt: "2026-12-01T00:00:00Z", createdAt: "2024-01-01T00:00:00Z", ...over });

describe("zones", () => {
  it("maps repo kinds to zones", () => {
    expect(zoneOf(node({ typeId: "library" }))).toBe("commercial");
    expect(zoneOf(node({ typeId: "cli-tool" }))).toBe("industrial");
    expect(zoneOf(node({ typeId: "paper-code" }))).toBe("residential");
    expect(zoneOf(node({ typeId: "dotfiles-config" }))).toBe("utilities");
    expect(zoneOf(node({ typeId: "fork-or-mirror" }))).toBeNull();
    expect(zoneOf(node({ typeId: "uncertain" }))).toBeNull();
  });

  it("finds a district's main zone only when it holds 40%", () => {
    expect(mainZone([node(), node(), node({ typeId: "cli-tool" })])).toBe("commercial");
    expect(mainZone([node(), node({ typeId: "cli-tool" }), node({ typeId: "paper-code" }), node({ typeId: "dataset" }), node({ typeId: "uncertain" })])).toBeNull();
    expect(mainZone([])).toBeNull();
  });
});

describe("info views", () => {
  const ctx = viewContext([node({ pushedAt: "2026-12-20T00:00:00Z" }), node({ pushedAt: "bad" })]);

  it("counts time from the profile's latest push", () => {
    expect(ctx.now).toBe(Date.parse("2026-12-20T00:00:00Z"));
    expect(viewContext([]).now).toBeNull();
    expect(viewValue(node({ pushedAt: "2026-12-10T00:00:00Z" }), "activity", ctx)).toBeCloseTo(10);
    expect(viewValue(node({ createdAt: "2024-12-20T00:00:00Z" }), "age", ctx)).toBeCloseTo(2, 1);
    expect(viewValue(node({ pushedAt: null }), "activity", ctx)).toBeNull();
  });

  it("puts values on discrete steps", () => {
    expect(scaleStep("stars", 0)).toBe(0);
    expect(scaleStep("stars", 5)).toBe(1);
    expect(scaleStep("stars", 5000)).toBe(4);
    expect(scaleStep("issues", 12)).toBe(3);
    expect(scaleStep("activity", 400)).toBe(3);
    expect(scaleStep("stars", null)).toBe(-1);
  });

  it("colours buildings per view, grey without data, nothing in the normal view", () => {
    expect(viewColor(node(), "none", ctx)).toBeNull();
    expect(viewColor(node(), "zones", ctx)).toBe(ZONE_COLORS.commercial);
    expect(viewColor(node({ typeId: "uncertain" }), "zones", ctx)).toBe(VIEW_NEUTRAL);
    expect(viewColor(node({ language: "Go" }), "language", ctx, (l) => (l === "Go" ? "#00add8" : "#000"))).toBe("#00add8");
    expect(viewColor(node({ language: null }), "language", ctx)).toBe(VIEW_NEUTRAL);
    expect(viewColor(node({ stars: undefined }), "stars", ctx)).toBe(VIEW_NEUTRAL);
    expect(viewColor(node({ openIssues: 0 }), "issues", ctx)).not.toBe(viewColor(node({ openIssues: 30 }), "issues", ctx));
  });

  it("gives a legend for every view but the normal one", () => {
    expect(viewLegend("none")).toEqual([]);
    for (const v of VIEW_IDS.filter((v) => v !== "none" && v !== "language")) {
      const rows = viewLegend(v);
      expect(rows.length).toBeGreaterThan(2);
      for (const r of rows) expect(r.key).toMatch(/^view\./);
    }
    const langs = viewLegend("language", [node({ language: "C" }), node({ language: "C" }), node({ language: "Go" })], () => "#123456");
    expect(langs.map((r) => r.text)).toEqual(["C", "Go"]);
  });

  it("paints one texel per building slot and clears", () => {
    const tint = createViewTint(4);
    const placements = [{ node: node({ openIssues: 20 }), growSlot: 1, shutterSlot: 2 }, { node: node(), growSlot: 3, shutterSlot: 0 }];
    tint.paint(viewEntries("issues", placements, () => "#000"));
    const px = tint.texture.image.data;
    expect(px[1 * 4 + 3]).toBeGreaterThan(0);
    expect(px[2 * 4 + 3]).toBeGreaterThan(0);
    expect(px[3 * 4 + 3]).toBeGreaterThan(0);
    expect(px[0 * 4 + 3]).toBe(0);
    expect(px[1 * 4]).toBeGreaterThan(px[3 * 4]);
    tint.paint(viewEntries("none", placements, () => "#000"));
    expect(px[1 * 4 + 3]).toBe(0);
    tint.dispose();
  });

  it("chains onto a material's growth patch without dropping it", () => {
    const tint = createViewTint(4);
    let grew = false;
    const mat = { userData: {}, onBeforeCompile: (s) => { grew = true; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aGrow;"); }, customProgramCacheKey: () => "grow" };
    tint.patch(mat);
    const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
    mat.onBeforeCompile(shader);
    expect(grew).toBe(true);
    expect(shader.vertexShader.match(/attribute vec2 aGrow;/g)).toHaveLength(1);
    expect(shader.fragmentShader).toContain("vViewTint");
    expect(mat.customProgramCacheKey()).toBe("grow-view1");
    tint.patch(mat);
    expect(mat.customProgramCacheKey()).toBe("grow-view1");
  });
});

describe("services", () => {
  it("earns each service only from the data", () => {
    expect(districtServices([node({ stars: 25, typeId: "uncertain" })])).toEqual(["park"]);
    expect(districtServices([node({ typeId: "paper-code" }), node({ typeId: "book-or-notes" }), node()])).toEqual(["school"]);
    expect(districtServices([node({ typeId: "ci-action" })])).toEqual(["tower"]);
    expect(districtServices([node({ typeId: "cli-tool" }), node({ typeId: "web-app" }), node({ typeId: "api-backend" })])).toEqual(["depot"]);
    expect(districtServices([node({ stars: 3 }), node({ typeId: "paper-code" })])).toEqual([]);
    expect(districtServices([])).toEqual([]);
  });

  it("stands services outside the pad on a free side", () => {
    const d = { x: 0, z: 0, padWidth: 10, padDepth: 8 };
    const spots = serviceSpots(d, 2, () => false);
    expect(spots).toHaveLength(2);
    for (const s of spots) expect(Math.abs(s.z)).toBeGreaterThan(4);
    const westOnly = serviceSpots(d, 1, (x, z) => !(x < -5));
    expect(westOnly[0].x).toBeLessThan(-5);
    expect(serviceSpots(d, 1, () => true)).toEqual([]);
    expect(serviceSpots(d, 0, () => false)).toEqual([]);
  });

  it("plans services per district without overlap, skipping the outskirts", () => {
    const b = (n) => ({ node: n });
    const districts = [
      { id: 0, x: 0, z: 0, padWidth: 10, padDepth: 10, buildings: [b(node({ stars: 30 })), b(node({ typeId: "ci-action" }))] },
      { id: -1, x: 30, z: 0, padWidth: 10, padDepth: 10, buildings: [b(node({ stars: 30 }))] },
    ];
    const items = planServices(districts, () => false);
    expect(items.map((i) => i.kind)).toEqual(["park", "tower"]);
    expect(Math.hypot(items[0].x - items[1].x, items[0].z - items[1].z)).toBeGreaterThan(2.8);
  });
});

describe("rush hours", () => {
  it("is busiest at dawn and dusk, quiet at night", () => {
    expect(rushAt(0.23)).toBeGreaterThan(1.5);
    expect(rushAt(0.77)).toBeGreaterThan(1.5);
    expect(rushAt(0)).toBeCloseTo(1, 1);
    expect(rushAt(0.5)).toBeLessThan(0.5);
    expect(rushAt(1.23)).toBeCloseTo(rushAt(0.23));
  });

  it("keeps a road's cars within its lanes and never empties a busy road", () => {
    expect(rushCount(2, 1.6, 3)).toBe(3);
    expect(rushCount(2, 0.4, 3)).toBe(1);
    expect(rushCount(0, 1.6, 3)).toBe(0);
    expect(rushCount(3, 1, 3)).toBe(3);
  });
});

describe("district panel numbers", () => {
  it("sums stars, issues and this year's activity", () => {
    const ctx = viewContext([node({ pushedAt: "2026-12-20T00:00:00Z" })]);
    const s = districtStats([node({ stars: 4, openIssues: 1, language: "C" }), node({ stars: 6, pushedAt: "2020-01-01T00:00:00Z", language: "C" }), node({ language: "Go", typeId: "cli-tool" })], ctx);
    expect(s).toMatchObject({ repos: 3, stars: 10, issues: 1, active: 2, languages: ["C", "Go"] });
    expect(s.zones).toEqual({ commercial: 2, industrial: 1 });
  });
});

describe("legend views", () => {
  it("offers the same views as the city and asks the city for rows", () => {
    expect([...VIEW_CHOICES]).toEqual([...VIEW_IDS]);
    const seen = [];
    const onView = (ev) => {
      seen.push(ev.detail.view);
      ev.detail.rows = [{ color: "#f00", text: "Red" }];
    };
    document.addEventListener("atlas:view", onView);
    expect(requestView(document, "stars")).toEqual([{ color: "#f00", text: "Red" }]);
    expect(requestView(document, "nope")).toEqual([{ color: "#f00", text: "Red" }]);
    expect(seen).toEqual(["stars", "none"]);
    const body = document.createElement("div");
    renderLegend(body);
    const chips = body.querySelectorAll(".view-chip");
    expect(chips).toHaveLength(VIEW_CHOICES.length);
    chips[3].click();
    expect(seen.at(-1)).toBe("stars");
    expect(chips[3].getAttribute("aria-checked")).toBe("true");
    expect(body.querySelectorAll(".view-key li")).toHaveLength(1);
    chips[0].click();
    document.removeEventListener("atlas:view", onView);
  });
});
