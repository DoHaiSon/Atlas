import { describe, expect, it } from "vitest";
import { WORLD_IDS } from "../../src/worlds/contract.js";
import { parseAtlasHash, pickInitialSelection, rerollWorld } from "../../src/worlds/registry.js";

const SAMPLES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];

describe("World randomness and hash overrides", () => {
  it("picks every bundled sample and every world across 200 simulated cold loads", () => {
    let counter = 1000;
    const mockCrypto = {
      getRandomValues(arr) {
        counter = (counter * 1664525 + 1013904223) >>> 0;
        arr[0] = counter;
        return arr;
      },
    };

    const seenProfiles = new Set();
    const seenWorlds = new Set();
    for (let i = 0; i < 200; i += 1) {
      const sel = pickInitialSelection({
        samples: SAMPLES,
        lastProfile: null,
        hash: "",
        cryptoObj: mockCrypto,
      });
      seenProfiles.add(sel.profile);
      seenWorlds.add(sel.world);
      expect(sel.seed).toMatch(/^[0-9a-f]{8}$/);
    }

    for (const s of SAMPLES) expect(seenProfiles.has(s)).toBe(true);
    for (const w of WORLD_IDS) expect(seenWorlds.has(w)).toBe(true);
  });

  it("honours #profile, #world, and #seed hash overrides and rerollWorld", () => {
    const parsed = parseAtlasHash("#profile=karpathy&world=library&seed=1a2b3c");
    expect(parsed).toEqual({
      profile: "karpathy",
      world: "library",
      seed: "1a2b3c",
      compareA: null,
      compareB: null,
    });

    const sel = pickInitialSelection({
      samples: SAMPLES,
      lastProfile: "simonw",
      hash: "#profile=karpathy&world=library&seed=1a2b3c",
    });
    expect(sel.profile).toBe("karpathy");
    expect(sel.world).toBe("library");
    expect(sel.seed).toBe("1a2b3c");

    const rerolled = rerollWorld({ currentWorld: "library" });
    expect(WORLD_IDS).toContain(rerolled.world);
    expect(rerolled.seed).toMatch(/^[0-9a-f]{8}$/);
  });
});
