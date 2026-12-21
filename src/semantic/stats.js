/**
 * Profile statistics and rank calculation ported from github-readme-stats and
 * github-stats-extended (MIT). Computes only what the active input mode can
 * afford and marks every metric with its source and completeness flag.
 */

const RANK_THRESHOLDS = [
  { level: "S+", maxPercentile: 1 },
  { level: "S", maxPercentile: 12.5 },
  { level: "A++", maxPercentile: 25 },
  { level: "A+", maxPercentile: 37.5 },
  { level: "A", maxPercentile: 50 },
  { level: "B+", maxPercentile: 62.5 },
  { level: "B", maxPercentile: 75 },
  { level: "C", maxPercentile: 100 },
];

/**
 * Exponential cumulative distribution function used by github-readme-stats.
 *
 * Parameters
 * ----------
 * x
 *     Observed count divided by median.
 *
 * Returns
 * -------
 * Value in [0, 1].
 */
function exponentialCdf(x) {
  return 1 - Math.pow(2, -x);
}

/**
 * Log-normal cumulative distribution function approximation.
 *
 * Parameters
 * ----------
 * x
 *     Observed count divided by median.
 *
 * Returns
 * -------
 * Value in [0, 1].
 */
function logNormalCdf(x) {
  return x / (1 + x);
}

/**
 * Compute developer rank percentile from full GitHub contribution metrics.
 *
 * Parameters
 * ----------
 * metrics
 *     Object with commits, prs, issues, reviews, stars, and followers.
 *
 * Returns
 * -------
 * Rank result with ``available``, ``level``, ``percentile``, and ``reason``.
 */
export function calculateRank(metrics) {
  const required = ["commits", "prs", "issues", "reviews", "stars", "followers"];
  const hasAll = required.every((k) => typeof metrics?.[k] === "number" && Number.isFinite(metrics[k]));
  if (!hasAll) {
    return {
      available: false,
      level: null,
      percentile: null,
      reason: "Rank needs full stats",
    };
  }

  const COMMITS_MEDIAN = 250;
  const COMMITS_WEIGHT = 2;
  const PRS_MEDIAN = 50;
  const PRS_WEIGHT = 3;
  const ISSUES_MEDIAN = 25;
  const ISSUES_WEIGHT = 1;
  const REVIEWS_MEDIAN = 2;
  const REVIEWS_WEIGHT = 1;
  const STARS_MEDIAN = 50;
  const STARS_WEIGHT = 4;
  const FOLLOWERS_MEDIAN = 10;
  const FOLLOWERS_WEIGHT = 1;

  const totalWeight =
    COMMITS_WEIGHT + PRS_WEIGHT + ISSUES_WEIGHT + REVIEWS_WEIGHT + STARS_WEIGHT + FOLLOWERS_WEIGHT;

  const weighted =
    COMMITS_WEIGHT * exponentialCdf(Math.max(0, metrics.commits) / COMMITS_MEDIAN) +
    PRS_WEIGHT * exponentialCdf(Math.max(0, metrics.prs) / PRS_MEDIAN) +
    ISSUES_WEIGHT * exponentialCdf(Math.max(0, metrics.issues) / ISSUES_MEDIAN) +
    REVIEWS_WEIGHT * exponentialCdf(Math.max(0, metrics.reviews) / REVIEWS_MEDIAN) +
    STARS_WEIGHT * logNormalCdf(Math.max(0, metrics.stars) / STARS_MEDIAN) +
    FOLLOWERS_WEIGHT * logNormalCdf(Math.max(0, metrics.followers) / FOLLOWERS_MEDIAN);

  const rank = 1 - weighted / totalWeight;
  const percentile = +(rank * 100).toFixed(2);
  const match = RANK_THRESHOLDS.find((t) => percentile <= t.maxPercentile) || RANK_THRESHOLDS[RANK_THRESHOLDS.length - 1];

  return {
    available: true,
    level: match.level,
    percentile,
    reason: null,
  };
}

/**
 * Wrap a stat value with its provenance source and completeness flag.
 *
 * Parameters
 * ----------
 * value
 *     Measured value or null when unavailable.
 * source
 *     Origin mode ("public", "search", "token", "export", or "unavailable").
 * complete
 *     Whether the value covers the full profile without sampling or gaps.
 *
 * Returns
 * -------
 * Tagged stat entry.
 */
function statField(value, source, complete) {
  return {
    value: value ?? null,
    source,
    complete: Boolean(complete),
  };
}

/**
 * Compute contribution streaks from a list of daily contribution entries.
 *
 * Parameters
 * ----------
 * days
 *     Array of ``{ date, count }`` objects sorted chronologically.
 *
 * Returns
 * -------
 * Object with ``currentStreak`` and ``longestStreak`` in days.
 */
export function computeStreaks(days) {
  if (!Array.isArray(days) || days.length === 0) {
    return { currentStreak: null, longestStreak: null };
  }
  let longest = 0;
  let running = 0;
  for (const day of days) {
    if ((day.count || 0) > 0) {
      running += 1;
      if (running > longest) longest = running;
    } else {
      running = 0;
    }
  }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if ((days[i].count || 0) > 0) current += 1;
    else if (i < days.length - 1) break;
  }
  return { currentStreak: current, longestStreak: longest };
}

/**
 * Build the complete ``ProfileStats`` object from available API or export inputs.
 *
 * Parameters
 * ----------
 * input
 *     Object containing ``user``, ``repos``, optional ``searchCounts``,
 *     optional ``graphqlStats``, optional ``languageBytes``, and ``source``.
 *
 * Returns
 * -------
 * Structured ``ProfileStats`` record.
 */
