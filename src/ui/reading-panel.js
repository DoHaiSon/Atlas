/**
 * Reading panel: the five answers about a profile in plain words, readable
 * without the 3D world. Every claim links to its repo on GitHub.
 *
 * Desktop: a side drawer. Phones: a bottom sheet (shared ``.drawer`` styles).
 */
import { onLangChange, t } from "../i18n/index.js";

export const SECTION_IDS = Object.freeze(["areas", "start", "active", "stack", "tidy"]);

const MAX_ACTIVE = 6;
const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Create a DOM element with optional class name and text.
 *
 * Parameters
 * ----------
 * doc
 *     Owner document.
 * tag
 *     Element tag name.
 * className
 *     Optional CSS class string.
 * text
 *     Optional text content.
 *
 * Returns
 * -------
 * element
 *     The new element.
 */
function el(doc, tag, className = "", text = "") {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Icon from the page's hidden SVG sprite (see src/shell.js).
 *
 * Parameters
 * ----------
 * doc
 *     Owner document.
 * name
 *     Sprite symbol suffix.
 * size
 *     Size in CSS pixels.
 *
 * Returns
 * -------
 * svg
 *     Decorative ``svg`` element.
 */
function icon(doc, name, size) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = doc.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

/**
 * Link to one repo on GitHub.
 *
 * Parameters
 * ----------
 * doc
 *     Owner document.
 * answers
 *     Answers object from buildAnswers.
 * repo
 *     Repo name.
 * text
 *     Optional link text (defaults to the repo name).
 *
 * Returns
 * -------
 * link
 *     Anchor that opens in a new tab.
 */
function repoLink(doc, answers, repo, text = repo) {
  const a = el(doc, "a", "rp-link", text);
  a.href = answers.urls?.[repo] || `https://github.com/${answers.username}/${repo}`;
  a.target = "_blank";
  a.rel = "noopener";
  a.dataset.repo = repo;
  return a;
}

/**
 * Plain reason for a start-here pick, in the current language.
 *
 * Parameters
 * ----------
 * pick
 *     Pick from answers.startHere.
 * answers
 *     Answers object.
 *
 * Returns
 * -------
 * reason
 *     Short phrase.
 */
function pickReason(pick, answers) {
  const area = answers.areas.find((a) => a.id === pick.areaId);
  const facts = {
    stars: () => t("rp.why.stars", { n: Number(pick.count ?? 0).toLocaleString("en") }),
    forks: () => t("rp.why.forks", { n: Number(pick.count ?? 0).toLocaleString("en") }),
    docs: () => t("rp.why.docs"),
    recent: () => t("rp.why.recent"),
    area: () => t("rp.why.area", { area: area?.name ?? "" }),
  };
  return (facts[pick.kind] ?? (() => pick.reason))();
}

/**
 * Section shell with a heading and an id for aria-labelledby.
 *
 * Parameters
 * ----------
 * doc
 *     Owner document.
 * id
 *     Section id from SECTION_IDS.
 *
 * Returns
 * -------
 * parts
 *     { section, body }.
 */
function sectionShell(doc, id) {
  const section = el(doc, "section", "rp-section");
  section.dataset.section = id;
  const heading = el(doc, "h3", "rp-heading", t(`rp.${id}.title`));
  heading.id = `rp-h-${id}`;
  heading.tabIndex = -1;
  section.setAttribute("aria-labelledby", heading.id);
  section.appendChild(heading);
  return { section, body: section };
}

/**
 * List item for one area: name, size, main language and best repo.
 */
function renderAreas(doc, answers, body) {
  const list = el(doc, "ul", "rp-list");
  for (const area of answers.areas) {
    const li = el(doc, "li", "rp-item");
    li.dataset.area = area.id;
    li.appendChild(el(doc, "strong", "rp-name", area.name));
    const lang = answers.stack.find((s) => s.areaId === area.id)?.languages?.[0]?.name;
    const one = area.repoCount === 1 ? "_one" : "";
    const line = el(doc, "span", "rp-note",
      t(lang ? `rp.areas.count_lang${one}` : `rp.areas.count${one}`, { n: area.repoCount, lang }));
    li.append(" ", line);
    if (area.bestRepo) {
      li.append(" ", el(doc, "span", "rp-note", t("rp.areas.best")), " ", repoLink(doc, answers, area.bestRepo));
    }
    list.appendChild(li);
  }
  body.appendChild(list);
}

function renderStart(doc, answers, body) {
  if (answers.startHere.length === 0) {
    body.appendChild(el(doc, "p", "rp-note", t("rp.start.none")));
    return;
  }
  const list = el(doc, "ol", "rp-list");
  for (const pick of answers.startHere) {
    const li = el(doc, "li", "rp-item");
    li.append(repoLink(doc, answers, pick.repo), " ", el(doc, "span", "rp-note", pickReason(pick, answers)));
    list.appendChild(li);
  }
  body.appendChild(list);
}

function renderActive(doc, answers, body) {
  const counts = { active: 0, slowing: 0, dormant: 0 };
  for (const r of answers.activity.repos) if (r.state in counts) counts[r.state] += 1;
  const date = String(answers.referenceDate).slice(0, 10);
  body.appendChild(el(doc, "p", "rp-note", t("rp.active.summary", { ...counts, date })));
  const active = answers.activity.repos.filter((r) => r.state === "active").slice(0, MAX_ACTIVE);
  if (active.length === 0) {
    body.appendChild(el(doc, "p", "rp-note", t("rp.active.none")));
    return;
  }
  const list = el(doc, "ul", "rp-list rp-inline");
  for (const r of active) {
    const li = el(doc, "li", "rp-item");
    li.appendChild(repoLink(doc, answers, r.repo));
    list.appendChild(li);
  }
  body.appendChild(list);
}

function renderStack(doc, answers, body) {
  const list = el(doc, "ul", "rp-list");
  for (const entry of answers.stack) {
    if (entry.languages.length === 0 && entry.tools.length === 0) continue;
    const area = answers.areas.find((a) => a.id === entry.areaId);
    const li = el(doc, "li", "rp-item");
    li.append(el(doc, "strong", "rp-name", area?.name ?? ""), " ");
    entry.languages.slice(0, 3).forEach((lang, i) => {
      if (i > 0) li.append(", ");
      li.appendChild(repoLink(doc, answers, lang.repos[0], lang.name));
    });
    const tools = entry.tools.slice(0, 3);
    if (tools.length > 0) {
      li.append(" ", el(doc, "span", "rp-note", t("rp.stack.tools")), " ");
      tools.forEach((tool, i) => {
        if (i > 0) li.append(", ");
        li.appendChild(repoLink(doc, answers, tool.repos[0], tool.name));
      });
    }
    list.appendChild(li);
  }
  if (list.children.length === 0) {
    body.appendChild(el(doc, "p", "rp-note", t("rp.stack.none")));
    return;
  }
  body.appendChild(list);
}

function renderTidy(doc, answers, body) {
  if (answers.tidy.length === 0) {
    body.appendChild(el(doc, "p", "rp-note", t("rp.tidy.none")));
    return;
  }
  const groups = new Map();
  for (const item of answers.tidy) {
    if (!groups.has(item.issue)) groups.set(item.issue, []);
    groups.get(item.issue).push(item);
  }
  for (const [issue, items] of groups) {
    const details = el(doc, "details", "rp-tidy");
    details.dataset.issue = issue;
    const summary = el(doc, "summary", "rp-tidy-sum", t("rp.tidy.group", { issue: t(`rp.issue.${issue}`), n: items.length }));
    details.appendChild(summary);
    const list = el(doc, "ul", "rp-list rp-inline");
    for (const item of items) {
      const li = el(doc, "li", "rp-item");
      li.appendChild(repoLink(doc, answers, item.repo));
      if (item.issue === "near-duplicate" && item.repos[1]) {
        li.append(" ", el(doc, "span", "rp-note", t("rp.tidy.like")), " ", repoLink(doc, answers, item.repos[1]));
      }
      list.appendChild(li);
    }
    details.appendChild(list);
    body.appendChild(details);
  }
}

const RENDERERS = {
  areas: renderAreas,
  start: renderStart,
  active: renderActive,
  stack: renderStack,
  tidy: renderTidy,
};

/**
 * Render the five answer sections.
 *
 * Parameters
 * ----------
 * answers
 *     Answers object from buildAnswers.
 * doc
 *     Owner document (defaults to the global document).
 *
 * Returns
 * -------
 * fragment
 *     Element holding five ``section`` elements in SECTION_IDS order.
 */
export function renderReadingSections(answers, doc = globalThis.document) {
  const wrap = el(doc, "div", "rp-sections");
  for (const id of SECTION_IDS) {
    const { section, body } = sectionShell(doc, id);
    RENDERERS[id](doc, answers, body);
    wrap.appendChild(section);
  }
  return wrap;
}

/**
 * Controller for the reading panel inside a host element.
 *
 * Parameters
 * ----------
 * host
 *     Element the panel is mounted into.
 * options
 *     onStartTour(): called by the tour button.
 *     doc: owner document (defaults to host.ownerDocument).
 *
 * Returns
 * -------
 * controller
 *     { open(trigger), close(), toggle(trigger), setAnswers(answers), isOpen(), focusSection(id), destroy() }.
 */
export function ReadingPanel(host, options = {}) {
  const doc = options.doc ?? host.ownerDocument;
  let answers = null;
  let panel = null;
  let trigger = null;

  const onKey = (e) => {
    if (e.key === "Escape" && panel && panel.contains(doc.activeElement)) {
      e.stopPropagation();
      close();
    }
  };

  function build() {
    const aside = el(doc, "aside", "drawer reading-panel glass");
    aside.setAttribute("role", "region");
    aside.setAttribute("aria-labelledby", "rp-title");

    const head = el(doc, "div", "panel-head");
    const titles = el(doc, "div", "panel-titles");
    const title = el(doc, "h2", "panel-title", t("rp.title", { user: answers?.username ?? "" }));
    title.id = "rp-title";
    title.tabIndex = -1;
    titles.appendChild(title);

    const actions = el(doc, "div", "rp-actions");
    const tourBtn = el(doc, "button", "btn btn-sm primary rp-tour-btn", t("rp.tour"));
    tourBtn.type = "button";
    tourBtn.disabled = !answers;
    tourBtn.addEventListener("click", () => options.onStartTour?.());
    const closeBtn = el(doc, "button", "icon-btn panel-close");
    closeBtn.type = "button";
    closeBtn.appendChild(icon(doc, "close", 20));
    closeBtn.setAttribute("aria-label", t("action.close"));
    closeBtn.title = t("action.close");
    closeBtn.addEventListener("click", () => close());
    actions.append(tourBtn, closeBtn);
    head.append(titles, actions);

    const body = el(doc, "div", "panel-body");
    if (answers) body.appendChild(renderReadingSections(answers, doc));
    else body.appendChild(el(doc, "p", "rp-note", t("loading")));

    aside.append(head, body);
    aside.addEventListener("keydown", onKey);
    return aside;
  }

  function render() {
    if (!panel) return;
    const keepFocus = panel.contains(doc.activeElement);
    const next = build();
    panel.replaceWith(next);
    panel = next;
    if (keepFocus) panel.querySelector("#rp-title")?.focus({ preventScroll: true });
  }

  function open(fromEl = null) {
    if (fromEl) trigger = fromEl;
    if (!panel) {
      panel = build();
      host.appendChild(panel);
    }
    panel.querySelector("#rp-title")?.focus({ preventScroll: true });
  }

  function close() {
    if (!panel) return;
    panel.remove();
    panel = null;
    if (trigger?.isConnected) trigger.focus();
    trigger = null;
  }

  const unsubLang = onLangChange(() => render());

  return {
    open,
    close,
    toggle(fromEl = null) {
      if (panel) close();
      else open(fromEl);
    },
    setAnswers(next) {
      answers = next;
      render();
    },
    isOpen: () => Boolean(panel),
    element: () => panel,
    focusSection(id) {
      const section = panel?.querySelector(`[data-section="${id}"]`);
      if (!section) return;
      panel.querySelectorAll(".rp-section.is-current").forEach((s) => s.classList.remove("is-current"));
      section.classList.add("is-current");
      section.scrollIntoView?.({ block: "nearest" });
    },
    clearFocus() {
      panel?.querySelectorAll(".rp-section.is-current").forEach((s) => s.classList.remove("is-current"));
    },
    destroy() {
      unsubLang();
      if (panel) panel.remove();
      panel = null;
    },
  };
}
