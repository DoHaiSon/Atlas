/**
 * Main client entry point for the full-bleed Atlas ``/`` world shell.
 *
 * Hydrates the static themed staged loading screen immediately, then lazily
 * imports ``createWorldKit`` (and Three.js) together with only the selected
 * world module. Coordinates URL hash sync, all four profile input modes,
 * local regroup/journal overrides, live language and theme switching, and
 * ``window.__atlasDebug`` helpers for end-to-end verification.
 */
import { APP_NAME } from "./config.js";
import { currentLang, detectLang, onLangChange, setLang, t } from "./i18n/index.js";
import { buildAnswers } from "./semantic/answers.js";
import { compareProfiles } from "./semantic/compare.js";
import { loadProfileInput } from "./semantic/input-loader.js";
import { applyTheme, nextTheme, storedTheme } from "./theme.js";
import { LoaderController } from "./ui/loader.js";
import { OverlayController } from "./ui/overlay.js";
import { ReadingPanel } from "./ui/reading-panel.js";
import { clampYear, createTimelineControl } from "./ui/timeline.js";
import { buildTimeline } from "./semantic/timeline.js";
import { HoverTip, RepoCard, cardData, tipData } from "./ui/repo-card.js";
import { TourCaption, buildTourSteps, createTour } from "./ui/tour.js";
import { WORLD_IDS, sendAnswersToWorld, validateWorldModule } from "./worlds/contract.js";
import { ignoreKey } from "./worlds/kit/interaction-model.js";
import {
  addJournalEntry,
  applyOverrides,
  clearLastProfile,
  compareTwoRepos,
  completeMission,
  generateMissions,
  getCompletedMissions,
  getJournal,
  getLastProfile,
  getRelatedRepos,
  moveRepoToCluster,
  removeJournalEntry,
  renameCluster,
  resetRegroups,
  setLastProfile,
  undoLastRegroup,
} from "./worlds/kit/verbs.js";
import {
  LAYOUT_SEED,
  WORLD_META,
  formatAtlasHash,
  parseAtlasHash,
  pickInitialSelection,
} from "./worlds/registry.js";

export const SAMPLE_PROFILES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];
export const DEFAULT_PROFILE = "DoHaiSon";

/**
 * Resolve the static asset base URL prefix ending with a forward slash.
 *
 * Returns
 * -------
 * Normalized base path string.
 */