export function buildProfileStats({
  user = null,
  repos = [],
  searchCounts = null,
  graphqlStats = null,
  languageBytes = null,
  source = "public",
} = {}) {
  const totalStars = repos.reduce((acc, r) => acc + (Number(r.stargazersCount ?? r.stargazers_count) || 0), 0);
  const totalForks = repos.reduce((acc, r) => acc + (Number(r.forksCount ?? r.forks_count) || 0), 0);
  const openIssuesFromRepos = repos.reduce((acc, r) => acc + (Number(r.openIssuesCount ?? r.open_issues_count) || 0), 0);

  const followersVal = user && typeof user.followers === "number" ? user.followers : null;
  const publicReposVal = user && typeof user.public_repos === "number" ? user.public_repos : repos.length;
  const accountCreatedAt = user?.created_at || null;

  const hasGraphql = Boolean(graphqlStats);
  const commitsVal = hasGraphql
    ? graphqlStats.totalCommits
    : searchCounts && typeof searchCounts.commits === "number"
      ? searchCounts.commits
      : null;
  const commitsSource = hasGraphql ? source : commitsVal !== null ? "search" : "unavailable";
  const commitsComplete = hasGraphql;

  const prsVal = hasGraphql
    ? graphqlStats.totalPRs
    : searchCounts && typeof searchCounts.prs === "number"
      ? searchCounts.prs
      : null;
  const mergedPrsVal = hasGraphql
    ? graphqlStats.mergedPRs
    : searchCounts && typeof searchCounts.mergedPRs === "number"
      ? searchCounts.mergedPRs
      : null;
  const prsSource = hasGraphql ? source : prsVal !== null ? "search" : "unavailable";

  const issuesVal = hasGraphql
    ? graphqlStats.totalIssues
    : searchCounts && typeof searchCounts.issues === "number"
      ? searchCounts.issues
      : null;
  const issuesSource = hasGraphql ? source : issuesVal !== null ? "search" : "unavailable";

  const reviewsVal = hasGraphql && typeof graphqlStats.totalReviews === "number" ? graphqlStats.totalReviews : null;
  const reviewsSource = reviewsVal !== null ? source : "unavailable";

  const streaks = hasGraphql && Array.isArray(graphqlStats.calendarDays)
    ? computeStreaks(graphqlStats.calendarDays)
    : {
        currentStreak: hasGraphql && typeof graphqlStats.currentStreak === "number" ? graphqlStats.currentStreak : null,
        longestStreak: hasGraphql && typeof graphqlStats.longestStreak === "number" ? graphqlStats.longestStreak : null,
      };

  const contribsByYear = hasGraphql && graphqlStats.contributionsByYear
    ? graphqlStats.contributionsByYear
    : null;

  // Aggregate language bytes across repos, falling back to primary language counts
  const langTotals = new Map();
  let langSource = source;
  let langComplete = hasGraphql;

  if (languageBytes && Object.keys(languageBytes).length > 0) {
    for (const [lang, bytes] of Object.entries(languageBytes)) {
      langTotals.set(lang, (langTotals.get(lang) ?? 0) + Number(bytes || 0));
    }
    langComplete = hasGraphql || repos.length <= 15;
  } else {
    for (const repo of repos) {
      if (repo.languages && typeof repo.languages === "object") {
        for (const [lang, bytes] of Object.entries(repo.languages)) {
          langTotals.set(lang, (langTotals.get(lang) ?? 0) + Number(bytes || 0));
        }
      } else if (repo.language) {
        langTotals.set(repo.language, (langTotals.get(repo.language) ?? 0) + Math.max(1, Number(repo.sizeKB ?? repo.size ?? 1)));
        langComplete = false;
      }
    }
  }

  const totalLangBytes = Array.from(langTotals.values()).reduce((a, b) => a + b, 0);
  const topLanguages = Array.from(langTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, bytes]) => ({
      name,
      bytes,
      share: totalLangBytes > 0 ? +(bytes / totalLangBytes).toFixed(4) : 0,
    }));

  const rank = calculateRank({
    commits: commitsComplete ? commitsVal : null,
    prs: prsVal,
    issues: issuesVal,
    reviews: reviewsVal,
    stars: totalStars,
    followers: followersVal,
  });

  return {
    followers: statField(followersVal, followersVal !== null ? source : "unavailable", followersVal !== null),
    publicRepos: statField(publicReposVal, source, Boolean(user)),
    accountCreatedAt: statField(accountCreatedAt, accountCreatedAt ? source : "unavailable", Boolean(accountCreatedAt)),
    totalStars: statField(totalStars, source, true),
    totalForks: statField(totalForks, source, true),
    repoCount: statField(repos.length, source, true),
    totalPRs: statField(prsVal, prsSource, hasGraphql),
    mergedPRs: statField(mergedPrsVal, prsSource, hasGraphql),
    totalIssues: statField(issuesVal, issuesSource, hasGraphql),
    openIssues: statField(openIssuesFromRepos, source, true),
    totalCommits: statField(commitsVal, commitsSource, commitsComplete),
    totalReviews: statField(reviewsVal, reviewsSource, hasGraphql),
    currentStreak: statField(streaks.currentStreak, streaks.currentStreak !== null ? source : "unavailable", hasGraphql),
    longestStreak: statField(streaks.longestStreak, streaks.longestStreak !== null ? source : "unavailable", hasGraphql),
    contributionsByYear: statField(contribsByYear, contribsByYear ? source : "unavailable", hasGraphql),
    languages: statField(Object.fromEntries(langTotals), langSource, langComplete),
    topLanguages,
    rank,
  };
}
