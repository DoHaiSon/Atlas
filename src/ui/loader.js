/**
 * Controller for the static themed staged loading screen (``#atlas-loader``).
 *
 * Updates the four loading stages (``repos``, ``readmes``, ``grouping``,
 * ``world``), the ``data-stage`` hint the CSS animation follows, progress bar percentage, GitHub API rate-limit readout, cancel
 * action, and recovery error card without blocking the first paint.
 */
import { bind, t } from "../i18n/index.js";
import { buildTokenCreationUrl, readProfileFile } from "../semantic/input-loader.js";
import { forgetToken, hasToken, holdToken } from "../semantic/token-memory.js";

const STAGES = ["repos", "readmes", "grouping", "world"];
const STAGE_WEIGHT = 25;
const DEFAULT_SAMPLES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];
const DEFAULT_EXPORT_CMD = [
  "curl -fsSL https://dohaison.github.io/Atlas/swarm.graphql -o swarm.graphql",
  "gh api graphql --paginate --slurp -F query=@swarm.graphql > swarm.json",
].join("\n");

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
 * Controller API with ``show``, ``showChoose``, ``hide``, ``setStage``,
 * ``setRateLimit``, ``setWorldTheme``, ``showError``, and ``destroy``.
 */
export function LoaderController(root) {
  if (!root) {
    return {
      show() {},
      showChoose() {},
      hide() {},
      setStage() {},
      setRateLimit() {},
      setWorldTheme() {},
      showError() {},
      destroy() {},
    };
  }

  const headingEl = root.querySelector('[data-role="heading"]');
  const subEl = root.querySelector(".loader-sub");
  const chooseEl = root.querySelector('[data-role="choose"]');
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
   *     World id (``zoning``).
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
    if (subEl) bind(subEl, "atlas.lead");
    if (chooseEl) {
      chooseEl.hidden = true;
      chooseEl.replaceChildren();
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
   *     Optional metadata object with ``done``, ``count``, ``clusters``, ``progress``, or ``rateLimit``.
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
      if (typeof detail?.done === "number" && typeof detail?.count === "number") {
        detailEl.textContent = `${detail.done}/${detail.count}`;
      } else if (typeof detail?.count === "number") {
        detailEl.textContent = String(detail.count);
      } else if (typeof detail?.clusters === "number") {
        detailEl.textContent = String(detail.clusters);
      } else {
        detailEl.textContent = "";
      }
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
   * Build a copy button for the offline GitHub CLI export command.
   *
   * Parameters
   * ----------
   * text
   *     Command string to copy to the clipboard.
   *
   * Returns
   * -------
   * Button element wired to clipboard copy with brief feedback.
   */
  function makeCopyBtn(text) {
    const btn = el("button", "btn btn-sm");
    btn.type = "button";
    bind(btn, "load.export_copy");
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard?.writeText?.(text);
        bind(btn, "load.export_copied");
        setTimeout(() => bind(btn, "load.export_copy"), 1600);
      } catch {
        // Ignore clipboard errors in restricted contexts
      }
    });
    return btn;
  }

  /**
   * Present the mandatory 3-mode profile selector inside the loading window.
   *
   * Parameters
   * ----------
   * options
   *     Configuration with ``defaultTab``, ``onTokenPage``, ``samples``,
   *     ``exportCmd``, ``onSubmitPublic``, ``onSubmitToken``, ``onSubmitFile``,
   *     and ``onSelectSample``.
   */
  function showChoose(options = {}) {
    activeCancel = null;
    root.hidden = false;
    root.dataset.state = "choose";
    root.setAttribute("aria-busy", "false");

    if (headingEl) bind(headingEl, "loader.choose.title");
    if (subEl) bind(subEl, "loader.choose.lead");
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.replaceChildren();
    }
    if (actionsEl) actionsEl.hidden = true;
    setRateLimit(null);

    if (!chooseEl) return;
    chooseEl.hidden = false;

    const samples = Array.isArray(options.samples) ? options.samples : DEFAULT_SAMPLES;
    const onTokenPage = Boolean(options.onTokenPage);
    const exportCmd = options.exportCmd || DEFAULT_EXPORT_CMD;
    let activeTab = ["public", "token", "file"].includes(options.defaultTab)
      ? options.defaultTab
      : onTokenPage
        ? "token"
        : "public";

    const render = () => {
      const wrap = document.createDocumentFragment();

      const tabList = el("div", "tab-row loader-choose-tabs");
      tabList.setAttribute("role", "tablist");
      const tabs = [
        ["public", "load.tab.public"],
        ["token", "load.tab.token"],
        ["file", "load.tab.file"],
      ];
      for (const [id, key] of tabs) {
        const btn = el("button", "tab-btn");
        btn.type = "button";
        btn.setAttribute("role", "tab");
        const selected = activeTab === id;
        btn.setAttribute("aria-selected", String(selected));
        if (selected) btn.classList.add("is-active");
        bind(btn, key);
        btn.addEventListener("click", () => {
          activeTab = id;
          render();
        });
        tabList.appendChild(btn);
      }
      wrap.appendChild(tabList);

      const panel = el("div", "tab-panel loader-choose-panel");
      panel.setAttribute("role", "tabpanel");

      if (activeTab === "public") {
        const form = el("form", "drawer-form loader-choose-form");
        const hint = el("p", "muted-note");
        bind(hint, "loader.choose.public_hint");

        const userLabel = el("label", "field-label");
        const userTitle = el("span");
        bind(userTitle, "load.username_label");
        const userInput = el("input", "text-input");
        userInput.type = "text";
        userInput.required = true;
        userInput.autocomplete = "username";
        userInput.spellcheck = false;
        bind(userInput, "load.username_placeholder", {}, "placeholder");
        userLabel.append(userTitle, userInput);

        const forksRow = el("label", "check-row");
        const forksCheck = el("input");
        forksCheck.type = "checkbox";
        forksCheck.checked = true;
        const forksText = el("span");
        bind(forksText, "load.forks_label");
        forksRow.append(forksCheck, forksText);

        const rateNote = el("p", "rate-pill");
        bind(rateNote, "load.rate_unknown");

        const submit = el("button", "btn primary");
        submit.type = "submit";
        bind(submit, "load.submit_public");

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          const username = userInput.value.trim();
          if (!username) return;
          options.onSubmitPublic?.({ username, includeForks: forksCheck.checked });
        });

        form.append(hint, userLabel, forksRow, rateNote, submit);
        panel.appendChild(form);

        if (samples.length > 0 && typeof options.onSelectSample === "function") {
          const sampleWrap = el("div", "sample-wrap loader-choose-samples");
          const sampleLabel = el("p", "mini-heading");
          bind(sampleLabel, "load.samples_label");
          const chipRow = el("div", "chip-row");
          for (const user of samples) {
            const chip = el("button", "chip");
            chip.type = "button";
            chip.textContent = `@${user}`;
            chip.addEventListener("click", () => options.onSelectSample(user));
            chipRow.appendChild(chip);
          }
          sampleWrap.append(sampleLabel, chipRow);
          panel.appendChild(sampleWrap);
        }
      } else if (activeTab === "token") {
        const hint = el("p", "muted-note");
        bind(hint, "loader.choose.token_hint");

        if (!onTokenPage) {
          const box = el("div", "drawer-form loader-choose-form");
          const note = el("p", "muted-note");
          bind(note, "load.token_moved");
          const openLink = el("a", "btn primary btn-link");
          openLink.href = "private.html";
          bind(openLink, "load.token_open");
          box.append(hint, note, openLink);
          panel.appendChild(box);
        } else {
          const form = el("form", "drawer-form loader-choose-form");
          const createLink = el("a", "btn btn-link");
          createLink.href = buildTokenCreationUrl();
          createLink.target = "_blank";
          createLink.rel = "noopener noreferrer";
          bind(createLink, "load.token_create");

          const allReposNote = el("p", "muted-note");
          bind(allReposNote, "load.token_all_repos");

          const tokLabel = el("label", "field-label");
          const tokTitle = el("span");
          bind(tokTitle, "load.token_label");
          const tokInput = el("input", "text-input");
          tokInput.type = "password";
          tokInput.required = !hasToken();
          tokInput.autocomplete = "off";
          tokInput.spellcheck = false;
          bind(tokInput, "load.token_placeholder", {}, "placeholder");
          tokLabel.append(tokTitle, tokInput);

          const forksRow = el("label", "check-row");
          const forksCheck = el("input");
          forksCheck.type = "checkbox";
          forksCheck.checked = true;
          const forksText = el("span");
          bind(forksText, "load.forks_label");
          forksRow.append(forksCheck, forksText);

          const memNote = el("p", "muted-note");
          bind(memNote, "load.token_note");
          const orgNote = el("p", "muted-note");
          bind(orgNote, "load.org_note");

          const btnRow = el("div", "loader-error-actions");
          const submit = el("button", "btn primary");
          submit.type = "submit";
          bind(submit, "load.submit_token");

          const forgetBtn = el("button", "btn");
          forgetBtn.type = "button";
          forgetBtn.disabled = !hasToken();
          bind(forgetBtn, "load.token_forget");
          forgetBtn.addEventListener("click", () => {
            forgetToken();
            tokInput.value = "";
            tokInput.required = true;
            forgetBtn.disabled = true;
          });
          btnRow.append(submit, forgetBtn);

          form.addEventListener("submit", (e) => {
            e.preventDefault();
            const typed = tokInput.value.trim();
            tokInput.value = "";
            if (typed) holdToken(typed);
            if (!hasToken()) return;
            options.onSubmitToken?.({ includeForks: forksCheck.checked });
          });

          form.append(hint, createLink, allReposNote, tokLabel, forksRow, memNote, orgNote, btnRow);
          panel.appendChild(form);
        }
      } else {
        let parsedFileData = null;
        const form = el("form", "drawer-form loader-choose-form");
        const hint = el("p", "muted-note");
        bind(hint, "loader.choose.file_hint");

        const dropzone = el("label", "dropzone");
        const fileInput = el("input", "visually-hidden");
        fileInput.type = "file";
        fileInput.accept = ".json,application/json";
        const dropText = el("span", "dropzone-text");
        bind(dropText, "load.file_drop");
        dropzone.append(fileInput, dropText);

        const validationBox = el("div", "validation-box");
        validationBox.hidden = true;

        const forksRow = el("label", "check-row");
        const forksCheck = el("input");
        forksCheck.type = "checkbox";
        forksCheck.checked = true;
        const forksText = el("span");
        bind(forksText, "load.forks_label");
        forksRow.append(forksCheck, forksText);

        const submit = el("button", "btn primary");
        submit.type = "submit";
        submit.disabled = true;
        bind(submit, "load.submit_file");

        const inspectFile = async (file) => {
          if (!file) return;
          validationBox.hidden = true;
          validationBox.replaceChildren();
          parsedFileData = null;
          submit.disabled = true;

          const check = readProfileFile(await file.text());
          if (!check.ok) {
            const msg = el("p", "validation-title", t("load.file_invalid"));
            const ul = el("ul", "validation-list");
            for (const errLine of check.errors) ul.appendChild(el("li", "", errLine));
            validationBox.append(msg, ul);
            validationBox.hidden = false;
            return;
          }
          if (check.warnings.length) {
            validationBox.append(el("p", "muted-note", check.warnings.join(" ")));
            validationBox.hidden = false;
          }

          parsedFileData = check.data;
          bind(dropText, "load.file_selected", { name: file.name });
          submit.disabled = false;
        };

        fileInput.addEventListener("change", () => void inspectFile(fileInput.files?.[0]));
        dropzone.addEventListener("dragover", (e) => {
          e.preventDefault();
          dropzone.classList.add("is-dragover");
        });
        dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
        dropzone.addEventListener("drop", (e) => {
          e.preventDefault();
          dropzone.classList.remove("is-dragover");
          void inspectFile(e.dataTransfer?.files?.[0]);
        });

        const exportBox = el("div", "export-box");
        const exportHead = el("div", "export-head");
        const exportTitle = el("p", "mini-heading");
        bind(exportTitle, "load.export_title");
        exportHead.append(exportTitle, makeCopyBtn(exportCmd));
        exportBox.append(exportHead);
        for (const line of exportCmd.split("\n")) {
          exportBox.appendChild(el("code", "export-cmd", line));
        }

        form.addEventListener("submit", (e) => {
          e.preventDefault();
          if (!parsedFileData) return;
          options.onSubmitFile?.({ fileData: parsedFileData, includeForks: forksCheck.checked });
        });

        form.append(hint, dropzone, validationBox, forksRow, submit, exportBox);
        panel.appendChild(form);
      }

      wrap.appendChild(panel);
      chooseEl.replaceChildren(wrap);
    };

    render();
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
    showChoose,
    hide,
    setStage,
    setRateLimit,
    setWorldTheme,
    showError,
    destroy,
  };
}
