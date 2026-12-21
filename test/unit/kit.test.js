import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WORLD_IDS, validateWorldModule } from "../../src/worlds/contract.js";
import { getBuilderMetrics } from "../../src/worlds/kit/builders.js";
import {
  applyOverrides,
  completeMission,
  generateMissions,
  getCompletedMissions,
  getJournal,
  moveRepoToCluster,
  renameCluster,
  resetRegroups,
  undoLastRegroup,
} from "../../src/worlds/kit/verbs.js";

const SAMPLE_ATLAS = JSON.parse(readFileSync("public/data/DoHaiSon.atlas.json", "utf8"));

describe("World contract, builders, and 5-verb logic", () => {
  it("exposes three world ids and validates WorldModule contract", () => {
    expect(WORLD_IDS).toEqual(["observatory", "library", "zoning"]);
    expect(validateWorldModule({ init() {}, dispose() {} }).ok).toBe(true);
    expect(validateWorldModule({ init() {} }).ok).toBe(false);
  });

  it("exposes consistent procedural builder metrics", () => {
    const metrics = getBuilderMetrics();
    expect(metrics.starShapes.length).toBe(5);
    expect(metrics.bookshelfDefaults.width).toBeGreaterThan(0);
    expect(metrics.buildingDefaults.width).toBeGreaterThan(0);
  });

  it("generates at least 3 missions per sample profile and writes a journal entry on completion", () => {
    const missions = generateMissions(SAMPLE_ATLAS);
    expect(missions.length).toBeGreaterThanOrEqual(3);

    const entry = completeMission(SAMPLE_ATLAS.username, missions[0].id, SAMPLE_ATLAS);
    expect(entry).toBeTruthy();
    expect(getCompletedMissions(SAMPLE_ATLAS.username)).toContain(missions[0].id);
    expect(getJournal(SAMPLE_ATLAS.username).some((j) => j.missionId === missions[0].id)).toBe(true);
  });

  it("supports regrouping, renaming, undo, and reset without mutating input atlas", () => {
    const user = "regroup-tester";
    resetRegroups(user);
    renameCluster(user, 0, "Custom Domain");
    moveRepoToCluster(user, SAMPLE_ATLAS.nodes[0].repoName, 1);

    const updated = applyOverrides({ ...SAMPLE_ATLAS, username: user });
    expect(updated.clusters.find((c) => c.id === 0)?.label).toBe("Custom Domain");
    expect(updated.nodes[0].clusterId).toBe(1);

    undoLastRegroup(user);
    const afterUndo = applyOverrides({ ...SAMPLE_ATLAS, username: user });
    expect(afterUndo.nodes[0].clusterId).toBe(SAMPLE_ATLAS.nodes[0].clusterId);

    resetRegroups(user);
    renameCluster(user, 0, "");
    const afterReset = applyOverrides({ ...SAMPLE_ATLAS, username: user });
    expect(afterReset.clusters.find((c) => c.id === 0)?.label).toBe(
      SAMPLE_ATLAS.clusters.find((c) => c.id === 0)?.label,
    );
  });
});
