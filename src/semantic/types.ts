export type StarShape = "circle" | "square" | "diamond" | "ring" | "triangle";

export interface RawRepo {
  name: string;
  fullName: string;
  description: string;
  language: string | null;
  topics: string[];
  fork: boolean;
  defaultBranch: string;
  sizeKB: number;
  stargazersCount: number;
  createdAt: string;
  pushedAt: string;
  htmlUrl: string;
  readme: string;
  files: string[];
  manifests: Record<string, string>;
  commitCount?: number;
  agentContributors?: number;
}

export interface RepoTypeMatch {
  typeId: string;
  labelVi: string;
  shape: StarShape;
  confidence: number;
  evidence: string[];
}

export interface RepoDocument {
  index: number;
  name: string;
  fullName: string;
  description: string;
  language: string | null;
  topics: string[];
  fork: boolean;
  hasReadme: boolean;
  cleanedReadme: string;
  embeddingText: string;
  tokens: string[];
  tokenSet: Set<string>;
  dependencies: string[];
  repoType: RepoTypeMatch;
  sizeMetric: number;
  recencyScore: number;
  createdAt: string;
  pushedAt: string;
  htmlUrl: string;
  agentContributors: number;
}

export interface DependencyEdge {
  source: string;
  target: string;
  sharedDeps: string[];
  jaccard: number;
}

export interface ClusterNode {
  repoName: string;
  clusterId: number;
  isUncertain: boolean;
  x: number;
  y: number;
  size: number;
  brightness: number;
  shape: StarShape;
  language: string | null;
  typeId: string;
  typeLabelVi: string;
  typeConfidence: number;
  typeEvidence: string[];
  hasReadme: boolean;
  topTerms: string[];
  dependencies: string[];
  agentContributors: number;
  htmlUrl: string;
  pushedAt: string;
}

export interface Cluster {
  id: number;
  isUncertain: boolean;
  keywords: string[];
  labelVi: string;
  confidence: number;
  keywordCoverage: number;
  keywordDocCounts: Record<string, number>;
  repoNames: string[];
  centroid: { x: number; y: number };
  lastPushedAt: string;
  isDormant: boolean;
}

export interface BridgeRepo {
  repoName: string;
  primaryClusterId: number;
  secondaryClusterId: number;
  primarySimilarity: number;
  secondarySimilarity: number;
}

export interface DuplicatePair {
  repoA: string;
  repoB: string;
  similarity: number;
}

export interface TopicFlowYear {
  year: number;
  totalRepos: number;
  clusterShares: Record<number, number>;
}

export interface Finding {
  id: string;
  kind: "bridge" | "dormant" | "duplicate" | "shift" | "summary";
  titleVi: string;
  descriptionVi: string;
  relatedRepos: string[];
  relatedClusterIds: number[];
}

export interface AtlasData {
  schemaVersion: string;
  username: string;
  generatedAt: string;
  embeddingModel: string | null;
  usedEmbeddings: boolean;
  disclaimerVi: string;
  summaryVi: string;
  repoCount: number;
  nodes: ClusterNode[];
  clusters: Cluster[];
  dependencyEdges: DependencyEdge[];
  bridgeRepos: BridgeRepo[];
  duplicatePairs: DuplicatePair[];
  topicFlow: TopicFlowYear[];
  findings: Finding[];
  similarityMatrix: number[][];
}

export interface ClusterComparisonMatch {
  clusterAId: number;
  clusterALabel: string;
  clusterBId: number;
  clusterBLabel: string;
  similarity: number;
  sharedKeywords: string[];
}

export interface ProfileComparison {
  userA: string;
  userB: string;
  sharedMatches: ClusterComparisonMatch[];
  uniqueToA: Cluster[];
  uniqueToB: Cluster[];
  summaryVi: string;
}
