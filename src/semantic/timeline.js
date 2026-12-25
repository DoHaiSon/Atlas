/**
 * Per-repo timeline: when each repo started, when it was last pushed, how much
 * of it existed in a given year and whether it was active, slowing or dormant.
 *
 * Only uses what the input mode really carries. Public mode has createdAt,
 * pushedAt and size; token and file mode add commit totals and the last year
 * of commits. Per-year activity is never in the data, so growth between the
 * first and last year is a straight line and the repo is marked estimated.
 */
import { ACTIVE_DAYS, SLOWING_DAYS, buildAnswers } from "./answers.js";
import { endOfMonthMs, monthRange, timeOfMs } from "./months.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;

function toMs(value) {
  if (!value) return NaN;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function yearOf(ms) {
  return new Date(ms).getUTCFullYear();
}

function finiteOrNull(value) {
  return Number.isFinite(value) ? value : null;
}

/**
 * Activity state for days since the last push, same cut-offs as the answers.
 *
 * Parameters
 * ----------
 * days
 *     Days since the last push.
 *
 * Returns
 * -------
 * state
 *     "active", "slowing" or "dormant".
 */
export function stateForDays(days) {
  if (days <= ACTIVE_DAYS) return "active";
  if (days <= SLOWING_DAYS) return "slowing";
  return "dormant";
}

/**
 * Read contributions per year from AtlasData stats or raw GraphQL stats.
 *
 * Parameters
 * ----------
 * stats
 *     atlas.stats (fields wrapped as { value, source }) or normalized stats.
 *
 * Returns
 * -------
 * byYear
 *     Object year -> count, or null when the mode has no contribution data.
 */
function contributionsByYear(stats) {
  const field = stats?.contributionsByYear;
  if (!field) return null;
  const value = field && typeof field === "object" && "value" in field ? field.value : field;
  if (!value || typeof value !== "object") return null;
  if (field.source === "unavailable") return null;
  const out = {};
  for (const [year, count] of Object.entries(value)) {
    if (Number.isFinite(Number(count))) out[year] = Number(count);
  }
  return Object.keys(out).length > 0 ? out : null;
}

function buildRepoTimeline(node, raw, referenceMs) {
  const createdMs = toMs(raw?.createdAt ?? raw?.created_at ?? node.createdAt);
  const pushMs = toMs(raw?.pushedAt ?? raw?.pushed_at ?? node.pushedAt);
  const hasCreated = Number.isFinite(createdMs);
  const hasPush = Number.isFinite(pushMs);
  const lastMs = hasPush ? Math.min(pushMs, referenceMs) : NaN;
  const firstMs = hasCreated ? Math.min(createdMs, Number.isFinite(lastMs) ? lastMs : createdMs) : NaN;

  const activeFrom = Number.isFinite(firstMs) ? yearOf(firstMs) : Number.isFinite(lastMs) ? yearOf(lastMs) : null;
  const activeTo = Number.isFinite(lastMs) ? yearOf(lastMs) : activeFrom;

  const commitCount = finiteOrNull(raw?.commitCount ?? node.commitCount);
  const viewerCommits = finiteOrNull(raw?.viewerCommits ?? node.viewerCommits);

  // Share of the repo's commits that came in the last year, when both are known.
  let lastYearShare = null;
  if (commitCount !== null && commitCount > 0 && viewerCommits !== null) {
    lastYearShare = Math.min(1, viewerCommits / commitCount);
  }

  // A repo born and last pushed in the same year needs no guess at year level.
  const sameYear = activeFrom !== null && activeFrom === activeTo;
  const estimated = !hasCreated || !hasPush || !sameYear;

  // Growth anchors (time, share of final size). Straight lines between them.
  const anchors = [];
  if (Number.isFinite(firstMs) && Number.isFinite(lastMs)) {
    anchors.push([firstMs, 0]);
    // GitHub counts "last year" commits back from the time of the fetch.
    const windowStart = referenceMs - YEAR_MS;
    if (lastYearShare !== null && windowStart > firstMs && windowStart < lastMs) {
      anchors.push([windowStart, 1 - lastYearShare]);
    }
    anchors.push([lastMs, 1]);
  }

  // Start of the repo on the timeline: its creation, or January of its first push year.
  const startMs = Number.isFinite(firstMs) ? firstMs : activeFrom !== null ? Date.UTC(activeFrom, 0, 1) : NaN;

  // A time value is a year (December) or a month (months.js); the point is the end of it.
  function sizeAt(time) {
    if (activeFrom === null) return 0;
    const t = endOfMonthMs(time);
    if (t < startMs) return 0;
    if (!Number.isFinite(lastMs) || t >= lastMs || anchors.length < 2) return 1;
    for (let i = 1; i < anchors.length; i += 1) {
      const [t0, v0] = anchors[i - 1];
      const [t1, v1] = anchors[i];
      if (t <= t1) {
        const f = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 1;
        return +(v0 + (v1 - v0) * f).toFixed(4);
      }
    }
    return 1;
  }

  function state(time) {
    if (activeFrom === null || endOfMonthMs(time) < startMs) return "none";
    if (!Number.isFinite(lastMs)) return "none";
    const pointMs = Math.min(endOfMonthMs(time), referenceMs);
    if (pointMs < lastMs) return "active";
    return stateForDays((pointMs - lastMs) / DAY_MS);
  }

  return {
    name: node.repoName,
    created: hasCreated ? new Date(createdMs).toISOString() : null,
    lastPush: hasPush ? new Date(pushMs).toISOString() : null,
    activeFrom,
    activeTo,
    startMonth: Number.isFinite(startMs) ? timeOfMs(startMs) : null,
    commitCount,
    lastYearCommits: viewerCommits,
    estimated,
    sizeAt,
    state,
  };
}

/**
 * Build the per-repo timeline of a profile.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData from buildAtlasFromRaw or a bundled sample.
 * rawRepos
 *     Optional raw repo records (adds createdAt, commitCount, viewerCommits).
 * stats
 *     Optional stats; defaults to atlas.stats.
 * options
 *     Optional { referenceDate, answers }. referenceDate defaults to
 *     atlas.generatedAt so the result never depends on the clock.
 *
 * Returns
 * -------
 * timeline
 *     { years, months, repos: Map name -> repo timeline, areasByYear, contributionsByYear,
 *     referenceDate, estimated }. months are time values (months.js); every
 *     repo's sizeAt(t) and state(t) take a year or a month.
 */
export function buildTimeline(atlas, rawRepos = [], stats = null, options = {}) {
  const referenceMs = toMs(options.referenceDate ?? atlas?.generatedAt);
  if (!Number.isFinite(referenceMs)) throw new Error("buildTimeline needs a referenceDate");
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const rawByName = new Map((rawRepos ?? []).map((r) => [r.name, r]));
  const answers = options.answers ?? buildAnswers(atlas, { repos: rawRepos ?? [], referenceDate: options.referenceDate });

  const repos = new Map();
  for (const node of [...nodes].sort((a, b) => (a.repoName < b.repoName ? -1 : a.repoName > b.repoName ? 1 : 0))) {
    repos.set(node.repoName, buildRepoTimeline(node, rawByName.get(node.repoName), referenceMs));
  }

  const lastYear = yearOf(referenceMs);
  const starts = [...repos.values()].map((r) => r.activeFrom).filter((y) => y !== null);
  const firstYear = starts.length > 0 ? Math.min(...starts, lastYear) : lastYear;
  const years = [];
  for (let y = firstYear; y <= lastYear; y += 1) years.push(y);
  // Months from the first repo's start to the reference month; years stay as a coarse view.
  const lastMonth = timeOfMs(referenceMs);
  const startMonths = [...repos.values()].map((r) => r.startMonth).filter((m) => m !== null);
  const months = monthRange(startMonths.length > 0 ? Math.min(...startMonths, lastMonth) : lastMonth, lastMonth);

  const areaOf = new Map();
  for (const area of answers.areas ?? []) {
    for (const name of area.repos ?? []) areaOf.set(name, area);
  }

  const areasByYear = years.map((year) => {
    const rows = new Map();
    for (const [name, repo] of repos) {
      const st = repo.state(year);
      if (st === "none") continue;
      const area = areaOf.get(name);
      const id = area ? area.id : null;
      if (!rows.has(id)) {
        rows.set(id, { id, name: area?.name ?? null, repos: 0, active: 0, slowing: 0, dormant: 0 });
      }
      const row = rows.get(id);
      row.repos += 1;
      row[st] += 1;
    }
    return { year, areas: [...rows.values()].sort((a, b) => b.repos - a.repos || String(a.id).localeCompare(String(b.id))) };
  });

  return {
    referenceDate: new Date(referenceMs).toISOString(),
    years,
    months,
    repos,
    areasByYear,
    contributionsByYear: contributionsByYear(stats ?? atlas?.stats),
    estimated: [...repos.values()].some((r) => r.estimated),
  };
}
