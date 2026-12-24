/**
 * The shared item card and hover tooltip used by every world.
 *
 * cardData and tipData are plain functions (tested); RepoCard and HoverTip
 * draw them over the world.
 */
import { bind, onLangChange } from "../i18n/index.js";
import { buildRepoHints } from "../worlds/kit/answer-hints.js";

const TIP_CHARS = 90;
const MAX_RELATED = 5;

/**
 * Shorten text to one line.
 *
 * Parameters
 * ----------
 * text
 *     Any text.
 * max
 *     Character limit.
 *
 * Returns
 * -------
 * line
 *     First sentence or the cut text, or "".
 */
export function oneLine(text, max = TIP_CHARS) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const sentence = clean.match(/^(.+?[.!?])(\s|$)/)?.[1] || clean;
  return sentence.length <= max ? sentence : `${sentence.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Safe http(s) link or null.
 *
 * Parameters
 * ----------
 * href
 *     Candidate URL.
 *
 * Returns
 * -------
 * url
 *     The URL when it is http or https.
 */
function safeUrl(href) {
  return typeof href === "string" && /^https?:\/\//i.test(href.trim()) ? href.trim() : null;
}

/**
 * What the card shows for one repo or area.
 *
 * Parameters
 * ----------
 * item
 *     { id, kind } with kind "repo" or "area".
 * atlas
 *     Loaded AtlasData.
 * answers
 *     buildAnswers() result, or null.
 * meta
 *     Optional details from the world; meta.related is
 *     [{ repo, reasons: [plain text] }] in order of closeness.
 *
 * Returns
 * -------
 * data
 *     { kind, id, title, area, activity, startHere, description, count, links,
 *     related }, or null when the item is unknown. related is up to five
 *     { repo, reason } for repos in this profile.
 */
export function cardData(item, atlas, answers, meta = null) {
  if (!item?.id) return null;
  if (item.kind === "area") {
    const area = (answers?.areas || []).find((a) => a.id === item.id);
    if (!area) return null;
    const best = area.bestRepo;
    const bestUrl = safeUrl(answers?.urls?.[best]);
    return {
      kind: "area",
      id: area.id,
      title: area.name,
      area: null,
      activity: null,
      startHere: false,
      description: area.summary || "",
      count: area.repoCount ?? area.repos?.length ?? 0,
      links: bestUrl ? [{ key: "card.best", href: bestUrl, label: best }] : [],
      related: [],
    };
  }
  const node = (atlas?.nodes || []).find((n) => n.repoName === item.id);
  if (!node) return null;
  const hint = buildRepoHints(answers).get(item.id) || {};
  const links = [];
  const repoUrl = safeUrl(answers?.urls?.[item.id]) || safeUrl(node.htmlUrl);
  if (repoUrl) links.push({ key: "card.repo", href: repoUrl });
  const home = safeUrl(node.homepage || node.homepageUrl);
  if (home && home !== repoUrl) links.push({ key: "card.homepage", href: home });
  return {
    kind: "repo",
    id: item.id,
    title: item.id,
    area: hint.areaName || null,
    activity: hint.activity || (node.archived ? "dormant" : null),
    startHere: Boolean(hint.isStartHere),
    description: oneLine(node.description, 160),
    count: null,
    links,
    related: relatedOf(meta, atlas, item.id),
  };
}

/**
 * Related repos the world passed, limited to known repos of this profile.
 *
 * Parameters
 * ----------
 * meta
 *     World details or null.
 * atlas
 *     Loaded AtlasData.
 * self
 *     The opened repo's name, left out of the list.
 *
 * Returns
 * -------
 * related
 *     Up to five { repo, reason }.
 */
function relatedOf(meta, atlas, self) {
  if (!Array.isArray(meta?.related)) return [];
  const names = new Set((atlas?.nodes || []).map((n) => n.repoName));
  const out = [];
  for (const rel of meta.related) {
    const repo = typeof rel?.repo === "string" ? rel.repo : null;
    if (!repo || repo === self || !names.has(repo) || out.some((r) => r.repo === repo)) continue;
    const reason = Array.isArray(rel.reasons) && typeof rel.reasons[0] === "string" ? oneLine(rel.reasons[0], 60) : "";
    out.push({ repo, reason });
    if (out.length >= MAX_RELATED) break;
  }
  return out;
}

/**
 * Name and one line for the hover tooltip.
 *
 * Parameters
 * ----------
 * item
 *     { id, kind }.
 * atlas
 *     Loaded AtlasData.
 * answers
 *     buildAnswers() result, or null.
 *
 * Returns
 * -------
 * tip
 *     { title, line } or null.
 */
export function tipData(item, atlas, answers) {
  const data = cardData(item, atlas, answers);
  if (!data) return null;
  const line = data.kind === "area" ? oneLine(data.description) : oneLine(data.description) || data.area || "";
  return { title: data.title, line };
}

/**
 * Create one element.
 *
 * Parameters
 * ----------
 * tag
 *     Tag name.
 * className
 *     Class names.
 * text
 *     Text content.
 *
 * Returns
 * -------
 * node
 *     The element.
 */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Close icon from the page's SVG sprite.
 *
 * Returns
 * -------
 * svg
 *     SVG element using #i-close.
 */
function closeIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-close");
  svg.appendChild(use);
  return svg;
}

/**
 * Card for the opened repo or area.
 *
 * Parameters
 * ----------
 * host
 *     Container element.
 * callbacks
 *     { onDetails(repoName), onPickRelated(repoName), onClose() }.
 *
 * Returns
 * -------
 * card
 *     { show(data), hide(), isOpen(), element }.
 */
export function RepoCard(host, { onDetails, onPickRelated, onClose } = {}) {
  const card = el("section", "item-card glass");
  card.setAttribute("role", "region");
  card.setAttribute("aria-live", "polite");
  card.hidden = true;
  let current = null;

  /** Draw the current data. */
  function render() {
    card.replaceChildren();
    if (!current) return;
    const d = current;
    bind(card, "card.label", { name: d.title }, "aria-label");
    const head = el("div", "item-card-head");
    head.appendChild(el("h2", "item-card-title", d.title));
    const close = el("button", "icon-btn item-card-close");
    close.type = "button";
    close.appendChild(closeIcon());
    bind(close, "action.close", {}, "aria-label");
    close.addEventListener("click", () => {
      hide();
      onClose?.();
    });
    head.appendChild(close);
    card.appendChild(head);

    const badges = el("div", "badge-row");
    const badge = (key, params, tone) => {
      const b = el("span", "badge");
      if (tone) b.dataset.tone = tone;
      bind(b, key, params);
      badges.appendChild(b);
    };
    if (d.area) badge("card.area", { name: d.area }, "accent");
    if (d.activity) badge(`card.activity.${d.activity}`, {}, d.activity === "active" ? "ok" : "muted");
    if (d.startHere) badge("card.start_here", {}, "region");
    if (d.count !== null) badge("card.repos", { n: d.count });
    if (badges.childElementCount) card.appendChild(badges);

    if (d.description) card.appendChild(el("p", "item-card-desc", d.description));

    if (d.related?.length) {
      const head2 = el("p", "item-card-sub");
      bind(head2, "card.related");
      const list = el("ul", "item-card-related");
      for (const rel of d.related) {
        const li = el("li");
        const btn = el("button", "item-card-rel", rel.reason ? `${rel.repo}: ${rel.reason}` : rel.repo);
        btn.type = "button";
        btn.addEventListener("click", () => onPickRelated?.(rel.repo));
        li.appendChild(btn);
        list.appendChild(li);
      }
      card.append(head2, list);
    }

    const actions = el("div", "item-card-links");
    for (const link of d.links) {
      const a = el("a", "item-card-link");
      a.href = link.href;
      a.target = "_blank";
      a.rel = "noopener";
      bind(a, link.key, { name: link.label || "" });
      actions.appendChild(a);
    }
    if (d.kind === "repo" && onDetails) {
      const more = el("button", "item-card-more");
      more.type = "button";
      bind(more, "card.details");
      more.addEventListener("click", () => onDetails(d.id));
      actions.appendChild(more);
    }
    card.appendChild(actions);
  }

  /**
   * Show the card.
   *
   * Parameters
   * ----------
   * data
   *     cardData() result.
   */
  function show(data) {
    current = data || null;
    card.hidden = !current;
    render();
  }

  /** Hide the card. */
  function hide() {
    current = null;
    card.hidden = true;
    card.replaceChildren();
  }

  onLangChange(() => render());
  host.appendChild(card);
  return { show, hide, isOpen: () => Boolean(current), current: () => current, element: card };
}

/**
 * Small tooltip that follows the pointer or the keyboard focus.
 *
 * Parameters
 * ----------
 * host
 *     Container element.
 *
 * Returns
 * -------
 * tip
 *     { show(tip, point), hide(), element }.
 */
export function HoverTip(host) {
  const tip = el("div", "hover-tip glass");
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  const title = el("strong", "hover-tip-title");
  const line = el("span", "hover-tip-line");
  tip.append(title, line);
  host.appendChild(tip);

  /**
   * Show the tooltip near a screen point.
   *
   * Parameters
   * ----------
   * data
   *     tipData() result.
   * point
   *     { x, y } in CSS pixels, or null to keep the last place.
   */
  function show(data, point) {
    if (!data) {
      hide();
      return;
    }
    title.textContent = data.title;
    line.textContent = data.line || "";
    line.hidden = !data.line;
    tip.hidden = false;
    if (point) {
      const w = globalThis.innerWidth || 1024;
      const x = Math.min(Math.max(8, point.x + 14), Math.max(8, w - 280));
      const y = Math.max(8, point.y - 12);
      tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translateY(-100%)`;
    }
  }

  /** Hide the tooltip. */
  function hide() {
    tip.hidden = true;
  }

  return { show, hide, element: tip };
}

