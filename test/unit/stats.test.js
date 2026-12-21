import { describe, expect, it } from "vitest";
import { buildProfileStats, calculateRank, computeStreaks } from "../../src/semantic/stats.js";

describe("ProfileStats and rank calculation", () => {
  it("computes rank when all six metrics are present and hides rank when partial", () => {
    const full = calculateRank({
      commits: 600,
      prs: 120,
      issues: 60,
      reviews: 15,
      stars: 240,
      followers: 80,
    });
    expect(full.available).toBe(true);
    expect(["S+", "S", "A++", "A+", "A", "B+", "B", "C"]).toContain(full.level);
    expect(full.percentile).toBeGreaterThanOrEqual(0);

    const partial = calculateRank({
      commits: null,
      prs: 10,
      issues: 5,
      reviews: null,
      stars: 20,
      followers: 4,
    });
    expect(partial.available).toBe(false);
    expect(partial.level).toBeNull();
    expect(partial.reason).toBe("Rank needs full stats");
  });

  it("computes streaks from chronological contribution days", () => {
    const res = computeStreaks([
      { date: "2026-12-18", count: 2 },
      { date: "2026-12-19", count: 3 },
      { date: "2026-12-20", count: 0 },
      { date: "2026-12-21", count: 4 },
    ]);
    expect(res.longestStreak).toBe(2);
    expect(res.currentStreak).toBe(1);
  });

  it("tags public stats as partial and token/export stats as complete", () => {
    const repos = [
      {
        name: "alpha",
        language: "JavaScript",
        stargazersCount: 12,
        forksCount: 3,
        openIssuesCount: 1,
        languages: { JavaScript: 5000, CSS: 1000 },
      },
    ];
    const user = { followers: 10, public_repos: 1, created_at: "2020-01-01T00:00:00Z" };

    const pub = buildProfileStats({
      user,
      repos,
      searchCounts: { prs: 5, mergedPRs: 3, issues: 2, commits: 40 },
      source: "public",
    });
    expect(pub.totalStars.value).toBe(12);
    expect(pub.totalStars.complete).toBe(true);
    expect(pub.totalCommits.source).toBe("search");
    expect(pub.totalCommits.complete).toBe(false);
    expect(pub.totalReviews.source).toBe("unavailable");
    expect(pub.rank.available).toBe(false);
    expect(pub.topLanguages[0].name).toBe("JavaScript");

    const full = buildProfileStats({
      user,
      repos,
      graphqlStats: {
        totalCommits: 400,
        totalPRs: 50,
        mergedPRs: 40,
        totalIssues: 20,
        totalReviews: 8,
        calendarDays: [{ date: "2026-12-21", count: 5 }],
        contributionsByYear: { "2026": 400 },
      },
      source: "token",
    });
    expect(full.totalCommits.complete).toBe(true);
    expect(full.totalCommits.source).toBe("token");
    expect(full.rank.available).toBe(true);
  });
});
