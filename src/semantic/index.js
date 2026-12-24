import { ALLOWED_HOSTS, assertAllowedUrl, fetchProfileData } from "./fetcher.js";
import { readmeHeadings } from "./readme-headings.js";

/** Profiles with this many repos or fewer keep README headings (small cities draw them). */
const HEADINGS_MAX_REPOS = 20;
import {
  cleanReadme,
  splitIdentifier,
  buildStopwordSet,
  extractTokens,
} from "./text.js";
import { parseManifests, computeDependencySimilarity } from "./dependencies.js";
import { detectPrefixGroups, classifyRepoType } from "./classifier.js";
import { computeTfidf } from "./tfidf.js";
import {
  DEFAULT_EMBEDDING_MODEL,
  MULTILINGUAL_EMBEDDING_MODEL,
  cosineDot,
  computeEmbeddings,
} from "./embeddings.js";
import {
  DEFAULT_BLEND_WEIGHTS,
  blendSimilarityMatrices,
  computeSilhouette,
  clusterDocuments,
  computeSeededLayout,
  buildClusterNodes,
  profileSeed,
  stableSeed,
} from "./clustering.js";
import { buildTimeline } from "./timeline.js";
import { buildRelations } from "./relations.js";
import {
  detectBridgeRepos,
  detectDuplicates,
  computeTopicFlow,
  buildTemplateSummary,
  generateFindings,
} from "./findings.js";
import { compareProfiles } from "./compare.js";
import { buildAnswers } from "./answers.js";
import { buildProfileStats, calculateRank, computeStreaks } from "./stats.js";

const DEFAULT_DISCLAIMER =
  "Inferred from public GitHub text. Accuracy is not absolute.";

/**
 * Build a complete AtlasData structure from already-fetched raw repositories.
 *
 * Supports deterministic layout seeding, optional embedding disabling, custom
 * model identifiers, custom similarity blend weights, and ProfileStats.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username corresponding to rawRepos.
 * rawRepos
 *     Array of normalized raw repository records with README, files, and manifests.
 * options
 *     Optional pipeline settings including seed, disableEmbeddings, modelId,
 *     cacheDir, blendWeights, rateLimit, user, searchCounts, graphqlStats,
 *     languageBytes, and statsSource.
 *
 * Returns
 * -------
 * atlas
 *     Promise resolving to the serialized AtlasData object.
 */
