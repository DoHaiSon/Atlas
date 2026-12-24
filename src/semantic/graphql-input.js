/**
 * Normalise the result of public/swarm.graphql into Atlas pipeline input.
 *
 * Accepts either one GraphQL response (``{ data: { viewer } }``, Mode B) or
 * the output of ``gh api graphql --paginate --slurp`` (an array of such
 * pages, Mode C). The output has the same shape as ``validateExportJson``'s
 * ``normalized`` payload, plus ``languageBytes`` and ``warnings``.
 */

const README_NOT_FOUND = "no README.md found";

function isObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function str(v) {
  return typeof v === "string" ? v : "";
}

/**
 * Check whether parsed JSON looks like a swarm.graphql result.
 *
 * Parameters
 * ----------
 * data
 *     Parsed JSON value.
 *
 * Returns
 * -------
 * True for a GraphQL response object or an array of them.
 */
export function isGraphqlResult(data) {
  const pages = Array.isArray(data) ? data : [data];
  return pages.length > 0 && pages.every((p) => isObject(p) && ("data" in p || "errors" in p));
}

function graphqlErrorText(errors) {
  return errors
    .map((e) => (isObject(e) && typeof e.message === "string" ? e.message : String(e)))
    .join("; ");
}

function mapStats(viewer, byRepo) {
  const cc = isObject(viewer.contributionsCollection) ? viewer.contributionsCollection : null;
  if (!cc) return null;
  const calendarDays = [];
  const contributionsByYear = {};
  for (const week of cc.contributionCalendar?.weeks || []) {
    for (const day of week?.contributionDays || []) {
      const date = str(day?.date);
      const count = num(day?.contributionCount);
      calendarDays.push({ date, count });
      if (date.length >= 4) {
        const yr = date.slice(0, 4);
        contributionsByYear[yr] = (contributionsByYear[yr] || 0) + count;
      }
    }
  }
  for (const item of cc.commitContributionsByRepository || []) {
    const key = item?.repository?.nameWithOwner;
    if (typeof key === "string") byRepo.set(key, num(item?.contributions?.totalCount));
  }
  return {
    totalCommits: num(cc.totalCommitContributions),
    totalPRs: num(cc.totalPullRequestContributions),
    mergedPRs: null,
    totalIssues: num(cc.totalIssueContributions),
    totalReviews: num(cc.totalPullRequestReviewContributions),
    restrictedContributions: num(cc.restrictedContributionsCount),
    totalContributions: num(cc.contributionCalendar?.totalContributions),
    calendarDays,
    contributionsByYear,
  };
}

function mapRepo(node, viewerCommits) {
  const fullName = node.nameWithOwner.trim();
  const [owner] = fullName.split("/");
  const languages = {};
  for (const edge of node.languages?.edges || []) {
    const lang = edge?.node?.name;
    if (typeof lang === "string") languages[lang] = (languages[lang] || 0) + num(edge.size);
  }
  const readmeObj = node.readme;
  const readmeFound = isObject(readmeObj);
  const history = node.defaultBranchRef?.target?.history;
  const repo = {
    name: str(node.name).trim() || fullName.split("/")[1] || fullName,
    fullName,
    owner,
    description: str(node.description),
    language: typeof node.primaryLanguage?.name === "string" ? node.primaryLanguage.name : null,
    topics: (node.repositoryTopics?.nodes || [])
      .map((t) => t?.topic?.name)
      .filter((t) => typeof t === "string"),
    fork: Boolean(node.isFork),
    archived: Boolean(node.isArchived),
    template: Boolean(node.isTemplate),
    private: Boolean(node.isPrivate),
    createdAt: str(node.createdAt),
    pushedAt: str(node.pushedAt),
    sizeKB: num(node.diskUsage),
    stargazersCount: num(node.stargazerCount),
    forksCount: num(node.forkCount),
    openIssuesCount: num(node.issues?.totalCount),
    openPullRequestsCount: num(node.pullRequests?.totalCount),
    license: typeof node.licenseInfo?.spdxId === "string" ? node.licenseInfo.spdxId : null,
    htmlUrl: str(node.url) || `https://github.com/${fullName}`,
    homepage: str(node.homepageUrl) || null,
    readme: readmeFound ? str(readmeObj.text) : "",
    readmeFound,
    readmeNote: readmeFound ? null : README_NOT_FOUND,
    files: [],
    manifests: {},
    languages,
  };
  if (history && typeof history.totalCount === "number") repo.commitCount = history.totalCount;
  if (viewerCommits.has(fullName)) repo.viewerCommits = viewerCommits.get(fullName);
  return repo;
}

