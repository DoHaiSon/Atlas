import { describe, expect, it } from "vitest";
import { WORLD_IDS } from "../../src/worlds/contract.js";
import { formatAtlasHash, parseAtlasHash, pickInitialSelection } from "../../src/worlds/registry.js";

const SAMPLES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];

describe("World choice and view links", () => {
  it("picks every bundled sample and every world across 200 simulated cold loads", () => {
    let counter = 1000;
    const mockCrypto = {
      getRandomValues(arr) {
        // xorshift32: low bits vary, unlike a plain LCG
        counter ^= counter << 13;
        counter ^= counter >>> 17;
        counter ^= counter << 5;
        arr[0] = counter >>> 0;
        return arr;
      },
    };

    const seenProfiles = new Set();
    const seenWorlds = new Set();
    for (let i = 0; i < 200; i += 1) {
      const sel = pickInitialSelection({ samples: SAMPLES, lastProfile: null, hash: "", cryptoObj: mockCrypto });
      seenProfiles.add(sel.profile);
      seenWorlds.add(sel.world);
      expect(sel).not.toHaveProperty("seed");
    }

    for (const s of SAMPLES) expect(seenProfiles.has(s)).toBe(true);
    for (const w of WORLD_IDS) expect(seenWorlds.has(w)).toBe(true);
  });

  it("reads profile, world, year and repo, and ignores an old seed", () => {
    const parsed = parseAtlasHash("#profile=karpathy&world=library&seed=1a2b3c&y=2021&repo=nanoGPT");
    expect(parsed).toEqual({
      profile: "karpathy",
      world: "library",
      year: 2021,
      repo: "nanoGPT",
      area: null,
      compareA: null,
      compareB: null,
    });

    const sel = pickInitialSelection({ samples: SAMPLES, lastProfile: "simonw", hash: "#profile=karpathy&world=library&seed=1a2b3c" });
    expect(sel.profile).toBe("karpathy");
    expect(sel.world).toBe("library");
    expect(sel).not.toHaveProperty("seed");
  });

  it("writes the view with no seed, and an area only when no repo is open", () => {
    expect(formatAtlasHash({ profile: "DoHaiSon", world: "zoning", year: 2024, repo: "cfp", area: "x" }))
      .toBe("#profile=DoHaiSon&world=zoning&y=2024&repo=cfp");
    expect(formatAtlasHash({ profile: "DoHaiSon", world: "zoning", area: "wireless-signals" }))
      .toBe("#profile=DoHaiSon&world=zoning&area=wireless-signals");
    expect(parseAtlasHash("#area=wireless-signals&y=abc")).toMatchObject({ area: "wireless-signals", year: null });
    expect(formatAtlasHash({ seed: "1a2b" })).toBe("");
  });
});