export async function buildAtlasFromRaw(username, rawRepos, options = {}) {
  const seed = options.seed ?? 42;
  const activePrefixes = detectPrefixGroups(rawRepos.map((repo) => repo.name));
  const newestPushMs = Math.max(
    ...rawRepos.map((repo) => new Date(repo.pushedAt || repo.pushed_at || 0).getTime()),
    Date.now(),
  );

  const docs = rawRepos.map((repo, index) => {
    const normalizedRepo = {
      ...repo,
      description: repo.description ?? "",
      readme: repo.readme ?? "",
      topics: Array.isArray(repo.topics) ? repo.topics : [],
      files: Array.isArray(repo.files) ? repo.files : [],
      manifests: repo.manifests ?? {},
      language: repo.language ?? null,
      fork: Boolean(repo.fork),
      archived: Boolean(repo.archived),
      sizeKB: repo.sizeKB ?? repo.size ?? 0,
      stargazersCount: repo.stargazersCount ?? repo.stargazers_count ?? 0,
      forksCount: repo.forksCount ?? repo.forks_count ?? 0,
      openIssuesCount: repo.openIssuesCount ?? repo.open_issues_count ?? 0,
      createdAt: repo.createdAt ?? repo.created_at ?? "",
      pushedAt: repo.pushedAt ?? repo.pushed_at ?? "",
      htmlUrl: repo.htmlUrl ?? repo.html_url ?? `https://github.com/${username}/${repo.name}`,
      homepage: repo.homepage || repo.homepageUrl || null,
    };

    const dependencies = parseManifests(normalizedRepo.manifests);
    const { cleanedReadme, tokens, embeddingText } = extractTokens(
      normalizedRepo,
      username,
    );
    const repoType = classifyRepoType(
      normalizedRepo,
      username,
      dependencies,
      activePrefixes,
    );
    const sizeMetric =
      normalizedRepo.commitCount !== undefined
        ? Math.log1p(normalizedRepo.commitCount)
        : Math.log1p(Math.max(1, normalizedRepo.sizeKB));
    const pushMs = new Date(
      normalizedRepo.pushedAt || normalizedRepo.createdAt || 0,
    ).getTime();
    const ageDays = Math.max(0, (newestPushMs - pushMs) / (1000 * 60 * 60 * 24));
    const recencyScore = +Math.exp(-ageDays / 540).toFixed(3);

    return {
      index,
      name: normalizedRepo.name,
      fullName: normalizedRepo.fullName || `${username}/${normalizedRepo.name}`,
      description: normalizedRepo.description,
      language: normalizedRepo.language,
      topics: normalizedRepo.topics,
      fork: normalizedRepo.fork,
      archived: normalizedRepo.archived,
      hasReadme: normalizedRepo.readme.trim().length > 0,
      cleanedReadme,
      headings: rawRepos.length <= HEADINGS_MAX_REPOS ? readmeHeadings(normalizedRepo.readme) : [],
      embeddingText,
      tokens,
      tokenSet: new Set(tokens),
      dependencies,
      repoType,
      sizeMetric: +sizeMetric.toFixed(3),
      recencyScore,
      stars: normalizedRepo.stargazersCount,
      forks: normalizedRepo.forksCount,
      openIssues: normalizedRepo.openIssuesCount,
      license: normalizedRepo.license ?? null,
      createdAt: normalizedRepo.createdAt,
      pushedAt: normalizedRepo.pushedAt,
      htmlUrl: normalizedRepo.htmlUrl,
      homepage: normalizedRepo.homepage,
      agentContributors: normalizedRepo.agentContributors ?? 0,
      commitCount: normalizedRepo.commitCount,
      viewerCommits: normalizedRepo.viewerCommits,
    };
  });

  const tfidf = computeTfidf(docs.map((doc) => doc.tokens));
  const deps = computeDependencySimilarity(
    docs.map((doc) => doc.name),
    docs.map((doc) => doc.dependencies),
  );
  const embResult = await computeEmbeddings(
    docs.map((doc) => doc.embeddingText),
    options,
  );
  const sim = blendSimilarityMatrices(
    docs.length,
    tfidf.similarityMatrix,
    embResult ? embResult.similarityMatrix : null,
    deps.matrix,
    options.blendWeights,
  );

  const { assignments, isUncertainFlags, clusters, positions } = clusterDocuments(
    docs,
    sim,
    tfidf.vectors,
    tfidf.globalMeanTfidf,
    seed,
  );

  const nodes = buildClusterNodes(
    docs,
    assignments,
    isUncertainFlags,
    positions,
    tfidf.vectors,
  ).map((node, i) => ({
    ...node,
    description: docs[i].description,
    stars: docs[i].stars,
    forks: docs[i].forks,
    openIssues: docs[i].openIssues,
    license: docs[i].license,
    archived: docs[i].archived,
    readmeExcerpt: docs[i].cleanedReadme.slice(0, 420),
    ...(docs[i].headings.length ? { readmeHeadings: docs[i].headings } : {}),
    ...(Number.isFinite(docs[i].commitCount) ? { commitCount: docs[i].commitCount } : {}),
    ...(Number.isFinite(docs[i].viewerCommits) ? { viewerCommits: docs[i].viewerCommits } : {}),
  }));

  const bridgeRepos = detectBridgeRepos(docs, assignments, clusters, sim);
  const duplicatePairs = detectDuplicates(docs, sim);
  const topicFlow = computeTopicFlow(docs, assignments);
  const findings = generateFindings(
    username,
    clusters,
    bridgeRepos,
    duplicatePairs,
    topicFlow,
  );

  const stats = buildProfileStats({
    user: options.user ?? null,
    repos: rawRepos,
    searchCounts: options.searchCounts ?? null,
    graphqlStats: options.graphqlStats ?? null,
    languageBytes: options.languageBytes ?? null,
    source: options.statsSource ?? (options.token ? "token" : "public"),
  });

  return {
    schemaVersion: "1.1.0",
    username,
    generatedAt: new Date().toISOString(),
    embeddingModel: embResult ? embResult.modelId : null,
    usedEmbeddings: Boolean(embResult),
    method: embResult ? "embeddings+tfidf" : "tfidf",
    seed,
    rateLimit: options.rateLimit ?? null,
    disclaimer: DEFAULT_DISCLAIMER,
    summary: buildTemplateSummary(username, clusters),
    repoCount: docs.length,
    stats,
    nodes,
    clusters,
    dependencyEdges: deps.edges,
    bridgeRepos,
    duplicatePairs,
    topicFlow,
    findings,
    similarityMatrix: sim.map((row) => row.map((val) => +val.toFixed(4))),
  };
}

/**
 * Fetch a GitHub user's repositories and build their AtlasData map.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username to fetch and analyze.
 * options
 *     Optional fetch and semantic pipeline settings.
 *
 * Returns
 * -------
 * atlas
 *     Promise resolving to the generated AtlasData object including rateLimit and stats.
 */
export async function buildAtlas(username, options = {}) {
  const fetched = await fetchProfileData(username, options);
  options.onProgress?.("grouping", "running", { count: fetched.repos.length });
  const atlas = await buildAtlasFromRaw(username, fetched.repos, {
    ...options,
    rateLimit: fetched.rateLimit,
    user: fetched.user,
    searchCounts: fetched.searchCounts,
    graphqlStats: fetched.graphqlStats,
    languageBytes: fetched.languageBytes,
    statsSource: options.token ? "token" : "public",
  });
  options.onProgress?.("grouping", "done", { clusters: atlas.clusters.length });
  return atlas;
}

export {
  ALLOWED_HOSTS,
  DEFAULT_BLEND_WEIGHTS,
  DEFAULT_EMBEDDING_MODEL,
  MULTILINGUAL_EMBEDDING_MODEL,
  assertAllowedUrl,
  blendSimilarityMatrices,
  buildAnswers,
  buildClusterNodes,
  buildProfileStats,
  buildRelations,
  buildStopwordSet,
  buildTemplateSummary,
  buildTimeline,
  calculateRank,
  classifyRepoType,
  cleanReadme,
  clusterDocuments,
  compareProfiles,
  computeDependencySimilarity,
  computeEmbeddings,
  computeSeededLayout,
  computeSilhouette,
  computeStreaks,
  computeTfidf,
  computeTopicFlow,
  cosineDot,
  detectBridgeRepos,
  detectDuplicates,
  detectPrefixGroups,
  extractTokens,
  fetchProfileData,
  generateFindings,
  parseManifests,
  profileSeed,
  splitIdentifier,
  stableSeed,
};
