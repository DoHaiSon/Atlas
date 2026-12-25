/**
 * Shared timeline control: a month slider with Play, Pause and a speed button.
 *
 * Keyboard: T shows or hides it, Space plays or pauses, the arrow keys step a
 * month (Page Up / Page Down a year) while the slider has focus. Times are
 * months as fractions of a year (semantic/months.js); main.js puts the month
 * into shared links.
 */
import { bind, currentLang, onLangChange } from "../i18n/index.js";
import { monthLabel } from "../semantic/months.js";
import "./timeline.css";

const SVG_NS = "http://www.w3.org/2000/svg";
const PLAY_PATH = "M7 5v14l12-7z";
const PAUSE_PATH = "M7 5h4v14H7zM13 5h4v14h-4z";

/** Play speeds the speed button cycles through. */
export const SPEEDS = Object.freeze([1, 2, 4]);

/**
 * Milliseconds each month stays on screen while playing at normal speed:
 * about ten years take 75 seconds, short histories go no slower than 0.9 s
 * a month.
 *
 * Parameters
 * ----------
 * count
 *     Number of months on the timeline.
 *
 * Returns
 * -------
 * ms
 *     Time per step.
 */
export function playStepMs(count) {
  const steps = Math.max(1, count - 1);
  return Math.round(Math.max(120, Math.min(900, 75000 / steps)));
}

/**
 * Keep a time on the timeline: the nearest month in the list.
 *
 * Parameters
 * ----------
 * times
 *     Ascending list of times (months or years).
 * time
 *     Wanted time, or null for the latest.
 *
 * Returns
 * -------
 * time
 *     A time from the list, or null when the list is empty.
 */
export function clampYear(times, time) {
  const i = indexOf(times, time);
  return i < 0 ? null : times[i];
}

/**
 * Move a time by whole steps along the timeline.
 *
 * Parameters
 * ----------
 * times
 *     Ascending list of times.
 * time
 *     Current time.
 * delta
 *     Steps to move, negative goes back.
 *
 * Returns
 * -------
 * time
 *     The new time, kept inside the list.
 */
export function stepYear(times, time, delta) {
  const i = indexOf(times, time);
  if (i < 0) return null;
  return times[Math.max(0, Math.min(times.length - 1, i + Math.round(delta)))];
}

