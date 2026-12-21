import "./ui/styles.css";
import { compareProfiles, type AtlasData, type ClusterNode } from "./semantic/index.js";
import {
  applyLocalOverrides,
  formatHash,
  loadAtlas,
  parseHash,
  type RouteState
} from "./app/router.js";
import {
  addJournalEntry,
  getCompletedMissions,
  getJournal,
  markMissionDone,
  moveRepoToCluster,
  renameCluster,
  removeJournalEntry
} from "./app/storage.js";
import { HudController } from "./ui/hud.js";
import { ModalsController } from "./ui/modals.js";
import { ObservatoryWorld } from "./worlds/observatory/scene.js";

const appRoot = document.getElementById("app");
if (!appRoot) {
  throw new Error("Missing #app root element");
}

const sceneContainer = document.createElement("div");
sceneContainer.style.position = "fixed";
sceneContainer.style.inset = "0";
appRoot.appendChild(sceneContainer);

const uiRoot = document.createElement("div");
appRoot.appendChild(uiRoot);

const world = new ObservatoryWorld(sceneContainer);

let currentRawAtlas: AtlasData | null = null;
let currentAtlas: AtlasData | null = null;
let currentSelectedNode: ClusterNode | null = null;

function refreshOverridesAndViews(source: "preloaded" | "live" = "preloaded"): void {
  if (!currentRawAtlas) return;
  const updated = applyLocalOverrides(currentRawAtlas);
  currentAtlas = updated;
  world.setAtlas(updated);
  hud.updateAtlas(updated, source);
  modals.updateMissionsAndJournal(
    updated,
    getCompletedMissions(updated.username),
    getJournal(updated.username)
  );
  if (currentSelectedNode) {
    const refreshedNode =
      updated.nodes.find((n) => n.repoName === currentSelectedNode?.repoName) ?? null;
    currentSelectedNode = refreshedNode;
    if (refreshedNode) {
      modals.openStarDrawer(refreshedNode, updated);
    } else {
      modals.closeStarDrawer();
    }
  }
}

async function openSingleProfile(
  username: string,
  options: { token?: string; includeForks?: boolean; forceLive?: boolean } = {}
): Promise<void> {
  modals.hideComparison();
  modals.closeStarDrawer();
  currentSelectedNode = null;
  hud.setError(null);
  hud.setLoading(true, `Đang phân tích hồ sơ ${username}...`);

  try {
    const { atlas, source } = await loadAtlas(username, options);
    currentRawAtlas = atlas;
    currentAtlas = atlas;
    world.setAtlas(atlas);
    hud.updateAtlas(atlas, source);
    modals.updateMissionsAndJournal(
      atlas,
      getCompletedMissions(atlas.username),
      getJournal(atlas.username)
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Không thể tải dữ liệu hồ sơ GitHub.";
    hud.setError(msg);
  } finally {
    hud.setLoading(false);
  }
}

async function openComparison(userA: string, userB: string): Promise<void> {
  hud.setError(null);
  hud.setLoading(true, `Đang so sánh ${userA} và ${userB}...`);

  try {
    const [resA, resB] = await Promise.all([loadAtlas(userA), loadAtlas(userB)]);
    if (!currentAtlas) {
      currentRawAtlas = resA.atlas;
      currentAtlas = resA.atlas;
      world.setAtlas(resA.atlas);
      hud.updateAtlas(resA.atlas, resA.source);
      modals.updateMissionsAndJournal(
        resA.atlas,
        getCompletedMissions(resA.atlas.username),
        getJournal(resA.atlas.username)
      );
    }
    const comparison = compareProfiles(resA.atlas, resB.atlas);
    modals.showComparison(comparison);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Không thể so sánh hai hồ sơ.";
    hud.setError(msg);
  } finally {
    hud.setLoading(false);
  }
}

async function handleRoute(route: RouteState): Promise<void> {
  if (route.mode === "compare") {
    await openComparison(route.userA, route.userB);
  } else {
    await openSingleProfile(route.username);
  }
}

const hud = new HudController(uiRoot, {
  onSelectProfile(username) {
    const targetHash = formatHash({ mode: "single", username });
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      void openSingleProfile(username);
    }
  },
  onAnalyzeLive(username, options) {
    const targetHash = formatHash({ mode: "single", username });
    if (window.location.hash !== targetHash) {
      history.replaceState(null, "", targetHash);
    }
    void openSingleProfile(username, {
      token: options.token,
      includeForks: options.includeForks,
      forceLive: true
    });
  },
  onOpenCompare(userA, userB) {
    const targetHash = formatHash({ mode: "compare", userA, userB });
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    } else {
      void openComparison(userA, userB);
    }
  },
  onSearch(query) {
    world.setSearchFilter(query);
  },
  onTimelineChange(year) {
    world.setTimelineYear(year);
  }
});

const modals = new ModalsController(uiRoot, {
  onFollowRepo(fromRepo, relatedRepos) {
    world.highlightFollowPath(fromRepo, relatedRepos);
  },
  onFocusRepo(repoName) {
    world.focusRepo(repoName);
    if (currentAtlas) {
      const node = currentAtlas.nodes.find((n) => n.repoName === repoName);
      if (node) {
        currentSelectedNode = node;
        modals.openStarDrawer(node, currentAtlas);
      }
    }
  },
  onRenameCluster(clusterId, newLabel) {
    if (!currentAtlas) return;
    renameCluster(currentAtlas.username, clusterId, newLabel);
    refreshOverridesAndViews();
  },
  onMoveRepo(repoName, targetClusterId) {
    if (!currentAtlas) return;
    moveRepoToCluster(currentAtlas.username, repoName, targetClusterId);
    refreshOverridesAndViews();
  },
  onAddJournal(entry) {
    if (!currentAtlas) return;
    addJournalEntry(currentAtlas.username, {
      username: currentAtlas.username,
      title: entry.title,
      note: entry.note,
      relatedRepos: entry.relatedRepos
    });
    modals.updateMissionsAndJournal(
      currentAtlas,
      getCompletedMissions(currentAtlas.username),
      getJournal(currentAtlas.username)
    );
  },
  onRemoveJournal(id) {
    if (!currentAtlas) return;
    removeJournalEntry(currentAtlas.username, id);
    modals.updateMissionsAndJournal(
      currentAtlas,
      getCompletedMissions(currentAtlas.username),
      getJournal(currentAtlas.username)
    );
  },
  onCompleteMission(missionId) {
    if (!currentAtlas) return;
    markMissionDone(currentAtlas.username, missionId);
    modals.updateMissionsAndJournal(
      currentAtlas,
      getCompletedMissions(currentAtlas.username),
      getJournal(currentAtlas.username)
    );
  }
});

world.onStarHover((node, screenPos) => {
  hud.showHoverTooltip(node, screenPos);
});

world.onStarSelect((node) => {
  currentSelectedNode = node;
  if (node && currentAtlas) {
    modals.openStarDrawer(node, currentAtlas);
  } else {
    modals.closeStarDrawer();
  }
});

window.addEventListener("hashchange", () => {
  void handleRoute(parseHash(window.location.hash));
});

void handleRoute(parseHash(window.location.hash));
