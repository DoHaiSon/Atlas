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
import { TourCaption, buildTourSteps, createTour } from "./ui/tour.js";
import { WORLD_IDS, sendAnswersToWorld, validateWorldModule } from "./worlds/contract.js";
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
  WORLD_META,
  formatAtlasHash,
  parseAtlasHash,
  pickInitialSelection,
  rerollWorld,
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
 * seed
 *     Active hexadecimal seed string.
 */
function rememberLastProfile(profile, source, world, seed) {
  if (!profile || source === "file") return;
  setLastProfile({
    username: profile,
    source: source === "token" ? "public" : source,
    world,
    seed,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Parse a hexadecimal seed string into an unsigned 32-bit integer.
 *
 * Parameters
 * ----------
 * seedHex
 *     Hexadecimal seed string or numeric value.
 *
 * Returns
 * -------
 * Unsigned 32-bit seed integer.
 */
function parseSeed(seedHex) {
  if (typeof seedHex === "number" && Number.isFinite(seedHex)) return seedHex >>> 0;
  const parsed = parseInt(String(seedHex || "2a"), 16);
  return Number.isFinite(parsed) ? parsed >>> 0 : 42;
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

  const appState = {
    profile: DEFAULT_PROFILE,
    world: WORLD_IDS[0],
    seed: "0000002a",
    seedInt: 42,
    source: "sample",
    quality: "medium",
    rateLimit: null,
    rawAtlas: null,
    atlas: null,
    selectedRepo: null,
    loading: true,
    compareA: null,
    compareB: null,
  };

  /**
   * Synchronize the browser URL hash with the active profile, world, seed,
   * and optional comparison pair without triggering recursive hashchange runs.
   */
  function syncHash(extra = {}) {
    const nextHash = formatAtlasHash({
      profile: appState.source === "file" ? null : appState.profile,
      world: appState.world,
      seed: appState.seed,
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
      seed: appState.seed,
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
      onSelectRepo: (repoName) => {
        if (!repoName) return;
        reading.close();
        appState.selectedRepo = repoName;
        overlay.openRepo(repoName, "read");
        pushOverlayState();
      },
      onHoverRepo: () => {},
      onHintUsed: () => {
        overlay.hideHint();
      },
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
   * Mount a named world module for the active atlas and seed.
   *
   * Parameters
   * ----------
   * worldId
   *     World identifier in ``WORLD_IDS``.
   * atlas
   *     Effective atlas data with overrides applied.
   * seedInt
   *     Unsigned 32-bit deterministic seed integer.
   * seq
   *     Monotonic request sequence number to abort stale mounts.
   *
   * Returns
   * -------
   * True when the world mounted cleanly, false if superseded.
   */
  async function mountWorld(worldId, atlas, seedInt, seq) {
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
    activeWorldMod.init(atlas, seedInt, activeKit);
    activeWorldMod.updateQuality?.(appState.quality);
    if (atlas === appState.atlas) sendAnswersToWorld(activeWorldMod, currentAnswers());
    appState.world = safeId;
    return true;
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
      await mountWorld(appState.world, appState.atlas, appState.seedInt, seq);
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
   *     ``includeForks``, ``world``, ``seed``, and ``seedInt``.
   */
  async function runLoad(request) {
    if (activeAbort) activeAbort.abort();
    const abortController = new AbortController();
    activeAbort = abortController;
    const seq = ++runSeq;
    lastRequest = { ...request };

    const targetWorld = WORLD_IDS.includes(request.world) ? request.world : appState.world;
    const targetSeed = request.seed || appState.seed;
    const targetSeedInt = request.seedInt !== undefined ? request.seedInt : parseSeed(targetSeed);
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
          seed: targetSeedInt,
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
      appState.seed = targetSeed;
      appState.seedInt = targetSeedInt;
      appState.selectedRepo = null;
      if (appState.rateLimit) loader.setRateLimit(appState.rateLimit);

      loader.setStage("world", "running");
      const mounted = await mountWorld(targetWorld, appState.atlas, targetSeedInt, seq);
      if (!mounted || seq !== runSeq) return;

      loader.setStage("world", "done");
      appState.loading = false;
      rememberLastProfile(appState.profile, appState.source, appState.world, appState.seed);
      syncHash();
      pushOverlayState();
      loader.hide();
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
          void runLoad({
            mode: "sample",
            username: DEFAULT_PROFILE,
            world: appState.world,
            seed: appState.seed,
            seedInt: appState.seedInt,
          });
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
   * seedOverride
   *     Optional hexadecimal seed string or integer.
   */
  async function switchWorld(worldId, seedOverride = null) {
    if (!WORLD_IDS.includes(worldId)) return;
    if (!appState.atlas) return;
    const nextSeed = seedOverride !== null ? String(seedOverride) : appState.seed;
    const nextSeedInt = parseSeed(nextSeed);
    const seq = ++runSeq;
    appState.loading = true;
    loader.show({ username: appState.profile, world: worldId });
    loader.setStage("repos", "done");
    loader.setStage("readmes", "done");
    loader.setStage("grouping", "done");
    loader.setStage("world", "running");
    try {
      const mounted = await mountWorld(worldId, appState.atlas, nextSeedInt, seq);
      if (!mounted || seq !== runSeq) return;
      appState.world = worldId;
      appState.seed = nextSeed;
      appState.seedInt = nextSeedInt;
      appState.loading = false;
      loader.setStage("world", "done");
      rememberLastProfile(appState.profile, appState.source, appState.world, appState.seed);
      syncHash();
      pushOverlayState();
      loader.hide();
    } catch (err) {
      if (seq !== runSeq) return;
      appState.loading = false;
      loader.showError(err, {
        onRetry: () => { void switchWorld(worldId, nextSeed); },
        onOpenSample: () => { void switchWorld(WORLD_IDS[0], nextSeed); },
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
      void runLoad({
        ...req,
        world: appState.world,
        seed: appState.seed,
        seedInt: appState.seedInt,
      });
    },
    onNewWorld: () => {
      const next = rerollWorld({ currentWorld: appState.world });
      void switchWorld(next.world, next.seed);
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
    onResetProfile: () => {
      clearLastProfile();
      appState.compareA = null;
      appState.compareB = null;
      const fresh = rerollWorld({ currentWorld: null });
      void runLoad({
        mode: "sample",
        username: DEFAULT_PROFILE,
        world: fresh.world,
        seed: fresh.seed,
        seedInt: fresh.seedInt,
      });
    },
    onSearch: (query) => {
      activeWorldMod?.setSearchFilter?.(query);
    },
    onSelectFromList: (repoName) => {
      appState.selectedRepo = repoName;
      activeWorldMod?.focusRepo?.(repoName);
      overlay.openRepo(repoName, "read");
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

  const readingHost = doc.createElement("div");
  readingHost.className = "reading-host";
  overlayEl.appendChild(readingHost);
  const reading = ReadingPanel(readingHost, { doc, onStartTour: () => startTour() });
  const tourCaption = TourCaption(readingHost, () => tour?.stop("stop"));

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
    const sameProfile = !parsed.profile || parsed.profile.toLowerCase() === appState.profile.toLowerCase();
    if (sameProfile && parsed.world && WORLD_IDS.includes(parsed.world)) {
      void switchWorld(parsed.world, parsed.seed || appState.seed);
    } else if (parsed.profile) {
      const sampleName = matchSample(parsed.profile);
      void runLoad({
        mode: sampleName ? "sample" : "public",
        username: sampleName || parsed.profile,
        world: parsed.world || appState.world,
        seed: parsed.seed || appState.seed,
        seedInt: parsed.seed ? parseSeed(parsed.seed) : appState.seedInt,
      });
    }
  });

  // Expose debug helper for Playwright e2e verification
  if (globalThis.window) {
    globalThis.window.__atlasDebug = {
      getState: () => ({
        profile: appState.profile,
        world: appState.world,
        seed: appState.seed,
        seedInt: appState.seedInt,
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
      switchWorld: (worldId, seedHex = null) => switchWorld(worldId, seedHex),
    };
  }

  // Pick initial profile/world/seed immediately and paint themed loader before heavy imports
  const selection = pickInitialSelection({
    samples: SAMPLE_PROFILES,
    lastProfile: getLastProfile(),
    hash: globalThis.location?.hash || "",
  });
  appState.profile = selection.profile || DEFAULT_PROFILE;
  appState.world = selection.world;
  appState.seed = selection.seed;
  appState.seedInt = selection.seedInt;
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
    seed: appState.seed,
    seedInt: appState.seedInt,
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
