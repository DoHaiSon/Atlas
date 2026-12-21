import { ALLOWED_HOSTS, assertAllowedUrl, fetchProfileData } from "./fetcher.js";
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
} from "./clustering.js";
import {
  detectBridgeRepos,
  detectDuplicates,
  computeTopicFlow,
  buildTemplateSummary,
  generateFindings,
} from "./findings.js";
import { compareProfiles } from "./compare.js";

const DEFAULT_DISCLAIMER =
  "Inferred from public GitHub text. Accuracy is not absolute.";

/**
 * Build a complete AtlasData structure from already-fetched raw repositories.
 *
 * Supports deterministic layout seeding, optional embedding disabling, custom
 * model identifiers, and custom similarity blend weights.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username corresponding to rawRepos.
 * rawRepos
 *     Array of normalized raw repository records with README, files, and manifests.
 * options
 *     Optional pipeline settings including seed, disableEmbeddings, modelId, cacheDir, blendWeights, and rateLimit.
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
    ...rawRepos.map((repo) => new Date(repo.pushedAt || 0).getTime()),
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
      sizeKB: repo.sizeKB ?? 0,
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
      fullName: normalizedRepo.fullName,
      description: normalizedRepo.description,
      language: normalizedRepo.language,
      topics: normalizedRepo.topics,
      fork: normalizedRepo.fork,
      hasReadme: normalizedRepo.readme.trim().length > 0,
      cleanedReadme,
      embeddingText,
      tokens,
      tokenSet: new Set(tokens),
      dependencies,
      repoType,
      sizeMetric: +sizeMetric.toFixed(3),
      recencyScore,
      createdAt: normalizedRepo.createdAt,
      pushedAt: normalizedRepo.pushedAt,
      htmlUrl: normalizedRepo.htmlUrl,
      agentContributors: normalizedRepo.agentContributors ?? 0,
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
  );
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

  return {
    schemaVersion: "1.0.0",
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
 * Fetch a GitHub user's public repositories and build their AtlasData map.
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
 *     Promise resolving to the generated AtlasData object including rateLimit metadata.
 */
export async function buildAtlas(username, options = {}) {
  const { repos, rateLimit } = await fetchProfileData(username, options);
  return buildAtlasFromRaw(username, repos, { ...options, rateLimit });
}

export {
  ALLOWED_HOSTS,
  DEFAULT_BLEND_WEIGHTS,
  DEFAULT_EMBEDDING_MODEL,
  MULTILINGUAL_EMBEDDING_MODEL,
  assertAllowedUrl,
  blendSimilarityMatrices,
  buildClusterNodes,
  buildStopwordSet,
  buildTemplateSummary,
  classifyRepoType,
  cleanReadme,
  clusterDocuments,
  compareProfiles,
  computeDependencySimilarity,
  computeEmbeddings,
  computeSeededLayout,
  computeSilhouette,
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
  splitIdentifier,
};