/**
 * Convert a swarm.graphql result into normalized Atlas input.
 *
 * Parameters
 * ----------
 * data
 *     One GraphQL response or an array of paginated responses.
 *
 * Returns
 * -------
 * Object with ``ok``, ``errors``, ``warnings``, and ``normalized``
 * (``username``, ``user``, ``stats``, ``repos``, ``languageBytes``).
 */
export function normalizeGraphqlResult(data) {
  const fail = (errors) => ({ ok: false, errors, warnings: [], normalized: null });
  if (!isGraphqlResult(data)) {
    return fail([
      "Expected a GitHub GraphQL response ({\"data\":{\"viewer\":...}}) or an array of them from gh api graphql --paginate --slurp.",
    ]);
  }
  const pages = Array.isArray(data) ? data : [data];
  const warnings = [];
  const viewers = [];
  for (const [i, page] of pages.entries()) {
    const viewer = page.data?.viewer;
    if (Array.isArray(page.errors) && page.errors.length) {
      const text = graphqlErrorText(page.errors);
      if (!isObject(viewer)) return fail([`GitHub returned errors on page ${i + 1}: ${text}`]);
      warnings.push(`GitHub reported errors on page ${i + 1}: ${text}`);
    }
    if (!isObject(viewer)) return fail([`Page ${i + 1} has no data.viewer.`]);
    if (typeof viewer.login !== "string" || !viewer.login.trim()) {
      return fail([`Page ${i + 1} has no viewer.login.`]);
    }
    if (!isObject(viewer.repositories) || !Array.isArray(viewer.repositories.nodes)) {
      return fail([`Page ${i + 1} has no viewer.repositories.nodes.`]);
    }
    viewers.push(viewer);
  }
  const login = viewers[0].login.trim();
  if (viewers.some((v) => v.login.trim() !== login)) {
    return fail(["Pages belong to different accounts."]);
  }
  if (viewers[viewers.length - 1].repositories.pageInfo?.hasNextPage) {
    warnings.push("More repositories exist than were fetched. Use --paginate to get them all.");
  }

  const first = viewers[0];
  const viewerCommits = new Map();
  const stats = mapStats(first, viewerCommits);

  const seen = new Map();
  for (const viewer of viewers) {
    for (const node of viewer.repositories.nodes) {
      if (!isObject(node) || typeof node.nameWithOwner !== "string" || !node.nameWithOwner.includes("/")) continue;
      const key = node.nameWithOwner.trim();
      if (!seen.has(key)) seen.set(key, mapRepo(node, viewerCommits));
    }
  }
  const repos = Array.from(seen.values());
  if (repos.length === 0) return fail(["No repositories found in the response."]);

  // The pipeline keys repos by name: keep owner/name only where names clash.
  const nameCount = new Map();
  for (const r of repos) nameCount.set(r.name, (nameCount.get(r.name) || 0) + 1);
  for (const r of repos) if (nameCount.get(r.name) > 1) r.name = r.fullName;

  const languageBytes = {};
  for (const r of repos) {
    for (const [lang, bytes] of Object.entries(r.languages)) {
      languageBytes[lang] = (languageBytes[lang] || 0) + bytes;
    }
  }

  const user = {
    login,
    name: str(first.name) || null,
    bio: str(first.bio) || null,
    company: str(first.company) || null,
    location: str(first.location) || null,
    blog: str(first.websiteUrl) || null,
    followers: num(first.followers?.totalCount),
    following: num(first.following?.totalCount),
    public_repos: repos.filter((r) => !r.private && r.owner === login).length,
    created_at: str(first.createdAt) || null,
    organizations: (first.organizations?.nodes || [])
      .map((o) => o?.login)
      .filter((o) => typeof o === "string"),
  };

  return {
    ok: true,
    errors: [],
    warnings,
    normalized: { username: login, user, stats, repos, languageBytes },
  };
}
