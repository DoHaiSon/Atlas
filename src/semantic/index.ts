import { classifyRepoType, detectPrefixGroups } from "./classifier.js";
import {
  blendSimilarityMatrices,
  buildClusterNodes,
  clusterDocuments,
  type BlendWeights
} from "./clustering.js";
import { computeDependencySimilarity, parseManifests } from "./dependencies.js";
import { computeEmbeddings, type EmbeddingOptions } from "./embeddings.js";
import { fetchProfileData, type FetchProfileOptions } from "./fetcher.js";
import {
  buildTemplateSummary,
  computeTopicFlow,
  detectBridgeRepos,
  detectDuplicates,
  generateFindings
} from "./findings.js";
import { extractTokens } from "./text.js";
import { computeTfidf } from "./tfidf.js";
import type { AtlasData, RawRepo, RepoDocument } from "./types.js";

export * from "./types.js";
export { compareProfiles } from "./compare.js";
export { ALLOWED_HOSTS, assertAllowedUrl, fetchProfileData } from "./fetcher.js";
export { cleanReadme, extractTokens, splitIdentifier } from "./text.js";
export { parseManifests, computeDependencySimilarity } from "./dependencies.js";
export { classifyRepoType, detectPrefixGroups } from "./classifier.js";
export { computeTfidf } from "./tfidf.js";
export {
  computeEmbeddings,
  DEFAULT_EMBEDDING_MODEL,
  MULTILINGUAL_EMBEDDING_MODEL
} from "./embeddings.js";

export interface BuildAtlasOptions extends EmbeddingOptions {
  blendWeights?: BlendWeights;
}

export async function buildAtlasFromRaw(
  username: string,
  rawRepos: RawRepo[],
  options: BuildAtlasOptions = {}
): Promise<AtlasData> {
  const activePrefixes = detectPrefixGroups(rawRepos.map((r) => r.name));

  const newestPushMs = Math.max(
    ...rawRepos.map((r) => new Date(r.pushedAt || 0).getTime()),
    Date.now()
  );

  const docs: RepoDocument[] = rawRepos.map((repo, index) => {
    const dependencies = parseManifests(repo.manifests);
    const { cleanedReadme, tokens, embeddingText } = extractTokens(repo, username);
    const repoType = classifyRepoType(repo, username, dependencies, activePrefixes);
    const sizeMetric =
      repo.commitCount !== undefined
        ? Math.log1p(repo.commitCount)
        : Math.log1p(Math.max(1, repo.sizeKB));
    const pushMs = new Date(repo.pushedAt || repo.createdAt || 0).getTime();
    const ageDays = Math.max(0, (newestPushMs - pushMs) / (1000 * 60 * 60 * 24));
    const recencyScore = +Math.exp(-ageDays / 540).toFixed(3);

    return {
      index,
      name: repo.name,
      fullName: repo.fullName,
      description: repo.description,
      language: repo.language,
      topics: repo.topics,
      fork: repo.fork,
      hasReadme: repo.readme.trim().length > 0,
      cleanedReadme,
      embeddingText,
      tokens,
      tokenSet: new Set(tokens),
      dependencies,
      repoType,
      sizeMetric: +sizeMetric.toFixed(3),
      recencyScore,
      createdAt: repo.createdAt,
      pushedAt: repo.pushedAt,
      htmlUrl: repo.htmlUrl,
      agentContributors: repo.agentContributors ?? 0
    };
  });

  const tfidf = computeTfidf(docs.map((d) => d.tokens));
  const deps = computeDependencySimilarity(
    docs.map((d) => d.name),
    docs.map((d) => d.dependencies)
  );
  const embResult = await computeEmbeddings(
    docs.map((d) => d.embeddingText),
    options
  );

  const sim = blendSimilarityMatrices(
    docs.length,
    tfidf.similarityMatrix,
    embResult ? embResult.similarityMatrix : null,
    deps.matrix,
    options.blendWeights
  );

  const { assignments, isUncertainFlags, clusters, positions } = clusterDocuments(
    docs,
    sim,
    tfidf.vectors,
    tfidf.globalMeanTfidf
  );

  const nodes = buildClusterNodes(docs, assignments, isUncertainFlags, positions, tfidf.vectors);
  const bridgeRepos = detectBridgeRepos(docs, assignments, clusters, sim);
  const duplicatePairs = detectDuplicates(docs, sim);
  const topicFlow = computeTopicFlow(docs, assignments);
  const findings = generateFindings(username, clusters, bridgeRepos, duplicatePairs, topicFlow);

  return {
    schemaVersion: "1.0.0",
    username,
    generatedAt: new Date().toISOString(),
    embeddingModel: embResult ? embResult.modelId : null,
    usedEmbeddings: Boolean(embResult),
    disclaimerVi: "Suy từ văn bản công khai trên GitHub, độ chính xác không tuyệt đối.",
    summaryVi: buildTemplateSummary(username, clusters),
    repoCount: docs.length,
    nodes,
    clusters,
    dependencyEdges: deps.edges,
    bridgeRepos,
    duplicatePairs,
    topicFlow,
    findings,
    similarityMatrix: sim.map((row) => row.map((v) => +v.toFixed(4)))
  };
}

export async function buildAtlas(
  username: string,
  options: FetchProfileOptions & BuildAtlasOptions = {}
): Promise<AtlasData> {
  const rawRepos = await fetchProfileData(username, options);
  return buildAtlasFromRaw(username, rawRepos, options);
}
