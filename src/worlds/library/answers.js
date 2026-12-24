/**
 * Library world: which repo gets which look, read from the five answers.
 * Plain module, no three.js, so the rules are unit-tested on their own.
 */

import { buildRepoHints } from "../kit/answer-hints.js";

export const MAX_OPEN_BOOKS = 5;
const MAX_PLAQUE_CHARS = 24;

/**
 * Check that a set of answers describes the same repos as an atlas.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData input object.
 * answers
 *     buildAnswers() result, or null.
 *
 * Returns
 * -------
 * fits
 *     True when every repo the areas name is in the atlas and the areas cover
 *     every atlas repo, so the answers belong to this profile.
 */
export function answersFitAtlas(atlas, answers) {
  const areas = answers?.areas;
  if (!Array.isArray(areas) || areas.length === 0) return false;
  const names = new Set((atlas?.nodes ?? []).map((n) => n?.repoName).filter(Boolean));
  if (names.size === 0) return false;
  const covered = new Set();
  for (const area of areas) {
    for (const repo of area.repos ?? []) {
      if (!names.has(repo)) return false;
      covered.add(repo);
    }
  }
  return covered.size === names.size;
}

/**
 * Shorten a plaque title to fit the shelf plaque.
 *
 * Parameters
 * ----------
 * name
 *     Plain area name.
 *
 * Returns
 * -------
 * title
 *     Name cut with an ellipsis when too long.
 */
export function plaqueTitle(name) {
  const text = String(name ?? "").trim();
  return text.length > MAX_PLAQUE_CHARS ? `${text.slice(0, MAX_PLAQUE_CHARS - 1)}…` : text;
}

/**
 * Decide the shelves, the open books on the reading tables and the unsorted
 * pile for one atlas.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData input object.
 * answers
 *     buildAnswers() result, or null. Used only when answersFitAtlas holds.
 *
 * Returns
 * -------
 * plan
 *     { usesAnswers, shelves, openBooks, unsorted, hints } where shelves is
 *     [{ areaId, title, repoNames, isDormant }] (isDormant only without
 *     answers, from the cluster), openBooks the start-here repo names in
 *     pick order (at most MAX_OPEN_BOOKS), unsorted the repos for the desk
 *     pile (only without answers) and hints the buildRepoHints map.
 */
export function planShelves(atlas, answers) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const names = new Set(nodes.map((n) => n?.repoName).filter(Boolean));

  if (answersFitAtlas(atlas, answers)) {
    const hints = buildRepoHints(answers);
    const openBooks = [];
    for (const pick of answers.startHere ?? []) {
      if (openBooks.length >= MAX_OPEN_BOOKS) break;
      if (names.has(pick.repo) && !openBooks.includes(pick.repo)) openBooks.push(pick.repo);
    }
    const onTable = new Set(openBooks);
    const shelves = [];
    for (const area of answers.areas) {
      const repoNames = (area.repos ?? []).filter((r) => !onTable.has(r));
      if (repoNames.length === 0) continue;
      shelves.push({ areaId: area.id, title: plaqueTitle(area.name), repoNames, isDormant: false });
    }
    return { usesAnswers: true, shelves, openBooks, unsorted: [], hints };
  }

  const unsortedSet = new Set(nodes.filter((n) => n?.isUncertain).map((n) => n.repoName));
  const assigned = new Set();
  const shelves = [];
  for (const cluster of atlas?.clusters ?? []) {
    if (cluster?.isUncertain) {
      for (const name of cluster.repoNames ?? []) if (names.has(name)) unsortedSet.add(name);
      continue;
    }
    const repoNames = (cluster?.repoNames ?? []).filter(
      (n) => names.has(n) && !unsortedSet.has(n) && !assigned.has(n),
    );
    if (repoNames.length === 0) continue;
    repoNames.forEach((n) => assigned.add(n));
    shelves.push({ areaId: null, title: "", repoNames, isDormant: Boolean(cluster.isDormant) });
  }
  const leftovers = [...names].filter((n) => !unsortedSet.has(n) && !assigned.has(n));
  if (leftovers.length > 0) {
    if (shelves.length > 0) shelves[0].repoNames.push(...leftovers);
    else shelves.push({ areaId: null, title: "", repoNames: leftovers, isDormant: false });
  }
  shelves.forEach((s, i) => {
    s.title = `Shelf ${i + 1}`;
  });
  return { usesAnswers: false, shelves, openBooks: [], unsorted: [...unsortedSet], hints: new Map() };
}

/**
 * How a spine looks for one activity state.
 *
 * Parameters
 * ----------
 * activity
 *     "active", "slowing", "dormant" or null.
 *
 * Returns
 * -------
 * look
 *     { saturation, lightness, faded, dust } where saturation and lightness
 *     are HSL offsets on the language colour, faded means a grey, dusty spine.
 */
export function spineLook(activity) {
  switch (activity) {
    case "active":
      return { saturation: 0.12, lightness: 0.08, faded: false, dust: false };
    case "dormant":
      return { saturation: 0, lightness: 0, faded: true, dust: true };
    default:
      return { saturation: 0, lightness: 0, faded: false, dust: false };
  }
}

/**
 * Whether a dormant book carries a cobweb. About half do, picked by name so the
 * same profile always looks the same.
 *
 * Parameters
 * ----------
 * repoName
 *     Repository name.
 *
 * Returns
 * -------
 * cobweb
 *     True for a cobweb on this book.
 */
export function hasCobweb(repoName) {
  let h = 2166136261;
  for (const ch of String(repoName ?? "")) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 2 === 0;
}

/**
 * Spine label for a book: whole, or torn when the repo needs tidying.
 *
 * Parameters
 * ----------
 * tidyCount
 *     Number of tidy items for the repo.
 *
 * Returns
 * -------
 * kind
 *     "label" or "torn".
 */
export function spineLabel(tidyCount) {
  return Number(tidyCount) > 0 ? "torn" : "label";
}

/**
 * Place open books on the two reading tables, alternating left and right.
 *
 * Parameters
 * ----------
 * count
 *     Number of open books (capped at MAX_OPEN_BOOKS).
 *
 * Returns
 * -------
 * slots
 *     [{ desk: 0|1, offset }] where desk 0 is the left table and offset is
 *     the x position along that table, centred on it.
 */
export function openBookSlots(count) {
  const n = Math.max(0, Math.min(MAX_OPEN_BOOKS, Math.floor(Number(count) || 0)));
  const perDesk = [0, 0];
  const picks = [];
  for (let i = 0; i < n; i += 1) {
    const desk = i % 2;
    picks.push({ desk, index: perDesk[desk] });
    perDesk[desk] += 1;
  }
  const spacing = 0.86;
  return picks.map(({ desk, index }) => ({
    desk,
    offset: (index - (perDesk[desk] - 1) / 2) * spacing,
  }));
}
