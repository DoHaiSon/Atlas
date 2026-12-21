const memoryStorage = new Map();

const LAST_PROFILE_KEY = "atlas.lastProfile";
const CLUSTER_OVERRIDES_PREFIX = "atlas.clusterOverrides.";
const REPO_OVERRIDES_PREFIX = "atlas.repoOverrides.";
const REGROUP_HISTORY_PREFIX = "atlas.regroupHistory.";
const JOURNAL_PREFIX = "atlas.journal.";
const COMPLETED_MISSIONS_PREFIX = "atlas.completedMissions.";

/**
 * Normalize a username into a consistent storage suffix key.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username string.
 *
 * Returns
 * -------
 * normalized
 *     Lowercase trimmed username string, or "default" when missing.
 */
function normalizeUserKey(username) {
  if (typeof username !== "string") {
    return "default";
  }
  const trimmed = username.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : "default";
}

/**
 * Read a raw string from localStorage with in-memory Map fallback.
 *
 * Parameters
 * ----------
 * key
 *     Storage key name.
 *
 * Returns
 * -------
 * value
 *     Stored string value, or null when missing.
 */
function readRaw(key) {
  try {
    if (globalThis.localStorage && typeof globalThis.localStorage.getItem === "function") {
      const value = globalThis.localStorage.getItem(key);
      return value !== null ? value : null;
    }
  } catch {
    // Ignore storage access errors and use in-memory fallback
  }
  return memoryStorage.has(key) ? memoryStorage.get(key) : null;
}

/**
 * Write a raw string to localStorage with in-memory Map fallback.
 *
 * Parameters
 * ----------
 * key
 *     Storage key name.
 * value
 *     String value to store.
 */