function indexOf(times, time) {
  if (!Array.isArray(times) || times.length === 0) return -1;
  const n = Number(time);
  if (time === null || time === undefined || time === "" || !Number.isFinite(n)) return times.length - 1;
  if (n <= times[0]) return 0;
  if (n >= times[times.length - 1]) return times.length - 1;
  let best = 0;
  for (let i = 1; i < times.length; i += 1) if (Math.abs(times[i] - n) < Math.abs(times[best] - n)) best = i;
  return best;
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
 *     { onChange(time) } called when the visitor picks or plays a month.
 *
 * Returns
 * -------
 * control
 *     { setYears(times, { estimated, monthly }), setYear(time), year(), play(), pause(),
 *       isPlaying(), speed(), setSpeed(x), show(), hide(), toggle(), isOpen(), enable(on),
 *       dispose(), el }. With monthly the label reads like "Mar 2021", else the year.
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
  range.min = "0";
  bind(range, "timeline.year", {}, "aria-label");

  const out = doc.createElement("output");
  out.className = "tl-year";

  const speedBtn = doc.createElement("button");
  speedBtn.type = "button";
  speedBtn.className = "tl-speed";
  bind(speedBtn, "timeline.speed", {}, "aria-label");
  bind(speedBtn, "timeline.speed", {}, "title");

  const row = doc.createElement("div");
  row.className = "tl-row";
  row.append(playBtn, range, out, speedBtn);

  const note = doc.createElement("p");
  note.className = "tl-note";
  bind(note, "timeline.estimated");
  note.hidden = true;

  root.append(row, note);
  host.appendChild(root);

  let times = [];
  let monthly = false;
  let index = -1;
  let timer = null;
  let enabled = false;
  let open = true;
  let speed = 1;

  const current = () => (index >= 0 ? times[index] : null);
  const label = (t) => (monthly ? monthLabel(t, currentLang()) : String(t));

  const labelPlay = () => {
    const playing = timer !== null;
    playPath.setAttribute("d", playing ? PAUSE_PATH : PLAY_PATH);
    bind(playBtn, playing ? "timeline.pause" : "timeline.play", {}, "aria-label");
    bind(playBtn, playing ? "timeline.pause" : "timeline.play", {}, "title");
    playBtn.setAttribute("aria-pressed", playing ? "true" : "false");
  };

  const render = () => {
    speedBtn.textContent = `\u00d7${speed}`;
    speedBtn.hidden = times.length < 2;
    if (index < 0) return;
    const text = label(times[index]);
    range.value = String(index);
    range.setAttribute("aria-valuetext", text);
    out.textContent = text;
    root.style.setProperty("--tl-fill", `${times.length > 1 ? (index / (times.length - 1)) * 100 : 100}%`);
  };

  const pickIndex = (next, notify = true) => {
    if (times.length === 0) return;
    const i = Math.max(0, Math.min(times.length - 1, Math.round(next)));
    if (i === index) return;
    index = i;
    render();
    if (notify) onChange(times[index]);
  };

  const pause = () => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
    labelPlay();
  };

  const startTimer = () => {
    timer = setInterval(() => {
      if (index >= times.length - 1) {
        pause();
        return;
      }
      pickIndex(index + 1);
      if (index >= times.length - 1) pause();
    }, Math.round(playStepMs(times.length) / speed));
  };

  const play = () => {
    if (!enabled || times.length < 2 || timer !== null) return;
    if (index === times.length - 1) pickIndex(0);
    startTimer();
    labelPlay();
  };

  const setSpeed = (x) => {
    speed = SPEEDS.includes(Number(x)) ? Number(x) : 1;
    render();
    if (timer !== null) {
      clearInterval(timer);
      startTimer();
    }
  };

  const syncHidden = () => {
    root.hidden = !(enabled && open && times.length > 0);
    if (root.hidden) pause();
  };

  playBtn.addEventListener("click", () => (timer === null ? play() : pause()));
  speedBtn.addEventListener("click", () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]));
  range.addEventListener("input", () => {
    pause();
    pickIndex(Number(range.value));
  });
  // Arrow keys step a month, Page Up / Page Down a year; keep them away from the page.
  root.addEventListener("keydown", (e) => {
    const back = e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "PageDown";
    const fwd = e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "PageUp";
    if (!back && !fwd) return;
    e.stopPropagation();
    const big = e.key === "PageUp" || e.key === "PageDown";
    if (e.target !== range || big) {
      e.preventDefault();
      pause();
      pickIndex(index + (back ? -1 : 1) * (big && monthly ? 12 : 1));
    }
  });

  const onKey = (e) => {
    if (!enabled || times.length === 0 || e.ctrlKey || e.metaKey || e.altKey) return;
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
  const unsubLang = onLangChange(() => {
    labelPlay();
    render();
  });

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
  render();

  return {
    el: root,
    setYears(next, { estimated = false, monthly: isMonthly = false } = {}) {
      const before = current();
      times = Array.isArray(next) ? next.slice() : [];
      monthly = Boolean(isMonthly);
      range.max = String(Math.max(0, times.length - 1));
      note.hidden = !estimated;
      index = times.length ? times.indexOf(clampYear(times, before)) : -1;
      render();
      syncHidden();
    },
    setYear(time) {
      const t = clampYear(times, time);
      if (t !== null) pickIndex(times.indexOf(t), false);
    },
    year: current,
    play,
    pause,
    isPlaying: () => timer !== null,
    speed: () => speed,
    setSpeed,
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
