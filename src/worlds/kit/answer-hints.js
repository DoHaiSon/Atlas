/**
 * One shared mapping from the five answers to per-repo display hints, so every
 * world reads areas, start-here picks, activity and tidy marks the same way.
 * Plain module, no three.js.
 */

const ACTIVITY_STATES = new Set(["active", "slowing", "dormant"]);

/**
 * Build display hints for every repo named in the answers.
 *
 * Parameters
 * ----------
 * answers
 *     buildAnswers() result, or null.
 *
 * Returns
 * -------
 * hints
 *     Map repo name -> { areaId, areaName, isStartHere, activity, tidyCount }.
 *     areaId and areaName are null for a repo in no area; activity is
 *     "active", "slowing", "dormant" or null when the date is unknown.
 */
export function buildRepoHints(answers) {
  const hints = new Map();
  if (!answers) return hints;

  const hint = (name) => {
    let h = hints.get(name);
    if (!h) {
      h = { areaId: null, areaName: null, isStartHere: false, activity: null, tidyCount: 0 };
      hints.set(name, h);
    }
    return h;
  };

  for (const area of answers.areas ?? []) {
    for (const repo of area.repos ?? []) {
      const h = hint(repo);
      if (h.areaId === null) {
        h.areaId = area.id;
        h.areaName = area.name;
      }
    }
  }
  for (const pick of answers.startHere ?? []) hint(pick.repo).isStartHere = true;
  for (const row of answers.activity?.repos ?? []) {
    hint(row.repo).activity = ACTIVITY_STATES.has(row.state) ? row.state : null;
  }
  for (const item of answers.tidy ?? []) hint(item.repo).tidyCount += 1;
  return hints;
}

/**
 * Plain area name for one repo.
 *
 * Parameters
 * ----------
 * answers
 *     buildAnswers() result, or null.
 * repoName
 *     Repository name.
 *
 * Returns
 * -------
 * name
 *     Area name, or null when the repo is in no area.
 */
export function areaNameOf(answers, repoName) {
  for (const area of answers?.areas ?? []) {
    if (area.repos?.includes(repoName)) return area.name;
  }
  return null;
}
