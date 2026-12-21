export interface JournalEntry {
  id: string;
  username: string;
  title: string;
  note: string;
  relatedRepos: string[];
  createdAt: string;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const memoryFallback = new Map<string, string>();

const memoryStorage: StorageLike = {
  getItem: (key) => memoryFallback.get(key) ?? null,
  setItem: (key, value) => {
    memoryFallback.set(key, value);
  }
};

function getStorage(): StorageLike {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return memoryStorage;
  }
  return memoryStorage;
}

function userKey(prefix: string, username: string): string {
  return `atlas:${prefix}:${username.trim().toLowerCase()}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = getStorage().getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    getStorage().setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or serialization errors
  }
}

export function getClusterOverrides(username: string): Record<number, string> {
  const raw = readJson<unknown>(userKey("cluster-overrides", username), {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<number, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(k);
    if (Number.isInteger(id) && typeof v === "string" && v.trim().length > 0) {
      result[id] = v;
    }
  }
  return result;
}

export function renameCluster(username: string, clusterId: number, newLabel: string): void {
  const overrides = getClusterOverrides(username);
  const trimmed = newLabel.trim();
  if (trimmed.length === 0) {
    delete overrides[clusterId];
  } else {
    overrides[clusterId] = trimmed;
  }
  writeJson(userKey("cluster-overrides", username), overrides);
}

export function getRepoClusterOverrides(username: string): Record<string, number> {
  const raw = readJson<unknown>(userKey("repo-cluster-overrides", username), {});
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isInteger(v)) {
      result[k] = v;
    }
  }
  return result;
}

export function moveRepoToCluster(username: string, repoName: string, targetClusterId: number): void {
  const overrides = getRepoClusterOverrides(username);
  overrides[repoName] = targetClusterId;
  writeJson(userKey("repo-cluster-overrides", username), overrides);
}

export function getJournal(username: string): JournalEntry[] {
  const raw = readJson<unknown>(userKey("journal", username), []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is JournalEntry =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as JournalEntry).id === "string" &&
      typeof (item as JournalEntry).title === "string" &&
      typeof (item as JournalEntry).note === "string" &&
      Array.isArray((item as JournalEntry).relatedRepos)
  );
}

export function addJournalEntry(
  username: string,
  entry: Omit<JournalEntry, "id" | "createdAt">
): JournalEntry {
  const entries = getJournal(username);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `journal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const created: JournalEntry = {
    id,
    username: entry.username || username,
    title: entry.title,
    note: entry.note,
    relatedRepos: [...entry.relatedRepos],
    createdAt: new Date().toISOString()
  };

  writeJson(userKey("journal", username), [created, ...entries]);
  return created;
}

export function removeJournalEntry(username: string, id: string): void {
  const entries = getJournal(username).filter((item) => item.id !== id);
  writeJson(userKey("journal", username), entries);
}

export function getCompletedMissions(username: string): string[] {
  const raw = readJson<unknown>(userKey("completed-missions", username), []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === "string");
}

export function markMissionDone(username: string, missionId: string): void {
  const completed = getCompletedMissions(username);
  if (!completed.includes(missionId)) {
    writeJson(userKey("completed-missions", username), [...completed, missionId]);
  }
}
