/**
 * Guided tour: steps through the five answers, one caption each, and moves
 * focus in the current world through the world module's own methods
 * (focusArea, highlightRepo, highlightFollowPath; focusRepo when the newer
 * ones are missing). Stops on Esc or any other input.
 * With reduced motion the camera stays put; only the highlight changes.
 */
import { t } from "../i18n/index.js";

export const STEP_MS = 12000;

/**
 * Join names into a short plain list ("A, B and C").
 *
 * Parameters
 * ----------
 * names
 *     Names to join.
 *
 * Returns
 * -------
 * text
 *     Joined text in the current language.
 */
function joinNames(names) {
  if (names.length <= 1) return names.join("");
  return t("tour.join", { list: names.slice(0, -1).join(", "), last: names[names.length - 1] });
}

/**
 * Build the five tour steps from the answers, in answer order.
 *
 * Parameters
 * ----------
 * answers
 *     Answers object from buildAnswers.
 *
 * Returns
 * -------
 * steps
 *     { id, caption, focus: repo name or null, areaId: area to show or null,
 *       repos: repo names to highlight }[].
 */
export function buildTourSteps(answers) {
  const areas = answers.areas.slice(0, 3);
  const areaRepos = areas.map((a) => a.bestRepo).filter(Boolean);

  const picks = answers.startHere;
  const first = picks[0];

  const active = answers.activity.repos.filter((r) => r.state === "active");
  const activeRepos = active.slice(0, 5).map((r) => r.repo);

  const langs = new Map();
  for (const entry of answers.stack) {
    for (const lang of entry.languages) {
      const prev = langs.get(lang.name) ?? { name: lang.name, count: 0, repos: [] };
      prev.count += lang.repoCount;
      prev.repos.push(...lang.repos);
      langs.set(lang.name, prev);
    }
  }
  const topLangs = [...langs.values()].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1)).slice(0, 3);
  const langRepos = topLangs.map((l) => l.repos[0]).filter(Boolean);

  const tidyRepos = [...new Set(answers.tidy.map((i) => i.repo))];

  return [
    {
      id: "areas",
      caption: areas.length
        ? t("tour.areas", { areas: joinNames(areas.map((a) => a.name)) })
        : t("tour.areas_none"),
      focus: areaRepos[0] ?? null,
      areaId: areas[0]?.id ?? null,
      repos: areaRepos,
    },
    {
      id: "start",
      caption: first ? t("tour.start", { repo: first.repo }) : t("rp.start.none"),
      focus: first?.repo ?? null,
      areaId: null,
      repos: picks.map((p) => p.repo),
    },
    {
      id: "active",
      caption: active.length
        ? t("tour.active", { n: active.length, repo: active[0].repo })
        : t("rp.active.none"),
      focus: active[0]?.repo ?? null,
      areaId: null,
      repos: activeRepos,
    },
    {
      id: "stack",
      caption: topLangs.length ? t("tour.stack", { langs: joinNames(topLangs.map((l) => l.name)) }) : t("rp.stack.none"),
      focus: langRepos[0] ?? null,
      areaId: null,
      repos: langRepos,
    },
    {
      id: "tidy",
      caption: tidyRepos.length ? t("tour.tidy", { n: tidyRepos.length }) : t("rp.tidy.none"),
      focus: tidyRepos[0] ?? null,
      areaId: null,
      repos: tidyRepos.slice(0, 5),
    },
  ];
}

/**
 * Point the world at one tour step: the area when the world can show areas,
 * otherwise the step's repo. Uses the newer contract methods when present and
 * falls back to focusRepo.
 *
 * Parameters
 * ----------
 * mod
 *     Active world module.
 * step
 *     Tour step from buildTourSteps.
 * moveCamera
 *     False with reduced motion: highlight only, the camera stays put.
 */
export function moveFocus(mod, step, moveCamera) {
  const hasArea = step.areaId !== null && step.areaId !== undefined;
  if (moveCamera && hasArea && typeof mod.focusArea === "function") {
    mod.focusArea(step.areaId);
    if (step.focus) mod.highlightRepo?.(step.focus, { moveCamera: false });
    return;
  }
  if (!step.focus) return;
  if (typeof mod.highlightRepo === "function") {
    mod.highlightRepo(step.focus, { moveCamera });
  } else if (moveCamera) {
    mod.focusRepo?.(step.focus);
  }
}