function writeRaw(key, value) {
  try {
    if (globalThis.localStorage && typeof globalThis.localStorage.setItem === "function") {
      globalThis.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // Ignore storage access errors and use in-memory fallback
  }
  memoryStorage.set(key, value);
}

/**
 * Remove a key from localStorage with in-memory Map fallback.
 *
 * Parameters
 * ----------
 * key
 *     Storage key name to delete.
 */
function removeRaw(key) {
  try {
    if (globalThis.localStorage && typeof globalThis.localStorage.removeItem === "function") {
      globalThis.localStorage.removeItem(key);
      return;
    }
  } catch {
    // Ignore storage access errors and use in-memory fallback
  }
  memoryStorage.delete(key);
}

/**
 * Read and parse a JSON value from storage with a fallback default.
 *
 * Parameters
 * ----------
 * key
 *     Storage key name.
 * fallback
 *     Value returned when the key is missing or fails JSON parsing.
 *
 * Returns
 * -------
 * value
 *     Parsed JSON value or fallback.
 */
function readJson(key, fallback) {
  const raw = readRaw(key);
  if (raw === null) {
    return fallback;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Serialize and persist a JSON value to storage.
 *
 * Parameters
 * ----------
 * key
 *     Storage key name.
 * value
 *     JSON-serializable value to save.
 */
function writeJson(key, value) {
  writeRaw(key, JSON.stringify(value));
}

/**
 * Read the most recently opened profile metadata.
 *
 * Returns
 * -------
 * profile
 *     Stored profile object or null when none is saved.
 */
export function getLastProfile() {
  const value = readJson(LAST_PROFILE_KEY, null);
  return value && typeof value === "object" ? value : null;
}

/**
 * Persist the most recently opened profile metadata.
 *
 * Parameters
 * ----------
 * profileObj
 *     Profile record object containing at least username.
 *
 * Returns
 * -------
 * stored
 *     Saved profile object, or null when cleared.
 */
export function setLastProfile(profileObj) {
  if (!profileObj || typeof profileObj !== "object") {
    removeRaw(LAST_PROFILE_KEY);
    return null;
  }
  const cloned = { ...profileObj };
  writeJson(LAST_PROFILE_KEY, cloned);
  return cloned;
}

/**
 * Clear the stored last profile entry.
 */
export function clearLastProfile() {
  removeRaw(LAST_PROFILE_KEY);
}

/**
 * Read local cluster label rename overrides for a profile.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the overrides.
 *
 * Returns
 * -------
 * overrides
 *     Plain object mapping cluster ID strings to custom label strings.
 */
export function getClusterOverrides(username) {
  const key = CLUSTER_OVERRIDES_PREFIX + normalizeUserKey(username);
  const value = readJson(key, {});
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
}

/**
 * Save or clear a local custom label for one cluster.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the overrides.
 * clusterId
 *     Numeric or string identifier of the target cluster.
 * label
 *     New display label string. Empty string removes the override.
 *
 * Returns
 * -------
 * overrides
 *     Updated cluster label override object.
 */
export function renameCluster(username, clusterId, label) {
  const key = CLUSTER_OVERRIDES_PREFIX + normalizeUserKey(username);
  const overrides = getClusterOverrides(username);
  const idKey = String(clusterId);
  const cleaned = typeof label === "string" ? label.trim() : "";
  if (cleaned.length > 0) {
    overrides[idKey] = cleaned;
  } else {
    delete overrides[idKey];
  }
  writeJson(key, overrides);
  return overrides;
}

/**
 * Read local manual repository-to-cluster move overrides for a profile.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the overrides.
 *
 * Returns
 * -------
 * overrides
 *     Plain object mapping repository names to target cluster IDs.
 */
export function getRepoOverrides(username) {
  const key = REPO_OVERRIDES_PREFIX + normalizeUserKey(username);
  const value = readJson(key, {});
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
}

/**
 * Move a repository to a different cluster locally and record undo history.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the overrides.
 * repoName
 *     Name of the repository being reassigned.
 * clusterId
 *     Target cluster identifier.
 *
 * Returns
 * -------
 * overrides
 *     Updated repository override object.
 */
export function moveRepoToCluster(username, repoName, clusterId) {
  const userKey = normalizeUserKey(username);
  const overridesKey = REPO_OVERRIDES_PREFIX + userKey;
  const historyKey = REGROUP_HISTORY_PREFIX + userKey;

  const overrides = getRepoOverrides(username);
  const history = readJson(historyKey, []);
  const hadOverride = Object.prototype.hasOwnProperty.call(overrides, repoName);
  const previousClusterId = hadOverride ? overrides[repoName] : null;

  history.push({ repoName, previousClusterId, hadOverride });
  overrides[repoName] = clusterId;

  writeJson(historyKey, history);
  writeJson(overridesKey, overrides);
  return overrides;
}

/**
 * Undo the most recent local repository cluster reassignment.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the overrides.
 *
 * Returns
 * -------
 * result
 *     Object with undone action record (or null) and updated overrides map.
 */
export function undoLastRegroup(username) {
  const userKey = normalizeUserKey(username);
  const overridesKey = REPO_OVERRIDES_PREFIX + userKey;
  const historyKey = REGROUP_HISTORY_PREFIX + userKey;

  const overrides = getRepoOverrides(username);
  const history = readJson(historyKey, []);
  if (!Array.isArray(history) || history.length === 0) {
    return { undone: null, overrides };
  }

  const last = history.pop();
  if (last.hadOverride) {
    overrides[last.repoName] = last.previousClusterId;
  } else {
    delete overrides[last.repoName];
  }

  writeJson(historyKey, history);
  writeJson(overridesKey, overrides);
  return { undone: last, overrides };
}

/**
 * Clear all local repository regroup moves and undo history for a profile.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the overrides.
 *
 * Returns
 * -------
 * overrides
 *     Empty plain object representing the cleared override map.
 */
export function resetRegroups(username) {
  const userKey = normalizeUserKey(username);
  removeRaw(REPO_OVERRIDES_PREFIX + userKey);
  removeRaw(REGROUP_HISTORY_PREFIX + userKey);
  return {};
}

/**
 * Return a cloned atlas with saved cluster renames and repo moves applied.
 *
 * Does not mutate the input atlas object.
 *
 * Parameters
 * ----------
 * atlas
 *     Source AtlasData object containing username, nodes, and clusters.
 *
 * Returns
 * -------
 * cloned
 *     New AtlasData object reflecting local overrides.
 */
export function applyOverrides(atlas) {
  if (!atlas || typeof atlas !== "object") {
    return atlas;
  }

  const clusterRenames = getClusterOverrides(atlas.username);
  const repoMoves = getRepoOverrides(atlas.username);

  const clonedClusters = (atlas.clusters ?? []).map((cluster) => {
    const idKey = String(cluster.id);
    const hasRename = Object.prototype.hasOwnProperty.call(clusterRenames, idKey);
    return {
      ...cluster,
      repoNames: Array.isArray(cluster.repoNames) ? [...cluster.repoNames] : [],
      keywords: Array.isArray(cluster.keywords) ? [...cluster.keywords] : [],
      originalLabel: cluster.originalLabel ?? cluster.label,
      label: hasRename ? clusterRenames[idKey] : cluster.label,
      isRenamed: hasRename || Boolean(cluster.isRenamed),
    };
  });

  const clusterById = new Map();
  for (const cluster of clonedClusters) {
    clusterById.set(String(cluster.id), cluster);
  }

  const clonedNodes = (atlas.nodes ?? []).map((node) => {
    const nextNode = {
      ...node,
      topTerms: Array.isArray(node.topTerms) ? [...node.topTerms] : [],
      dependencies: Array.isArray(node.dependencies) ? [...node.dependencies] : [],
    };
    if (!Object.prototype.hasOwnProperty.call(repoMoves, node.repoName)) {
      return nextNode;
    }

    const targetCluster = clusterById.get(String(repoMoves[node.repoName]));
    if (!targetCluster) {
      return nextNode;
    }

    const prevCluster = clusterById.get(String(node.clusterId));
    if (prevCluster && String(prevCluster.id) !== String(targetCluster.id)) {
      prevCluster.repoNames = prevCluster.repoNames.filter(
        (name) => name !== node.repoName,
      );
    }
    if (!targetCluster.repoNames.includes(node.repoName)) {
      targetCluster.repoNames.push(node.repoName);
    }

    nextNode.originalClusterId = node.originalClusterId ?? node.clusterId;
    nextNode.clusterId = targetCluster.id;
    nextNode.isUncertain = Boolean(targetCluster.isUncertain);
    nextNode.isManuallyMoved = true;
    return nextNode;
  });

  return {
    ...atlas,
    nodes: clonedNodes,
    clusters: clonedClusters,
  };
}

/**
 * Read saved journal entries for a profile.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the journal.
 *
 * Returns
 * -------
 * entries
 *     Array of journal entry objects ordered by creation.
 */
export function getJournal(username) {
  const key = JOURNAL_PREFIX + normalizeUserKey(username);
  const value = readJson(key, []);
  return Array.isArray(value) ? value.map((item) => ({ ...item })) : [];
}

/**
 * Append a new note entry to a profile's local journal.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the journal.
 * entry
 *     Entry object with title, note, and optional kind, repoNames, clusterIds,
 *     missionId, id, and createdAt fields.
 *
 * Returns
 * -------
 * savedEntry
 *     The persisted journal entry object including generated id and timestamp.
 */
export function addJournalEntry(username, entry = {}) {
  const key = JOURNAL_PREFIX + normalizeUserKey(username);
  const entries = getJournal(username);
  const savedEntry = {
    id:
      entry.id ??
      `entry-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    kind: entry.kind ?? "note",
    title: typeof entry.title === "string" ? entry.title : "Field note",
    note: typeof entry.note === "string" ? entry.note : "",
    repoNames: Array.isArray(entry.repoNames) ? [...entry.repoNames] : [],
    clusterIds: Array.isArray(entry.clusterIds) ? [...entry.clusterIds] : [],
    missionId: entry.missionId ?? null,
    createdAt: entry.createdAt ?? new Date().toISOString(),
  };
  entries.push(savedEntry);
  writeJson(key, entries);
  return savedEntry;
}

/**
 * Delete a journal entry by its identifier.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning the journal.
 * id
 *     Identifier of the journal entry to remove.
 *
 * Returns
 * -------
 * remaining
 *     Updated array of journal entries after deletion.
 */
export function removeJournalEntry(username, id) {
  const key = JOURNAL_PREFIX + normalizeUserKey(username);
  const remaining = getJournal(username).filter((entry) => entry.id !== id);
  writeJson(key, remaining);
  return remaining;
}

/**
 * Read the list of completed mission IDs for a profile.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username owning mission progress.
 *
 * Returns
 * -------
 * completedIds
 *     Array of completed mission identifier strings.
 */
export function getCompletedMissions(username) {
  const key = COMPLETED_MISSIONS_PREFIX + normalizeUserKey(username);
  const value = readJson(key, []);
  return Array.isArray(value) ? [...value] : [];
}

/**
 * Find the highest-similarity distinct pair in an atlas similarity matrix.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes and optional similarityMatrix.
 *
 * Returns
 * -------
 * pair
 *     Object with repoA, repoB, and similarity, or null when unavailable.
 */
function findTopSimilarPairFromMatrix(atlas) {
  const nodes = atlas?.nodes ?? [];
  const matrix = atlas?.similarityMatrix ?? [];
  if (nodes.length < 2 || matrix.length < nodes.length) {
    return null;
  }
  let best = null;
  for (let i = 0; i < nodes.length; i += 1) {
    const row = matrix[i];
    if (!Array.isArray(row)) continue;
    for (let j = i + 1; j < nodes.length; j += 1) {
      const score = Number(row[j] ?? 0);
      if (!best || score > best.similarity) {
        best = {
          repoA: nodes[i].repoName,
          repoB: nodes[j].repoName,
          similarity: +score.toFixed(3),
        };
      }
    }
  }
  return best;
}

/**
 * Generate at least three distinct exploration missions for a profile.
 *
 * Missions draw from bridge repos, dormant clusters, top-similar pairs,
 * highest-starred landmark repos, and largest clusters, with deterministic
 * fallbacks for minimal profiles.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object for the active profile.
 *
 * Returns
 * -------
 * missions
 *     Array of at least three distinct mission objects.
 */
export function generateMissions(atlas) {
  const missions = [];
  const usedIds = new Set();
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const clusters = Array.isArray(atlas?.clusters) ? atlas.clusters : [];
  const clusterById = new Map(clusters.map((cluster) => [cluster.id, cluster]));

  /**
   * Add a mission when its identifier has not already been emitted.
   *
   * Parameters
   * ----------
   * mission
   *     Candidate mission object containing id, kind, title, and description.
   */
  const pushMission = (mission) => {
    if (!mission || usedIds.has(mission.id)) {
      return;
    }
    usedIds.add(mission.id);
    missions.push(mission);
  };

  const bridge = atlas?.bridgeRepos?.[0];
  if (bridge && bridge.repoName) {
    const c1 = clusterById.get(bridge.primaryClusterId);
    const c2 = clusterById.get(bridge.secondaryClusterId);
    pushMission({
      id: `mission-bridge-${bridge.repoName}`,
      kind: "bridge",
      title: `Inspect bridge repo ${bridge.repoName}`,
      description: `Locate ${bridge.repoName}, sitting between "${c1?.label ?? "one cluster"}" and "${c2?.label ?? "another cluster"}".`,
      targetRepos: [bridge.repoName],
      targetClusterId: bridge.primaryClusterId ?? null,
      evidence: [
        `Primary similarity: ${bridge.primarySimilarity ?? 0}`,
        `Secondary similarity: ${bridge.secondarySimilarity ?? 0}`,
      ],
    });
  }

  const dormantCluster = clusters.find((cluster) => Boolean(cluster.isDormant));
  if (dormantCluster) {
    pushMission({
      id: `mission-dormant-${dormantCluster.id}`,
      kind: "dormant",
      title: `Revisit dormant cluster "${dormantCluster.label}"`,
      description: `Explore why "${dormantCluster.label}" went quiet after ${String(dormantCluster.lastPushedAt ?? "an earlier push").slice(0, 10)}.`,
      targetRepos: (dormantCluster.repoNames ?? []).slice(0, 3),
      targetClusterId: dormantCluster.id,
      evidence: [`Repos in cluster: ${(dormantCluster.repoNames ?? []).length}`],
    });
  }

  const topPair = atlas?.duplicatePairs?.[0] ?? findTopSimilarPairFromMatrix(atlas);
  if (topPair && topPair.repoA && topPair.repoB) {
    pushMission({
      id: `mission-similar-${topPair.repoA}-${topPair.repoB}`,
      kind: "similar",
      title: `Compare ${topPair.repoA} and ${topPair.repoB}`,
      description: `Put these closely related repositories side by side (similarity ${topPair.similarity}).`,
      targetRepos: [topPair.repoA, topPair.repoB],
      targetClusterId: null,
      evidence: [`Pairwise similarity: ${topPair.similarity}`],
    });
  }

  if (nodes.length > 0) {
    const landmark = [...nodes].sort(
      (a, b) => (b.stars ?? 0) - (a.stars ?? 0) || (b.size ?? 0) - (a.size ?? 0),
    )[0];
    pushMission({
      id: `mission-landmark-${landmark.repoName}`,
      kind: "landmark",
      title: `Visit landmark ${landmark.repoName}`,
      description: `Check the top-starred repository (${landmark.stars ?? 0} stars, ${landmark.language ?? "mixed text"}).`,
      targetRepos: [landmark.repoName],
      targetClusterId: landmark.clusterId ?? null,
      evidence: [`Stars: ${landmark.stars ?? 0}`],
    });
  }

  const rankedClusters = clusters
    .filter((cluster) => !cluster.isUncertain && (cluster.repoNames ?? []).length > 0)
    .sort((a, b) => b.repoNames.length - a.repoNames.length);
  if (rankedClusters.length > 0) {
    const largest = rankedClusters[0];
    pushMission({
      id: `mission-largest-${largest.id}`,
      kind: "cluster",
      title: `Survey largest cluster "${largest.label}"`,
      description: `Inspect the main theme holding ${largest.repoNames.length} repositories.`,
      targetRepos: largest.repoNames.slice(0, 3),
      targetClusterId: largest.id,
      evidence: [`Keywords: ${(largest.keywords ?? []).slice(0, 3).join(", ")}`],
    });
  }

  if (missions.length < 3 && nodes.length > 0) {
    const byRecency = [...nodes].sort(
      (a, b) => (b.brightness ?? 0) - (a.brightness ?? 0),
    );
    for (const node of byRecency) {
      if (missions.length >= 3) break;
      pushMission({
        id: `mission-recent-${node.repoName}`,
        kind: "recent",
        title: `Read recent work ${node.repoName}`,
        description: `Inspect the signals and keywords for ${node.repoName}.`,
        targetRepos: [node.repoName],
        targetClusterId: node.clusterId ?? null,
        evidence: [`Language: ${node.language ?? "Unknown"}`],
      });
    }
  }

  const genericFallbacks = [
    {
      id: "mission-overview",
      kind: "overview",
      title: "Survey the profile layout",
      description: "Walk or orbit across the clusters to map out major topics.",
      targetRepos: [],
      targetClusterId: null,
      evidence: [],
    },
    {
      id: "mission-compare-pair",
      kind: "compare",
      title: "Compare two repositories",
      description: "Select two items to check shared terms and libraries.",
      targetRepos: [],
      targetClusterId: null,
      evidence: [],
    },
    {
      id: "mission-journal-note",
      kind: "journal",
      title: "Record a field note",
      description: "Capture an observation about this profile inside the journal.",
      targetRepos: [],
      targetClusterId: null,
      evidence: [],
    },
  ];

  for (const fallback of genericFallbacks) {
    if (missions.length >= 3) break;
    pushMission(fallback);
  }

  return missions;
}

/**
 * Mark a mission complete and automatically log a corresponding journal entry.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username completing the mission.
 * missionId
 *     Identifier of the completed mission.
 * atlas
 *     Optional AtlasData object used to enrich the generated journal entry.
 *
 * Returns
 * -------
 * result
 *     Object with alreadyCompleted flag, completedIds array, and journalEntry.
 */
export function completeMission(username, missionId, atlas = null) {
  const key = COMPLETED_MISSIONS_PREFIX + normalizeUserKey(username);
  const completedIds = getCompletedMissions(username);
  if (completedIds.includes(missionId)) {
    return { alreadyCompleted: true, completedIds, journalEntry: null };
  }

  completedIds.push(missionId);
  writeJson(key, completedIds);

  const matched = atlas
    ? generateMissions(atlas).find((mission) => mission.id === missionId)
    : null;
  const journalEntry = addJournalEntry(username, {
    kind: "mission",
    missionId,
    title: matched ? `Completed: ${matched.title}` : `Completed mission ${missionId}`,
    note: matched
      ? matched.description
      : `Marked mission ${missionId} complete.`,
    repoNames: matched?.targetRepos ?? [],
    clusterIds:
      matched && matched.targetClusterId !== null && matched.targetClusterId !== undefined
        ? [matched.targetClusterId]
        : [],
  });

  return { alreadyCompleted: false, completedIds, journalEntry };
}

/**
 * Build a lookup map of dependency edges touching a repository.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing optional dependencyEdges.
 * repoName
 *     Target repository name.
 *
 * Returns
 * -------
 * edgeMap
 *     Map from peer repository name to edge details with sharedDeps and jaccard.
 */
function getDependencyEdgesForRepo(atlas, repoName) {
  const edgeMap = new Map();
  for (const edge of atlas?.dependencyEdges ?? []) {
    if (edge.source === repoName) {
      edgeMap.set(edge.target, {
        sharedDeps: Array.isArray(edge.sharedDeps) ? [...edge.sharedDeps] : [],
        jaccard: Number(edge.jaccard ?? 0),
      });
    } else if (edge.target === repoName) {
      edgeMap.set(edge.source, {
        sharedDeps: Array.isArray(edge.sharedDeps) ? [...edge.sharedDeps] : [],
        jaccard: Number(edge.jaccard ?? 0),
      });
    }
  }
  return edgeMap;
}

/**
 * Find repositories most related to a target by similarity and shared libraries.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes, similarityMatrix, and dependencyEdges.
 * repoName
 *     Name of the repository to trace neighbors from.
 * limit
 *     Maximum number of related repositories to return.
 *
 * Returns
 * -------
 * related
 *     Sorted array of related repository records.
 */
export function getRelatedRepos(atlas, repoName, limit = 5) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const sourceIndex = nodes.findIndex((node) => node.repoName === repoName);
  if (sourceIndex < 0) {
    return [];
  }

  const sourceNode = nodes[sourceIndex];
  const simRow = Array.isArray(atlas?.similarityMatrix?.[sourceIndex])
    ? atlas.similarityMatrix[sourceIndex]
    : null;
  const depEdges = getDependencyEdgesForRepo(atlas, repoName);

  const candidates = [];
  for (let i = 0; i < nodes.length; i += 1) {
    if (i === sourceIndex) continue;
    const peer = nodes[i];
    const depInfo = depEdges.get(peer.repoName) ?? { sharedDeps: [], jaccard: 0 };
    const similarity = simRow ? Number(simRow[i] ?? 0) : depInfo.jaccard;
    candidates.push({
      repoName: peer.repoName,
      similarity: +similarity.toFixed(4),
      sharedDeps: depInfo.sharedDeps,
      jaccard: +depInfo.jaccard.toFixed(4),
      sameCluster: peer.clusterId === sourceNode.clusterId,
      clusterId: peer.clusterId,
      language: peer.language ?? null,
    });
  }

  return candidates
    .sort((a, b) => b.similarity - a.similarity || b.jaccard - a.jaccard)
    .slice(0, Math.max(0, limit));
}

/**
 * Partition two string arrays into shared and unique sorted lists.
 *
 * Parameters
 * ----------
 * listA
 *     First string array.
 * listB
 *     Second string array.
 *
 * Returns
 * -------
 * diff
 *     Object with shared, onlyA, and onlyB arrays.
 */
function diffStringLists(listA = [], listB = []) {
  const setA = new Set(listA);
  const setB = new Set(listB);
  const shared = [];
  const onlyA = [];
  const onlyB = [];
  for (const item of setA) {
    if (setB.has(item)) {
      shared.push(item);
    } else {
      onlyA.push(item);
    }
  }
  for (const item of setB) {
    if (!setA.has(item)) {
      onlyB.push(item);
    }
  }
  return { shared, onlyA, onlyB };
}

/**
 * Compare two repositories side by side using keywords, libraries, and similarity.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes, similarityMatrix, and dependencyEdges.
 * repoA
 *     First repository name.
 * repoB
 *     Second repository name.
 *
 * Returns
 * -------
 * comparison
 *     Structured diff object describing shared and distinct traits, or null if missing.
 */
export function compareTwoRepos(atlas, repoA, repoB) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const idxA = nodes.findIndex((node) => node.repoName === repoA);
  const idxB = nodes.findIndex((node) => node.repoName === repoB);
  if (idxA < 0 || idxB < 0) {
    return null;
  }

  const nodeA = nodes[idxA];
  const nodeB = nodes[idxB];
  const termDiff = diffStringLists(nodeA.topTerms ?? [], nodeB.topTerms ?? []);
  const depDiff = diffStringLists(nodeA.dependencies ?? [], nodeB.dependencies ?? []);

  const edge = getDependencyEdgesForRepo(atlas, repoA).get(repoB);
  const matrixScore = atlas?.similarityMatrix?.[idxA]?.[idxB];
  const unionTerms = termDiff.shared.length + termDiff.onlyA.length + termDiff.onlyB.length;
  const similarity =
    matrixScore !== undefined
      ? Number(matrixScore)
      : unionTerms > 0
        ? termDiff.shared.length / unionTerms
        : 0;

  return {
    repoA,
    repoB,
    nodeA,
    nodeB,
    sameCluster: nodeA.clusterId === nodeB.clusterId,
    sameLanguage:
      Boolean(nodeA.language) && nodeA.language === nodeB.language,
    similarity: +similarity.toFixed(4),
    jaccard: +(edge?.jaccard ?? 0).toFixed(4),
    sharedTerms: termDiff.shared,
    uniqueTermsA: termDiff.onlyA,
    uniqueTermsB: termDiff.onlyB,
    sharedDeps: depDiff.shared,
    uniqueDepsA: depDiff.onlyA,
    uniqueDepsB: depDiff.onlyB,
  };
}