function baseUrl() {
  const raw = import.meta.env?.BASE_URL || "./";
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/**
 * Persist the last viewed profile metadata in local storage when non-sensitive.
 *
 * Tokens are never included in the saved record.
 *
 * Parameters
 * ----------
 * profile
 *     GitHub username string.
 * source
 *     Input source label (``sample``, ``public``, ``token``, or ``file``).
 * world
 *     Active world identifier.
 */
function rememberLastProfile(profile, source, world) {
  if (!profile || source === "file") return;
  setLastProfile({
    username: profile,
    source: source === "token" ? "public" : source,
    world,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Download a blob as a file.
 *
 * Parameters
 * ----------
 * doc
 *     Document.
 * blob
 *     File contents.
 * name
 *     File name.
 */
function downloadBlob(doc, blob, name) {
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = name;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Fetch a bundled sample atlas JSON fixture by username.
 *
 * Parameters
 * ----------
 * username
 *     Sample GitHub username from ``SAMPLE_PROFILES``.
 * options
 *     Optional object accepting a custom ``fetchFn`` for tests.
 *
 * Returns
 * -------
 * Promise resolving to the parsed atlas object.
 */
export async function loadSampleAtlas(username, { fetchFn = globalThis.fetch } = {}) {
  const url = `${baseUrl()}data/${encodeURIComponent(username)}.atlas.json`;
  const response = await fetchFn(url);
  if (!response || !response.ok) {
    throw new Error(`Failed to fetch ${url} (${response ? response.status : "no response"})`);
  }
  const data = await response.json();
  if (!data || typeof data !== "object" || !Array.isArray(data.clusters)) {
    throw new Error(`Invalid atlas fixture for ${username}`);
  }
  return data;
}

/**
 * Determine whether a username matches one of the bundled sample profiles.
 *
 * Parameters
 * ----------
 * username
 *     Candidate username string.
 *
 * Returns
 * -------
 * Matched canonical sample name, or null when absent.
 */
function matchSample(username) {
  const needle = String(username || "").trim().toLowerCase();
  return SAMPLE_PROFILES.find((p) => p.toLowerCase() === needle) || null;
}

/**
 * Update document title and description metadata for the active language.
 */
function syncDocumentMeta() {
  document.title = APP_NAME;
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("meta.description"));
}

/**
 * Boot the full-bleed Atlas 3D world application inside a document.
 *
 * Parameters
 * ----------
 * doc
 *     Target document containing ``#world-stage``, ``#world-overlay``, and ``#atlas-loader``.
 *
 * Returns
 * -------
 * Promise resolving once the initial profile and world finish mounting.
 */
export async function startAtlasApp(doc) {
  const stageEl = doc.getElementById("world-stage");
  const overlayEl = doc.getElementById("world-overlay");
  const loaderEl = doc.getElementById("atlas-loader");
  if (!stageEl || !overlayEl || !loaderEl) return null;

  const loader = LoaderController(loaderEl);

  let theme = storedTheme(globalThis.localStorage);
  let kit = null;
  let wrappedKit = null;
  let activeWorldMod = null;
  let activeController = null;
  let activeAbort = null;
  let runSeq = 0;
  let lastRequest = null;
  let lastWrittenHash = "";
  let interaction = null;
  let lastPointer = null;

  const appState = {
    profile: DEFAULT_PROFILE,
    world: WORLD_IDS[0],
    source: "sample",
    quality: "medium",
    rateLimit: null,
    rawAtlas: null,
    atlas: null,
    selectedRepo: null,
    selectedArea: null,
    year: null,
    loading: true,
    compareA: null,
    compareB: null,
  };

  /**
   * Synchronize the browser URL hash with the current view (profile, world,
   * year, open repo or area, comparison pair) without recursive hashchange runs.
   */
  function syncHash(extra = {}) {
    const nextHash = formatAtlasHash({
      profile: appState.source === "file" ? null : appState.profile,
      world: appState.world,
      year: appState.year,
      repo: appState.selectedRepo,
      area: appState.selectedRepo ? null : appState.selectedArea,
      compareA: extra.compareA !== undefined ? extra.compareA : appState.compareA,
      compareB: extra.compareB !== undefined ? extra.compareB : appState.compareB,
    });
    if (!nextHash || nextHash === lastWrittenHash) return;
    lastWrittenHash = nextHash;
    try {
      globalThis.history?.replaceState?.(null, "", nextHash);
    } catch {
      globalThis.location.hash = nextHash;
    }
  }

  /**
   * Read per-profile journal notes, missions, and completed mission IDs.
   *
   * Parameters
   * ----------
   * atlas
   *     Effective atlas object after applying local overrides.
   *
   * Returns
   * -------
   * Object containing ``journal``, ``missions``, and ``completedMissions`` Set.
   */
  function readProfileActivity(atlas) {
    const username = atlas?.username || appState.profile;
    return {
      journal: getJournal(username),
      missions: atlas ? generateMissions(atlas) : [],
      completedMissions: new Set(getCompletedMissions(username)),
    };
  }

  /**
   * Push the latest application state into the overlay controller.
   */
  function pushOverlayState() {
    const activity = readProfileActivity(appState.atlas);
    overlay.update({
      atlas: appState.atlas,
      profile: appState.profile,
      world: appState.world,
      quality: appState.quality,
      theme,
      source: appState.source,
      rateLimit: appState.rateLimit,
      selectedRepo: appState.selectedRepo,
      answers: currentAnswers(),
      ...activity,
    });
    if (reading.isOpen()) reading.setAnswers(currentAnswers());
  }

  let answersCache = { atlas: null, answers: null };

  /**
   * Five plain-word answers for the loaded profile, cached per atlas.
   *
   * Returns
   * -------
   * answers
   *     Answers object, or null before a profile loads.
   */
  function currentAnswers() {
    const atlas = appState.atlas;
    if (!atlas) return null;
    if (answersCache.atlas !== atlas) {
      let answers = null;
      try {
        answers = buildAnswers(atlas, { referenceDate: atlas.generatedAt || new Date().toISOString() });
      } catch {
        answers = null;
      }
      answersCache = { atlas, answers };
    }
    return answersCache.answers;
  }

  let tour = null;

  /**
   * Start the guided tour over the five answers in the current world.
   */
  function startTour() {
    const answers = currentAnswers();
    if (!answers) return;
    tour?.stop("stop");
    const steps = buildTourSteps(answers);
    tour = createTour({
      steps,
      world: () => activeWorldMod,
      reducedMotion: Boolean(
        kit?.renderer?.reducedMotion ?? globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
      ),
      doc,
      ignore: tourCaption.element,
      onStep: (step, index, total) => {
        tourCaption.show(step, index, total);
        reading.focusSection(step.id);
      },
      onEnd: () => {
        tourCaption.hide();
        reading.clearFocus();
        tour = null;
      },
    });
    tour.start();
  }

  /**
   * Lazily initialize the shared Three.js WorldKit once after loader paint.
   *
   * Returns
   * -------
   * Wrapped kit object capturing the active character controller for joystick input.
   */
  async function ensureKit() {
    if (wrappedKit) return wrappedKit;
    const { createWorldKit } = await import("./worlds/kit/index.js");
    kit = createWorldKit(stageEl, {
      // Worlds that still pick on their own report clicks and hovers here.
      onSelectRepo: (repoName, meta) => {
        if (!repoName) return;
        showItem({ id: repoName, kind: "repo" }, meta);
      },
      onRegroupRepo: (repoName, clusterId) => {
        if (!repoName || clusterId === undefined || clusterId === null) return;
        moveRepoToCluster(appState.profile, repoName, clusterId);
        void refreshOverridesAndRemount();
      },
      onHoverRepo: (repoName) => {
        hoverItem(repoName ? { id: repoName, kind: "repo" } : null, lastPointer);
      },
      onHintUsed: () => {
        overlay.hideHint();
      },
    });
    interaction = kit.createInteraction({
      getWorld: () => activeWorldMod,
      onHover: (item, point) => hoverItem(item, point),
      onSelect: (item) => {
        // The world may already have opened it with details (kit.selectRepo).
        const open = card.current();
        if (open && open.id === item.id && open.kind === item.kind) return;
        showItem(item);
      },
      onClose: () => closeItem(),
      doc,
    });
    const stats = kit.renderer?.getStats?.();
    if (stats?.tier) appState.quality = stats.tier;

    wrappedKit = {
      ...kit,
      createCharacterController: (characterGroup, options) => {
        activeController = kit.createCharacterController(characterGroup, options);
        return activeController;
      },
    };
    return wrappedKit;
  }

  /**
   * Dispose the currently active world module before mounting another world.
   */
  function disposeActiveWorld() {
    if (activeWorldMod) {
      try {
        activeWorldMod.dispose();
      } catch {
        // Guard against partial disposal during rapid switches
      }
      activeWorldMod = null;
    }
    activeController = null;
    kit?.renderer?.clearScene?.();
  }

  /**
   * Mount a named world module for the active atlas.
   *
   * Parameters
   * ----------
   * worldId
   *     World identifier in ``WORLD_IDS``.
   * atlas
   *     Effective atlas data with overrides applied.
   * seq
   *     Monotonic request sequence number to abort stale mounts.
   *
   * Returns
   * -------
   * True when the world mounted cleanly, false if superseded.
   */
  async function mountWorld(worldId, atlas, seq) {
    const safeId = WORLD_IDS.includes(worldId) ? worldId : WORLD_IDS[0];
    const meta = WORLD_META[safeId];
    const activeKit = await ensureKit();
    if (seq !== runSeq) return false;

    disposeActiveWorld();
    const modNamespace = await meta.load();
    if (seq !== runSeq) return false;

    const worldMod = modNamespace.default ?? modNamespace;
    const validation = validateWorldModule(worldMod);
    if (!validation.ok) {
      throw new Error(`World module ${safeId} missing methods: ${validation.missing.join(", ")}`);
    }

    activeWorldMod = worldMod;
    activeWorldMod.init(atlas, LAYOUT_SEED, activeKit);
    activeWorldMod.updateQuality?.(appState.quality);
    if (atlas === appState.atlas) sendAnswersToWorld(activeWorldMod, currentAnswers());
    appState.world = safeId;
    interaction?.refresh();
    syncTimeline();
    return true;
  }

  let timelineCache = { atlas: null, timeline: null };

  /**
   * Show the timeline for worlds that can show a year, and hand them the year.
   */
  function syncTimeline() {
    const atlas = appState.atlas;
    if (!atlas || typeof activeWorldMod?.setYear !== "function") {
      timelineControl.enable(false);
      return;
    }
    if (timelineCache.atlas !== atlas) {
      let tl = null;
      try {
        tl = buildTimeline(atlas, [], null, { answers: currentAnswers() ?? undefined });
      } catch {
        tl = null;
      }
      timelineCache = { atlas, timeline: tl };
    }
    const tl = timelineCache.timeline;
    if (!tl?.years?.length) {
      timelineControl.enable(false);
      return;
    }
    const year = clampYear(tl.years, appState.year);
    appState.year = year === tl.years[tl.years.length - 1] ? null : year;
    timelineControl.setYears(tl.years, { estimated: tl.estimated });
    timelineControl.setYear(year);
    timelineControl.enable(true);
    activeWorldMod.setYear(year);
    interaction?.refresh();
  }

  /**
   * Rebuild and remount the active world after local regroup or rename edits.
   */
  async function refreshOverridesAndRemount() {
    if (!appState.rawAtlas) return;
    appState.atlas = applyOverrides(appState.rawAtlas);
    pushOverlayState();
    const seq = ++runSeq;
    try {
      await mountWorld(appState.world, appState.atlas, seq);
      if (appState.selectedRepo) activeWorldMod?.focusRepo?.(appState.selectedRepo);
    } catch {
      // Keep UI state intact if remount encounters a transient error
    }
  }

  /**
   * Run a full staged profile load across sample, public, token, or file modes.
   *
   * Parameters
   * ----------
   * request
   *     Request object with ``mode``, ``username``, ``token``, ``fileData``,
   *     ``includeForks``, ``world``, and an optional ``view`` ({ year, repo, area })
   *     to open once the world is up.
   */
  async function runLoad(request) {
    if (activeAbort) activeAbort.abort();
    const abortController = new AbortController();
    activeAbort = abortController;
    const seq = ++runSeq;
    lastRequest = { ...request };

    const targetWorld = WORLD_IDS.includes(request.world) ? request.world : appState.world;
    const displayName = request.mode === "file"
      ? (request.fileData?.username || "file")
      : (request.username || appState.profile);

    appState.loading = true;
    loader.show({
      username: displayName,
      world: targetWorld,
      onCancel: () => {
        abortController.abort();
      },
    });

    try {
      const result = await loadProfileInput(
        {
          mode: request.mode,
          username: request.username,
          token: request.token,
          fileData: request.fileData,
          includeForks: Boolean(request.includeForks),
          seed: LAYOUT_SEED,
          baseUrl: baseUrl(),
          disableEmbeddings: true,
        },
        {
          signal: abortController.signal,
          onStage: (stage, status, detail) => {
            if (seq !== runSeq) return;
            loader.setStage(stage, status, detail);
          },
        },
      );

      if (seq !== runSeq) return;

      appState.rawAtlas = result.atlas;
      appState.atlas = applyOverrides(result.atlas);
      appState.profile = result.atlas.username || displayName;
      appState.source = result.source;
      appState.rateLimit = result.rateLimit ?? result.atlas.rateLimit ?? null;
      appState.world = targetWorld;
      appState.selectedRepo = null;
      appState.selectedArea = null;
      appState.year = Number.isInteger(request.view?.year) ? request.view.year : null;
      card.hide();
      if (appState.rateLimit) loader.setRateLimit(appState.rateLimit);

      loader.setStage("world", "running");
      const mounted = await mountWorld(targetWorld, appState.atlas, seq);
      if (!mounted || seq !== runSeq) return;

      loader.setStage("world", "done");
      appState.loading = false;
      rememberLastProfile(appState.profile, appState.source, appState.world);
      syncHash();
      pushOverlayState();
      loader.hide();
      openView(request.view);
    } catch (err) {
      if (seq !== runSeq) return;
      appState.loading = false;
      const errObj = err?.name === "AbortError" ? { kind: "cancelled" } : err;
      loader.showError(errObj, {
        onRetry: () => {
          if (lastRequest) void runLoad(lastRequest);
        },
        onUseToken: () => {
          loader.hide();
          overlay.openLoadDrawer("token");
        },
        onDropFile: () => {
          loader.hide();
          overlay.openLoadDrawer("file");
        },
        onOpenSample: () => {
          void runLoad({ mode: "sample", username: DEFAULT_PROFILE, world: appState.world });
        },
      });
    } finally {
      if (activeAbort === abortController) activeAbort = null;
    }
  }

  /**
   * Switch to a different world module without re-fetching profile data.
   *
   * Parameters
   * ----------
   * worldId
   *     Target world id from ``WORLD_IDS``.
   * view
   *     Optional { year, repo, area } to open after the switch; by default the
   *     open repo or area stays open in the new world.
   */
  async function switchWorld(worldId, view = null) {
    if (!WORLD_IDS.includes(worldId)) return;
    if (!appState.atlas) return;
    const nextView = view || { year: appState.year, repo: appState.selectedRepo, area: appState.selectedArea };
    const seq = ++runSeq;
    appState.loading = true;
    loader.show({ username: appState.profile, world: worldId });
    loader.setStage("repos", "done");
    loader.setStage("readmes", "done");
    loader.setStage("grouping", "done");
    loader.setStage("world", "running");
    try {
      card.hide();
      tip.hide();
      const mounted = await mountWorld(worldId, appState.atlas, seq);
      if (!mounted || seq !== runSeq) return;
      appState.world = worldId;
      appState.loading = false;
      loader.setStage("world", "done");
      rememberLastProfile(appState.profile, appState.source, appState.world);
      appState.selectedRepo = null;
      appState.selectedArea = null;
      syncHash();
      pushOverlayState();
      loader.hide();
      openView(nextView);
    } catch (err) {
      if (seq !== runSeq) return;
      appState.loading = false;
      loader.showError(err, {
        onRetry: () => { void switchWorld(worldId, nextView); },
        onOpenSample: () => { void switchWorld(WORLD_IDS[0]); },
      });
    }
  }

  /**
   * Fetch or reuse an atlas for the 2-profile comparison modal.
   *
   * Parameters
   * ----------
   * username
   *     GitHub username to load for comparison.
   *
   * Returns
   * -------
   * Promise resolving to an AtlasData object.
   */
  async function loadForCompare(username) {
    const clean = String(username || "").trim();
    if (appState.atlas && appState.atlas.username.toLowerCase() === clean.toLowerCase()) {
      return appState.atlas;
    }
    const sampleName = matchSample(clean);
    const result = await loadProfileInput({
      mode: sampleName ? "sample" : "public",
      username: sampleName || clean,
      baseUrl: baseUrl(),
      disableEmbeddings: true,
    });
    return result.atlas;
  }

  /**
   * Run 2-profile comparison, update URL hash with ``#a=&b=``, and show results.
   *
   * Parameters
   * ----------
   * userA
   *     First GitHub username.
   * userB
   *     Second GitHub username.
   */
  async function runProfileComparison(userA, userB) {
    appState.compareA = userA;
    appState.compareB = userB;
    syncHash({ compareA: userA, compareB: userB });
    overlay.setComparison({ loading: true, error: null, result: null, compareA: userA, compareB: userB });
    try {
      const [atlasA, atlasB] = await Promise.all([loadForCompare(userA), loadForCompare(userB)]);
      const result = compareProfiles(atlasA, atlasB);
      overlay.setComparison({ loading: false, error: null, result });
    } catch (err) {
      overlay.setComparison({
        loading: false,
        result: null,
        error: err?.message || t("loader.error.network"),
      });
    }
  }

  const overlay = OverlayController(overlayEl, {
    onLoadProfile: (req) => {
      void runLoad({ ...req, world: appState.world });
    },
    onSwitchWorld: (worldId) => {
      void switchWorld(worldId);
    },
    onQualityChange: (tier) => {
      appState.quality = tier;
      kit?.renderer?.setQualityTier?.(tier);
      activeWorldMod?.updateQuality?.(tier);
      pushOverlayState();
    },
    onCycleTheme: () => {
      theme = nextTheme(theme);
      applyTheme(theme, doc, globalThis.localStorage);
      pushOverlayState();
    },
    onLangChange: (code) => {
      void setLang(code, { save: true });
    },
    onShare: () => {
      syncHash();
      return globalThis.location?.href || "";
    },
    onSaveImage: async () => {
      tip.hide();
      const blob = await kit?.renderer?.captureImage?.();
      if (!blob) return false;
      const parts = ["atlas", appState.profile, appState.world, appState.selectedRepo || appState.selectedArea];
      const name = parts.filter(Boolean).join("-").replace(/[^\w.-]+/g, "_");
      downloadBlob(doc, blob, `${name}.png`);
      return true;
    },
    onResetProfile: () => {
      clearLastProfile();
      appState.compareA = null;
      appState.compareB = null;
      const fresh = pickInitialSelection({ samples: [DEFAULT_PROFILE] });
      void runLoad({ mode: "sample", username: DEFAULT_PROFILE, world: fresh.world });
    },
    onSearch: (query) => {
      activeWorldMod?.setSearchFilter?.(query);
    },
    onSelectFromList: (repoName) => {
      card.hide();
      appState.selectedRepo = repoName;
      appState.selectedArea = null;
      activeWorldMod?.focusRepo?.(repoName);
      overlay.openRepo(repoName, "read");
      syncHash();
      pushOverlayState();
    },
    onFollowRepo: (fromRepo, targetRepo, relatedList) => {
      appState.selectedRepo = targetRepo;
      activeWorldMod?.highlightFollowPath?.(fromRepo, relatedList || []);
      activeWorldMod?.focusRepo?.(targetRepo);
      overlay.openRepo(targetRepo, "read");
      pushOverlayState();
    },
    onRenameCluster: (clusterId, label) => {
      renameCluster(appState.profile, clusterId, label);
      void refreshOverridesAndRemount();
    },
    onMoveRepo: (repoName, targetClusterId) => {
      moveRepoToCluster(appState.profile, repoName, targetClusterId);
      void refreshOverridesAndRemount();
    },
    onUndoRegroup: () => {
      undoLastRegroup(appState.profile);
      void refreshOverridesAndRemount();
    },
    onResetRegroups: () => {
      resetRegroups(appState.profile);
      void refreshOverridesAndRemount();
    },
    onAddNote: (entry) => {
      addJournalEntry(appState.profile, entry);
      pushOverlayState();
    },
    onRemoveNote: (entryId) => {
      removeJournalEntry(appState.profile, entryId);
      pushOverlayState();
    },
    onGoMission: (mission) => {
      const targetRepo = mission?.targetRepos?.[0] || null;
      if (targetRepo) {
        appState.selectedRepo = targetRepo;
        activeWorldMod?.focusRepo?.(targetRepo);
        overlay.openRepo(targetRepo, "read");
      }
      completeMission(appState.profile, mission.id, appState.atlas);
      pushOverlayState();
    },
    onCompareProfiles: (userA, userB) => {
      void runProfileComparison(userA, userB);
    },
    onToggleReading: (trigger) => {
      if (reading.isOpen()) {
        reading.close();
        return;
      }
      overlay.closePanel();
      reading.setAnswers(currentAnswers());
      reading.open(trigger);
    },
    onJoystickMove: (dx, dy) => {
      activeController?.setJoystickVector?.(dx, dy);
    },
    onHintUsed: () => {
      overlay.hideHint();
    },
    getRelatedRepos,
    compareTwoRepos,
  });

  const timelineControl = createTimelineControl(overlay.timelineHost ?? overlayEl, {
    onChange: (year) => {
      const years = timelineCache.timeline?.years ?? [];
      appState.year = year === years[years.length - 1] ? null : year;
      activeWorldMod?.setYear?.(year);
      interaction?.refresh();
      syncHash();
    },
  });

  const readingHost = doc.createElement("div");
  readingHost.className = "reading-host";
  overlayEl.appendChild(readingHost);
  const reading = ReadingPanel(readingHost, { doc, onStartTour: () => startTour() });
  const tourCaption = TourCaption(readingHost, () => tour?.stop("stop"));
  const tip = HoverTip(readingHost);
  const card = RepoCard(readingHost, {
    onDetails: (repoName) => {
      card.hide();
      overlay.openRepo(repoName, "read");
    },
    onPickRelated: (repoName) => openView({ repo: repoName }),
    onClose: () => {
      interaction?.close();
      closeItem();
    },
  });

  stageEl.addEventListener("pointermove", (e) => {
    lastPointer = { x: e.clientX, y: e.clientY };
  }, { passive: true });
  stageEl.addEventListener("pointerleave", () => tip.hide());

  /**
   * Show or hide the tooltip for an item under the pointer or keyboard focus.
   *
   * Parameters
   * ----------
   * item
   *     { id, kind } or null.
   * point
   *     Screen point { x, y }, or null to keep the tooltip where it is.
   */
  function hoverItem(item, point) {
    const data = item ? tipData(item, appState.atlas, currentAnswers()) : null;
    if (!data) {
      tip.hide();
      return;
    }
    tip.show(data, point);
  }

  /**
   * Open the card for a repo or area picked in the world.
   *
   * Parameters
   * ----------
   * item
   *     { id, kind }.
   * meta
   *     Optional world details; meta.related lists related repos for the card.
   *
   * Returns
   * -------
   * shown
   *     True when the item is known.
   */
  function showItem(item, meta = null) {
    const data = cardData(item, appState.atlas, currentAnswers(), meta);
    if (!data) return false;
    reading.close();
    overlay.closePanel();
    tip.hide();
    appState.selectedRepo = data.kind === "repo" ? data.id : null;
    appState.selectedArea = data.kind === "area" ? data.id : null;
    card.show(data);
    overlay.hideHint();
    syncHash();
    pushOverlayState();
    return true;
  }

  /** Close the card and clear the open repo or area from the link. */
  function closeItem() {
    if (!card.isOpen() && !appState.selectedRepo && !appState.selectedArea) return;
    card.hide();
    appState.selectedRepo = null;
    appState.selectedArea = null;
    syncHash();
    pushOverlayState();
  }

  /**
   * Open a shared view inside the mounted world: the repo or area it names.
   *
   * Parameters
   * ----------
   * view
   *     { year, repo, area } or null.
   */
  function openView(view) {
    if (!view) return;
    if (Number.isInteger(view.year)) appState.year = view.year;
    syncTimeline();
    const item = view.repo ? { id: view.repo, kind: "repo" } : view.area ? { id: view.area, kind: "area" } : null;
    if (!item) return;
    // The kit flies the camera when the world lists the item; else the world moves.
    if (interaction?.select(item.id)) return;
    if (!showItem(item)) return;
    if (item.kind === "repo") activeWorldMod?.focusRepo?.(item.id);
    else activeWorldMod?.focusArea?.(item.id);
  }

  doc.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !card.isOpen() || ignoreKey(e)) return;
    interaction?.close();
    closeItem();
  });

  // React to language switches in place without interrupting active runs
  onLangChange(() => {
    syncDocumentMeta();
    pushOverlayState();
  });

  // React to external hash changes (back/forward or pasted links)
  globalThis.window?.addEventListener("hashchange", () => {
    const rawHash = globalThis.location?.hash || "";
    if (!rawHash || rawHash === lastWrittenHash) return;
    lastWrittenHash = rawHash;
    const parsed = parseAtlasHash(rawHash);
    if (parsed.compareA && parsed.compareB) {
      appState.compareA = parsed.compareA;
      appState.compareB = parsed.compareB;
      overlay.openCompareModal();
      void runProfileComparison(parsed.compareA, parsed.compareB);
      return;
    }
    const view = { year: parsed.year, repo: parsed.repo, area: parsed.area };
    const sameProfile = !parsed.profile || parsed.profile.toLowerCase() === appState.profile.toLowerCase();
    if (sameProfile && parsed.world && WORLD_IDS.includes(parsed.world) && parsed.world !== appState.world) {
      void switchWorld(parsed.world, view);
    } else if (sameProfile) {
      if (!view.repo && !view.area) closeItem();
      openView(view);
    } else if (parsed.profile) {
      const sampleName = matchSample(parsed.profile);
      void runLoad({
        mode: sampleName ? "sample" : "public",
        username: sampleName || parsed.profile,
        world: parsed.world || appState.world,
        view,
      });
    }
  });

  // Expose debug helper for Playwright e2e verification
  if (globalThis.window) {
    globalThis.window.__atlasDebug = {
      getState: () => ({
        profile: appState.profile,
        world: appState.world,
        year: appState.year,
        selectedArea: appState.selectedArea,
        source: appState.source,
        quality: appState.quality,
        theme,
        lang: currentLang(),
        repoCount: appState.atlas?.nodes?.length || 0,
        clusterCount: appState.atlas?.clusters?.length || 0,
        selectedRepo: appState.selectedRepo,
        loading: appState.loading,
        activeWorldLoaded: Boolean(activeWorldMod),
      }),
      getMemoryStats: () => {
        const rendererStats = kit?.renderer?.getStats?.() || {};
        const worldStats = activeWorldMod?.getStats?.() || {};
        return {
          ...rendererStats,
          ...worldStats,
        };
      },
      switchWorld: (worldId) => switchWorld(worldId),
      openView: (view) => openView(view),
      cardOpen: () => card.isOpen(),
    };
  }

  // Pick initial profile/world/view immediately and paint themed loader before heavy imports
  const selection = pickInitialSelection({
    samples: SAMPLE_PROFILES,
    lastProfile: getLastProfile(),
    hash: globalThis.location?.hash || "",
  });
  appState.profile = selection.profile || DEFAULT_PROFILE;
  appState.world = selection.world;
  appState.compareA = selection.compareA;
  appState.compareB = selection.compareB;
  loader.setWorldTheme(selection.world);

  // Sync language in the background without delaying the loader paint
  void setLang(detectLang());

  // The token page blocks public-mode hosts, so it starts on a sample and asks for a token.
  const onTokenPage = doc.documentElement?.dataset?.access === "private";
  const initialSample = matchSample(appState.profile) || (onTokenPage ? DEFAULT_PROFILE : null);
  const firstLoad = runLoad({
    mode: initialSample ? "sample" : "public",
    username: initialSample || appState.profile,
    world: appState.world,
    view: { year: selection.year, repo: selection.repo, area: selection.area },
  });
  // Ask for the token right away; the sample world keeps loading behind the drawer.
  if (onTokenPage) overlay.openLoadDrawer("token");
  await firstLoad;

  if (selection.compareA && selection.compareB) {
    overlay.openCompareModal();
    void runProfileComparison(selection.compareA, selection.compareB);
  }

  return overlay;
}

if (typeof document !== "undefined" && document.getElementById("atlas-loader")) {
  void startAtlasApp(document);
}