/**
 * Run a guided tour.
 *
 * Parameters
 * ----------
 * options
 *     steps: from buildTourSteps.
 *     world: () => active world module or null (all its focus methods are optional).
 *     reducedMotion: true to skip camera moves.
 *     onStep(step, index, total): called when a step starts.
 *     onEnd(reason): called once with "done", "esc", "input" or "stop".
 *     doc: document to listen on for input (defaults to the global document).
 *     ignore: element whose own clicks do not stop the tour (the caption box).
 *     stepMs: time per step (defaults to STEP_MS).
 *     setTimer / clearTimer: timer functions (default setTimeout / clearTimeout).
 *
 * Returns
 * -------
 * tour
 *     { start(), stop(reason), next(), index(), running() }.
 */
export function createTour(options) {
  const {
    steps,
    world = () => null,
    reducedMotion = false,
    onStep = () => {},
    onEnd = () => {},
    doc = globalThis.document,
    ignore = null,
    stepMs = STEP_MS,
    setTimer = globalThis.setTimeout.bind(globalThis),
    clearTimer = globalThis.clearTimeout.bind(globalThis),
  } = options;

  let current = -1;
  let timer = null;
  let running = false;

  const inIgnore = (target) => Boolean(ignore && target && ignore.contains?.(target));

  const onKey = (e) => {
    if (e.key === "Escape") {
      stop("esc");
      return;
    }
    if (e.key === "Tab" || e.key === "Shift") return;
    if (inIgnore(e.target) && (e.key === "Enter" || e.key === " ")) return;
    stop("input");
  };
  const onPointer = (e) => {
    if (inIgnore(e.target)) return;
    stop("input");
  };

  function listen(on) {
    if (!doc) return;
    const method = on ? "addEventListener" : "removeEventListener";
    doc[method]("keydown", onKey, true);
    doc[method]("pointerdown", onPointer, true);
    doc[method]("wheel", onPointer, { capture: true, passive: true });
    doc[method]("touchstart", onPointer, { capture: true, passive: true });
  }

  function show(index) {
    current = index;
    const step = steps[index];
    const mod = world();
    if (mod) {
      try {
        moveFocus(mod, step, !reducedMotion);
        mod.highlightFollowPath?.(step.repos);
      } catch {
        // A world mid-switch may refuse; the caption still shows
      }
    }
    onStep(step, index, steps.length);
    timer = setTimer(next, stepMs);
  }

  function next() {
    if (!running) return;
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (current + 1 >= steps.length) {
      stop("done");
      return;
    }
    show(current + 1);
  }

  function stop(reason = "stop") {
    if (!running) return;
    running = false;
    if (timer !== null) clearTimer(timer);
    timer = null;
    listen(false);
    try {
      world()?.highlightFollowPath?.([]);
    } catch {
      // Ignore a world that is already gone
    }
    onEnd(reason);
  }

  return {
    start() {
      if (running || steps.length === 0) return;
      running = true;
      current = -1;
      listen(true);
      show(0);
    },
    stop,
    next,
    index: () => current,
    running: () => running,
  };
}

/**
 * Caption box for the tour: step count, caption and a Stop button.
 * The caption is a polite live region so screen readers hear each step.
 *
 * Parameters
 * ----------
 * host
 *     Element the box is mounted into.
 * onStop
 *     Called when the Stop button is pressed.
 *
 * Returns
 * -------
 * caption
 *     { element, show(step, index, total), hide() }.
 */
export function TourCaption(host, onStop) {
  const doc = host.ownerDocument;
  const box = doc.createElement("div");
  box.className = "tour-caption glass";
  box.hidden = true;
  const count = doc.createElement("span");
  count.className = "tour-count";
  const text = doc.createElement("p");
  text.className = "tour-text";
  text.setAttribute("role", "status");
  text.setAttribute("aria-live", "polite");
  const stopBtn = doc.createElement("button");
  stopBtn.type = "button";
  stopBtn.className = "btn btn-sm tour-stop";
  stopBtn.addEventListener("click", () => onStop());
  box.append(count, text, stopBtn);
  host.appendChild(box);

  return {
    element: box,
    show(step, index, total) {
      box.hidden = false;
      count.textContent = t("tour.count", { n: index + 1, total });
      text.textContent = step.caption;
      stopBtn.textContent = t("tour.stop");
      if (!box.contains(doc.activeElement)) stopBtn.focus({ preventScroll: true });
    },
    hide() {
      box.hidden = true;
    },
  };
}
