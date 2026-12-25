import { describe, expect, it } from "vitest";
import { formatAtlasHash, parseAtlasHash, pickInitialSelection } from "../../src/worlds/registry.js";

const SAMPLES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];

describe("Profile choice and view links", () => {
  it("picks every bundled sample across 200 simulated cold loads", () => {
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
    for (let i = 0; i < 200; i += 1) {
      const sel = pickInitialSelection({ samples: SAMPLES, lastProfile: null, hash: "", cryptoObj: mockCrypto });
      seenProfiles.add(sel.profile);
      expect(sel).not.toHaveProperty("seed");
      expect(sel).not.toHaveProperty("world");
    }

    for (const s of SAMPLES) expect(seenProfiles.has(s)).toBe(true);
  });

  it("reads profile, year and repo from an old link, ignoring its world and seed", () => {
    const parsed = parseAtlasHash("#profile=karpathy&world=library&seed=1a2b3c&y=2021&repo=nanoGPT");
    expect(parsed).toEqual({
      profile: "karpathy",
      year: 2021,
      repo: "nanoGPT",
      area: null,
      compareA: null,
      compareB: null,
    });

    const sel = pickInitialSelection({ samples: SAMPLES, lastProfile: "simonw", hash: "#profile=karpathy&world=library&seed=1a2b3c" });
    expect(sel.profile).toBe("karpathy");
    expect(sel).not.toHaveProperty("world");
    expect(sel).not.toHaveProperty("seed");
  });

  it("writes the view with no world or seed, and an area only when no repo is open", () => {
    expect(formatAtlasHash({ profile: "DoHaiSon", world: "zoning", year: 2024, repo: "cfp", area: "x" }))
      .toBe("#profile=DoHaiSon&m=2024-12&repo=cfp");
    // Months: m=YYYY-MM reads back to the same time; it wins over an old y.
    const march = parseAtlasHash("#profile=DoHaiSon&m=2021-03&y=2019").year;
    expect(formatAtlasHash({ year: march })).toBe("#m=2021-03");
    expect(parseAtlasHash("#m=2021-13").year).toBeNull();
    expect(formatAtlasHash({ profile: "DoHaiSon", area: "wireless-signals" }))
      .toBe("#profile=DoHaiSon&area=wireless-signals");
    expect(parseAtlasHash("#area=wireless-signals&y=abc")).toMatchObject({ area: "wireless-signals", year: null });
    expect(formatAtlasHash({ seed: "1a2b" })).toBe("");
  });
});
