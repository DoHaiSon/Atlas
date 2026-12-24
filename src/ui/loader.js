/**
 * Controller for the static themed staged loading screen (``#atlas-loader``).
 *
 * Updates the four loading stages (``repos``, ``readmes``, ``grouping``,
 * ``world``), the ``data-stage`` hint the CSS animation follows, progress bar percentage, GitHub API rate-limit readout, cancel
 * action, and recovery error card without blocking the first paint.
 */
import { bind, t } from "../i18n/index.js";

const STAGES = ["repos", "readmes", "grouping", "world"];
const STAGE_WEIGHT = 25;

/**
 * Create an HTML element with optional class name and text content.
 *
 * Parameters
 * ----------
 * tag
 *     Element tag name.
 * className
 *     Optional CSS class string.
 * text
 *     Optional text content.
 *
 * Returns
 * -------
 * Created DOM element.
 */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Create a controller bound to the ``#atlas-loader`` element.
 *
 * Parameters
 * ----------
 * root
 *     The ``#atlas-loader`` container element, or null in non-DOM contexts.
 *
 * Returns
 * -------
 * Controller API with ``show``, ``hide``, ``setStage``, ``setRateLimit``,
 * ``setWorldTheme``, ``showError``, and ``destroy``.
 */
export function LoaderController(root) {
  if (!root) {
    return {
      show() {},
      hide() {},
      setStage() {},
      setRateLimit() {},
      setWorldTheme() {},
      showError() {},
      destroy() {},
    };
  }

  const headingEl = root.querySelector('[data-role="heading"]');
  const progressEl = root.querySelector('[data-role="progress"]');
  const pctEl = root.querySelector('[data-role="pct"]');
  const rateEl = root.querySelector('[data-role="rate"]');
  const actionsEl = root.querySelector('[data-role="actions"]');
  const cancelBtn = root.querySelector('[data-role="cancel"]');
  const errorEl = root.querySelector('[data-role="error"]');

  const stageEls = new Map();
  for (const id of STAGES) {
    const node = root.querySelector(`[data-stage="${id}"]`);
    if (node) stageEls.set(id, node);
  }

  const stageState = new Map(STAGES.map((id) => [id, { status: "pending", progress: 0 }]));
  let activeCancel = null;

  /**
   * Bind the cancel button label to translations and wire clicks.
   */
  const onCancelClick = () => {
    if (typeof activeCancel === "function") activeCancel();
  };

  if (cancelBtn) {
    bind(cancelBtn, "action.cancel");
    cancelBtn.addEventListener("click", onCancelClick);
  }

  /**
   * Compute and paint the overall completion percentage.
   */
  function updateProgress() {
    let total = 0;
    for (const id of STAGES) {
      const entry = stageState.get(id);
      if (entry.status === "done") total += STAGE_WEIGHT;
      else if (entry.status === "running") {
        const sub = Number.isFinite(entry.progress) ? Math.max(0.2, Math.min(0.95, entry.progress)) : 0.5;
        total += STAGE_WEIGHT * sub;
      }
    }
    const pct = Math.max(8, Math.min(100, Math.round(total)));
    if (progressEl) {
      progressEl.max = 100;
      progressEl.value = pct;
    }
    if (pctEl) pctEl.textContent = `${pct}%`;
    root.dataset.stage = activeStage();
  }

  /**
   * Pick the stage the animation should highlight.
   *
   * Returns
   * -------
   * The running stage, else the first failed or pending one, else ``done``.
   */
  function activeStage() {
    for (const want of ["running", "failed", "pending"]) {
      const hit = STAGES.find((id) => stageState.get(id).status === want);
      if (hit) return hit;
    }
    return "done";
  }

  /**
   * Display the GitHub API remaining quota readout when available.
   *
   * Parameters
   * ----------
   * rateLimit
   *     Object containing numeric ``remaining`` and ``limit`` fields, or null.
   */
  function setRateLimit(rateLimit) {
    if (!rateEl) return;
    if (rateLimit && Number.isFinite(rateLimit.remaining) && Number.isFinite(rateLimit.limit)) {
      bind(rateEl, "loader.rate_limit", {
        remaining: rateLimit.remaining,
        limit: rateLimit.limit,
      });
      rateEl.hidden = false;
    } else {
      rateEl.hidden = true;
      rateEl.textContent = "";
    }
  }

  /**
   * Apply a world accent hint attribute to the loader backdrop.
   *
   * Parameters
   * ----------
   * worldId
   *     One of ``observatory``, ``library``, or ``zoning``.
   */
  function setWorldTheme(worldId) {
    if (worldId) root.dataset.world = String(worldId);
  }

  /**
   * Reveal the staged loader and reset all four stages to pending.
   *
   * Parameters
   * ----------
   * options
   *     Object with optional ``username``, ``world``, and ``onCancel`` callback.
   */
  function show({ username = "", world = "", onCancel = null } = {}) {
    activeCancel = onCancel;
    root.hidden = false;
    root.dataset.state = "loading";
    root.setAttribute("aria-busy", "true");
    if (world) setWorldTheme(world);

    if (headingEl) {
      if (username) bind(headingEl, "loader.heading", { username });
      else bind(headingEl, "atlas.title");
    }

    for (const id of STAGES) {
      stageState.set(id, { status: "pending", progress: 0 });
      const node = stageEls.get(id);
      if (node) {
        node.dataset.status = "pending";
        const detailEl = node.querySelector('[data-role="detail"]');
        if (detailEl) detailEl.textContent = "";
      }
    }

    if (errorEl) {
      errorEl.hidden = true;
      errorEl.replaceChildren();
    }
    if (actionsEl) actionsEl.hidden = false;
    if (cancelBtn) cancelBtn.disabled = typeof onCancel !== "function";
    setRateLimit(null);
    updateProgress();
  }

  /**
   * Update a single stage's status, optional detail note, and rate-limit badge.
   *
   * Parameters
   * ----------
   * stage
   *     Stage identifier (``repos``, ``readmes``, ``grouping``, or ``world``).
   * status
   *     Stage state (``pending``, ``running``, ``done``, or ``failed``).
   * detail
   *     Optional metadata object with ``count``, ``clusters``, ``progress``, or ``rateLimit``.
   */
  function setStage(stage, status, detail = {}) {
    if (!stageEls.has(stage)) return;
    const normStatus = ["pending", "running", "done", "failed"].includes(status) ? status : "running";
    const subProgress = Number(detail?.progress);
    stageState.set(stage, {
      status: normStatus,
      progress: Number.isFinite(subProgress) ? subProgress : normStatus === "done" ? 1 : 0.5,
    });

    const node = stageEls.get(stage);
    node.dataset.status = normStatus;

    const detailEl = node.querySelector('[data-role="detail"]');
    if (detailEl) {
      if (typeof detail?.count === "number") detailEl.textContent = String(detail.count);
      else if (typeof detail?.clusters === "number") detailEl.textContent = String(detail.clusters);
      else detailEl.textContent = "";
    }

    if (detail?.rateLimit) setRateLimit(detail.rateLimit);
    updateProgress();
  }

  /**
   * Hide the loader so the full-bleed 3D world takes over the viewport.
   */
  function hide() {
    activeCancel = null;
    root.dataset.state = "hidden";
    root.setAttribute("aria-busy", "false");
    root.hidden = true;
  }

  /**
   * Render a friendly error card offering recovery actions across input modes.
   *
   * Parameters
   * ----------
   * err
   *     Error object carrying optional ``kind``, ``errors``, and ``rateLimit``.
   * handlers
   *     Callbacks ``onRetry``, ``onUseToken``, ``onDropFile``, and ``onOpenSample``.
   */
  function showError(err, handlers = {}) {
    activeCancel = null;
    root.hidden = false;
    root.dataset.state = "error";
    root.setAttribute("aria-busy", "false");
    if (actionsEl) actionsEl.hidden = true;
    if (err?.rateLimit) setRateLimit(err.rateLimit);

    if (!errorEl) return;
    const knownKinds = new Set(["rate_limit", "not_found", "network", "auth", "invalid_file", "cancelled"]);
    const kind = knownKinds.has(err?.kind) ? err.kind : "network";

    const title = el("p", "loader-error-title");
    bind(title, "loader.error_title");

    const message = el("p", "loader-error-body");
    bind(message, `loader.error.${kind}`);

    const frag = document.createDocumentFragment();
    frag.append(title, message);

    if (kind === "invalid_file" && Array.isArray(err?.errors) && err.errors.length > 0) {
      const list = el("ul", "loader-error-list");
      for (const line of err.errors.slice(0, 6)) {
        list.appendChild(el("li", "", String(line)));
      }
      frag.appendChild(list);
    }

    const btnRow = el("div", "loader-error-actions");
    const addBtn = (key, fn, isPrimary = false) => {
      if (typeof fn !== "function") return;
      const btn = el("button", isPrimary ? "btn primary" : "btn");
      btn.type = "button";
      bind(btn, key);
      btn.addEventListener("click", fn);
      btnRow.appendChild(btn);
    };

    if (kind !== "cancelled") addBtn("loader.retry", handlers.onRetry, true);
    else addBtn("loader.retry", handlers.onRetry, false);

    addBtn("loader.try_token", handlers.onUseToken, kind === "rate_limit" || kind === "auth");
    addBtn("loader.try_file", handlers.onDropFile, kind === "invalid_file");
    addBtn("loader.try_sample", handlers.onOpenSample, kind === "cancelled" || kind === "not_found");

    if (btnRow.childElementCount > 0) frag.appendChild(btnRow);

    errorEl.replaceChildren(frag);
    errorEl.hidden = false;

    const statusLine = errorEl.querySelector(".btn");
    if (statusLine && typeof statusLine.focus === "function") {
      statusLine.setAttribute("aria-description", t(`loader.error.${kind}`));
    }
  }

  /**
   * Release event listeners owned by the loader controller.
   */
  function destroy() {
    if (cancelBtn) cancelBtn.removeEventListener("click", onCancelClick);
    activeCancel = null;
  }

  return {
    show,
    hide,
    setStage,
    setRateLimit,
    setWorldTheme,
    showError,
    destroy,
  };
}
