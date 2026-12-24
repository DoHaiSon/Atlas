/**
 * Shared timeline control: a year slider with Play and Pause.
 *
 * Keyboard: T shows or hides it, Space plays or pauses, the arrow keys step a
 * year while the slider has focus. main.js puts the year into shared links.
 */
import { bind, onLangChange } from "../i18n/index.js";
import "./timeline.css";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLAY_PATH = "M7 5v14l12-7z";
const PAUSE_PATH = "M7 5h4v14H7zM13 5h4v14h-4z";

/**
 * Milliseconds each year stays on screen while playing, so a whole history
 * takes about 12 seconds.
 *
 * Parameters
 * ----------
 * yearCount
 *     Number of years on the timeline.
 *
 * Returns
 * -------
 * ms
 *     Time per year step.
 */
export function playStepMs(yearCount) {
  const steps = Math.max(1, yearCount - 1);
  return Math.round(Math.max(450, Math.min(2500, 12000 / steps)));
}

/**
 * Keep a year inside the timeline.
 *
 * Parameters
 * ----------
 * years
 *     Ascending list of years.
 * year
 *     Wanted year, or null for the latest.
 *
 * Returns
 * -------
 * year
 *     A year from the list, or null when the list is empty.
 */
export function clampYear(years, year) {
  if (!Array.isArray(years) || years.length === 0) return null;
  const last = years[years.length - 1];
  const n = Number(year);
  if (year === null || year === undefined || !Number.isFinite(n)) return last;
  return Math.max(years[0], Math.min(last, Math.round(n)));
}

/**
 * Move a year by whole steps along the timeline.
 *
 * Parameters
 * ----------
 * years
 *     Ascending list of years.
 * year
 *     Current year.
 * delta
 *     Steps to move, negative goes back.
 *
 * Returns
 * -------
 * year
 *     The new year, kept inside the list.
 */
export function stepYear(years, year, delta) {
  const from = clampYear(years, year);
  if (from === null) return null;
  return clampYear(years, from + delta);
}

function icon(path) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVG_NS, "path");
  p.setAttribute("d", path);
  p.setAttribute("fill", "currentColor");
  svg.appendChild(p);
  return { svg, p };
}

function isTypingTarget(target) {
  const tag = target?.tagName;
  return Boolean(target?.isContentEditable) || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/**
 * Build the timeline control.
 *
 * Parameters
 * ----------
 * host
 *     Element to mount into.
 * options
 *     { onChange(year) } called when the visitor picks or plays a year.
 *
 * Returns
 * -------
 * control
 *     { setYears(years, { estimated }), setYear(year), year(), play(), pause(),
 *       isPlaying(), show(), hide(), toggle(), isOpen(), enable(on), dispose(), el }.
 */
export function createTimelineControl(host, { onChange = () => {} } = {}) {
  const doc = host.ownerDocument;
  const root = doc.createElement("div");
  root.className = "tl glass";
  root.setAttribute("role", "group");
  root.setAttribute("aria-keyshortcuts", "T");
  bind(root, "timeline.label", {}, "aria-label");
  root.hidden = true;

  const playBtn = doc.createElement("button");
  playBtn.type = "button";
  playBtn.className = "tl-play";
  const { svg, p: playPath } = icon(PLAY_PATH);
  playBtn.appendChild(svg);

  const range = doc.createElement("input");
  range.type = "range";
  range.className = "tl-range";
  range.step = "1";
  bind(range, "timeline.year", {}, "aria-label");

  const out = doc.createElement("output");
  out.className = "tl-year";

  const row = doc.createElement("div");
  row.className = "tl-row";
  row.append(playBtn, range, out);

  const note = doc.createElement("p");
  note.className = "tl-note";
  bind(note, "timeline.estimated");
  note.hidden = true;

  root.append(row, note);
  host.appendChild(root);

  let years = [];
  let current = null;
  let timer = null;
  let enabled = false;
  let open = true;

  const labelPlay = () => {
    const playing = timer !== null;
    playPath.setAttribute("d", playing ? PAUSE_PATH : PLAY_PATH);
    bind(playBtn, playing ? "timeline.pause" : "timeline.play", {}, "aria-label");
    bind(playBtn, playing ? "timeline.pause" : "timeline.play", {}, "title");
    playBtn.setAttribute("aria-pressed", playing ? "true" : "false");
  };

  const render = () => {
    if (current === null) return;
    range.value = String(current);
    range.setAttribute("aria-valuetext", String(current));
    out.textContent = String(current);
    const span = years.length > 1 ? years[years.length - 1] - years[0] : 1;
    root.style.setProperty("--tl-fill", `${years.length > 1 ? ((current - years[0]) / span) * 100 : 100}%`);
  };

  const pick = (year, notify = true) => {
    const next = clampYear(years, year);
    if (next === null || next === current) return;
    current = next;
    render();
    if (notify) onChange(current);
  };

  const pause = () => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
    labelPlay();
  };

  const play = () => {
    if (!enabled || years.length < 2 || timer !== null) return;
    if (current === years[years.length - 1]) pick(years[0]);
    timer = setInterval(() => {
      if (current >= years[years.length - 1]) {
        pause();
        return;
      }
      pick(current + 1);
      if (current >= years[years.length - 1]) pause();
    }, playStepMs(years.length));
    labelPlay();
  };

  const syncHidden = () => {
    root.hidden = !(enabled && open && years.length > 0);
    if (root.hidden) pause();
  };

  playBtn.addEventListener("click", () => (timer === null ? play() : pause()));
  range.addEventListener("input", () => {
    pause();
    pick(Number(range.value));
  });
  // Arrow keys on the slider step the year; keep them away from walking.
  root.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.stopPropagation();
      if (e.target !== range) {
        e.preventDefault();
        pause();
        pick(stepYear(years, current, e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 1));
      }
    }
  });

  const onKey = (e) => {
    if (!enabled || years.length === 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target) && e.target !== range) return;
    if (e.key === "t" || e.key === "T") {
      e.preventDefault();
      toggle();
      if (!root.hidden) range.focus({ preventScroll: true });
    } else if (e.key === " " && !root.hidden) {
      const tag = e.target?.tagName;
      if ((tag === "BUTTON" || tag === "A") && !root.contains(e.target)) return;
      e.preventDefault();
      if (timer === null) play();
      else pause();
    }
  };
  doc.addEventListener("keydown", onKey);
  const unsubLang = onLangChange(labelPlay);

  const show = () => {
    open = true;
    syncHidden();
  };
  const hide = () => {
    open = false;
    syncHidden();
  };
  const toggle = () => (open ? hide() : show());

  labelPlay();

  return {
    el: root,
    setYears(next, { estimated = false } = {}) {
      years = Array.isArray(next) ? next.slice() : [];
      range.min = String(years[0] ?? 0);
      range.max = String(years[years.length - 1] ?? 0);
      note.hidden = !estimated;
      current = clampYear(years, current);
      render();
      syncHidden();
    },
    setYear(year) {
      pick(year, false);
    },
    year: () => current,
    play,
    pause,
    isPlaying: () => timer !== null,
    show,
    hide,
    toggle,
    isOpen: () => !root.hidden,
    enable(on) {
      enabled = Boolean(on);
      syncHidden();
    },
    dispose() {
      pause();
      doc.removeEventListener("keydown", onKey);
      unsubLang();
      root.remove();
    },
  };
}
