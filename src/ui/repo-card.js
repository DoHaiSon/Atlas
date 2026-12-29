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
const MAX_KEYWORDS = 8;
const MAX_TIMELINE_PREVIEW = 4;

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
 * Format an ISO timestamp as YYYY-MM, or null when missing.
 *
 * Parameters
 * ----------
 * iso
 *     ISO date string from a repo node.
 *
 * Returns
 * -------
 * month
 *     YYYY-MM string, or null.
 */
function formatMonth(iso) {
  if (typeof iso !== "string") return null;
  const trimmed = iso.trim();
  return /^\d{4}-\d{2}/.test(trimmed) ? trimmed.slice(0, 7) : null;
}

/**
 * Format a numeric count for display in the card stats grid.
 *
 * Parameters
 * ----------
 * value
 *     Finite numeric value.
 *
 * Returns
 * -------
 * text
 *     Formatted count string.
 */
function formatCount(value) {
  return Number(value).toLocaleString("en-US");
}

/**
 * Format a size in kilobytes for compact display.
 *
 * Parameters
 * ----------
 * kb
 *     Size in kilobytes.
 *
 * Returns
 * -------
 * text
 *     Formatted KB or MB string, or null when non-finite.
 */
function formatSizeKb(kb) {
  if (!Number.isFinite(kb)) return null;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return Number.isInteger(kb) ? `${kb} KB` : `${kb.toFixed(1)} KB`;
}

/**
 * Compute display stats for a single repository node.
 *
 * Parameters
 * ----------
 * node
 *     One repo node from AtlasData.
 *
 * Returns
 * -------
 * stats
 *     { stars, forks, commits, language, sizeKb, updated, isFork }.
 */
function repoStatsOf(node) {
  return {
    stars: Number(node.stars ?? 0),
    forks: Number(node.forks ?? 0),
    commits: Number.isFinite(node.commitCount) ? node.commitCount : null,
    language: node.language || null,
    sizeKb: Number.isFinite(node.size) ? node.size : null,
    updated: formatMonth(node.pushedAt),
    isFork: Boolean(node.fork),
  };
}

/**
 * Collect all repo nodes belonging to an area.
 *
 * Matches area.repos first, falling back to clusterIds or clusterId when no
 * repo names match.
 *
 * Parameters
 * ----------
 * area
 *     Area entry from buildAnswers().
 * atlas
 *     Loaded AtlasData.
 *
 * Returns
 * -------
 * nodes
 *     Array of matching repo nodes.
 */
function groupNodesOf(area, atlas) {
  const allNodes = atlas?.nodes || [];
  if (Array.isArray(area?.repos) && area.repos.length) {
    const names = new Set(area.repos);
    const matched = allNodes.filter((n) => names.has(n.repoName));
    if (matched.length) return matched;
  }
  if (Array.isArray(area?.clusterIds) && area.clusterIds.length) {
    const ids = new Set(area.clusterIds);
    return allNodes.filter((n) => ids.has(n.clusterId));
  }
  if (area?.clusterId !== undefined && area?.clusterId !== null) {
    return allNodes.filter((n) => n.clusterId === area.clusterId);
  }
  return [];
}

/**
 * Sum stats across all repo nodes in a group.
 *
 * Parameters
 * ----------
 * nodes
 *     Repo nodes belonging to the area.
 *
 * Returns
 * -------
 * stats
 *     { repos, stars, forks, commits, sizeKb, activeCount, topLanguages }.
 */
function groupStatsOf(nodes) {
  let stars = 0;
  let forks = 0;
  let commits = 0;
  let hasCommits = false;
  let sizeKb = 0;
  let activeCount = 0;
  const langCounts = new Map();

  for (const n of nodes) {
    stars += Number(n.stars ?? 0);
    forks += Number(n.forks ?? 0);
    if (Number.isFinite(n.commitCount)) {
      commits += n.commitCount;
      hasCommits = true;
    }
    if (Number.isFinite(n.size)) sizeKb += n.size;
    if (!n.archived) activeCount += 1;
    if (n.language) {
      langCounts.set(n.language, (langCounts.get(n.language) || 0) + 1);
    }
  }

  const topLanguages = [...langCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([lang]) => lang);

  return {
    repos: nodes.length,
    stars,
    forks,
    commits: hasCommits ? commits : null,
    sizeKb,
    activeCount,
    topLanguages,
  };
}

/**
 * Format an atlas grouping method identifier as a short badge label.
 *
 * Parameters
 * ----------
 * method
 *     Method string from AtlasData (e.g. "embeddings+tfidf" or "tfidf").
 *
 * Returns
 * -------
 * label
 *     "MiniLM" for embedding methods, otherwise "TF-IDF".
 */
export function methodLabel(method) {
  return /embed|minilm/i.test(String(method || "")) ? "MiniLM" : "TF-IDF";
}

/**
 * Find cluster objects in atlas that belong to an area.
 *
 * Parameters
 * ----------
 * area
 *     Area entry from buildAnswers().
 * atlas
 *     Loaded AtlasData.
 * nodes
 *     Matched repo nodes in the area.
 *
 * Returns
 * -------
 * clusters
 *     Matching cluster objects from atlas.clusters.
 */
function matchingClustersOf(area, atlas, nodes) {
  const allClusters = atlas?.clusters || [];
  if (!allClusters.length) return [];
  const ids = new Set();
  if (Array.isArray(area?.clusterIds)) {
    for (const id of area.clusterIds) ids.add(Number(id));
  }
  if (area?.clusterId !== undefined && area?.clusterId !== null) {
    ids.add(Number(area.clusterId));
  }
  if (!ids.size) {
    for (const n of nodes) {
      if (n.clusterId !== undefined && n.clusterId !== null) ids.add(Number(n.clusterId));
    }
  }
  return allClusters.filter((c) => ids.has(Number(c.id)));
}

/**
 * Build semantic analysis and chronological timeline data for an area.
 *
 * Parameters
 * ----------
 * area
 *     Area entry from buildAnswers().
 * atlas
 *     Loaded AtlasData.
 * nodes
 *     Matched repo nodes in the area.
 * answers
 *     buildAnswers() result, or null.
 *
 * Returns
 * -------
 * analysis
 *     { method, confidence, keywords, typeBreakdown, bridges, timeline }.
 */
function areaAnalysisOf(area, atlas, nodes, answers) {
  const clusters = matchingClustersOf(area, atlas, nodes);
  const clusterIdSet = new Set(clusters.map((c) => Number(c.id)));
  const nodeNames = new Set(nodes.map((n) => n.repoName));
  const hints = buildRepoHints(answers);

  const method = atlas?.method || "tfidf";

  const confValues = clusters
    .map((c) => c.confidence)
    .filter((v) => typeof v === "number" && Number.isFinite(v));
  const confidence = confValues.length
    ? Math.max(0, Math.min(1, Number((confValues.reduce((s, v) => s + v, 0) / confValues.length).toFixed(2))))
    : null;

  const keywords = [];
  const seenKw = new Set();
  for (const c of clusters) {
    for (const raw of c.keywords || []) {
      const term = String(raw || "").trim();
      const key = term.toLowerCase();
      if (!term || seenKw.has(key)) continue;
      seenKw.add(key);
      keywords.push(term);
      if (keywords.length >= MAX_KEYWORDS) break;
    }
    if (keywords.length >= MAX_KEYWORDS) break;
  }

  if (keywords.length === 0) {
    const termCounts = new Map();
    const displayTerm = new Map();
    for (const n of nodes) {
      for (const raw of n.topTerms || []) {
        const term = String(raw || "").trim();
        const key = term.toLowerCase();
        if (!term) continue;
        termCounts.set(key, (termCounts.get(key) || 0) + 1);
        if (!displayTerm.has(key)) displayTerm.set(key, term);
      }
    }
    const ranked = [...termCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_KEYWORDS);
    for (const [key] of ranked) {
      keywords.push(displayTerm.get(key));
    }
  }

  const typeCounts = new Map();
  for (const n of nodes) {
    const typeId = n.typeId || n.typeLabel;
    if (!typeId) continue;
    typeCounts.set(typeId, (typeCounts.get(typeId) || 0) + 1);
  }
  const typeBreakdown = [...typeCounts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .map(([typeId, count]) => ({ typeId, count }));

  const bridges = [];
  const seenBridges = new Set();
  for (const br of atlas?.bridgeRepos || []) {
    const name = typeof br === "string" ? br : (br?.repoName || br?.repo || "");
    if (!name || seenBridges.has(name)) continue;
    const matchesNode = nodeNames.has(name);
    const matchesCluster = typeof br === "object" && br !== null && (
      clusterIdSet.has(Number(br.primaryClusterId))
      || clusterIdSet.has(Number(br.secondaryClusterId))
    );
    if (!matchesNode && !matchesCluster) continue;
    seenBridges.add(name);
    bridges.push(name);
  }

  const timeline = [...nodes]
    .sort((a, b) => {
      const ta = Date.parse(a.createdAt || "");
      const tb = Date.parse(b.createdAt || "");
      const validA = Number.isFinite(ta);
      const validB = Number.isFinite(tb);
      if (validA && validB && ta !== tb) return ta - tb;
      if (validA !== validB) return validA ? -1 : 1;
      return String(a.repoName || "").localeCompare(String(b.repoName || ""));
    })
    .map((n) => ({
      repo: n.repoName,
      created: formatMonth(n.createdAt),
      pushed: formatMonth(n.pushedAt),
      stars: Number(n.stars ?? 0),
      forks: Number(n.forks ?? 0),
      language: n.language || null,
      dormant: Boolean(n.archived || hints.get(n.repoName)?.activity === "dormant"),
      isFork: Boolean(n.fork),
    }));

  return { method, confidence, keywords, typeBreakdown, bridges, timeline };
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
 *     Optional details from the world. meta.related is
 *     [{ repo, reasons: [plain text] }] in order of closeness.
 *
 * Returns
 * -------
 * data
 *     { kind, id, title, area, activity, startHere, description, count, links,
 *     related, stats, analysis }, or null when the item is unknown. related is up to five
 *     { repo, reason } for repos in this profile. analysis is present for areas.
 */
export function cardData(item, atlas, answers, meta = null) {
  if (!item?.id) return null;
  if (item.kind === "area") {
    let area = (answers?.areas || []).find((a) => a.id === item.id);
    if (!area && item.id === "outskirts") {
      const outNodes = (atlas?.nodes || []).filter((n) => Number(n.clusterId) < 0 || n.isUncertain);
      if (outNodes.length > 0) {
        area = {
          id: "outskirts",
          name: "Outskirts",
          summary: "",
          repos: outNodes.map((n) => n.repoName),
          repoCount: outNodes.length,
          clusterIds: [-1],
          bestRepo: outNodes[0]?.repoName,
        };
      }
    } else if (!area && String(item.id).startsWith("cluster-")) {
      const cid = Number(String(item.id).slice(8));
      const c = (atlas?.clusters || []).find((cl) => Number(cl.id) === cid) || null;
      const members = (atlas?.nodes || []).filter((n) => Number(n.clusterId) === cid);
      if (c || members.length > 0) {
        area = {
          id: item.id,
          name: c?.label || `Group ${cid + 1}`,
          summary: "",
          repos: members.map((n) => n.repoName),
          repoCount: members.length,
          clusterIds: [cid],
          bestRepo: members[0]?.repoName,
        };
      }
    }
    if (!area) return null;
    const best = area.bestRepo;
    const bestUrl = safeUrl(answers?.urls?.[best]);
    const nodes = groupNodesOf(area, atlas);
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
      stats: groupStatsOf(nodes),
      analysis: areaAnalysisOf(area, atlas, nodes, answers),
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
    stats: repoStatsOf(node),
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
    if (d.stats?.isFork) badge("card.fork", {}, "muted");
    if (d.count !== null) badge("card.repos", { n: d.count });
    if (d.kind === "area" && d.analysis) {
      badge("card.method", { method: methodLabel(d.analysis.method) }, "accent");
      if (d.analysis.confidence !== null) {
        badge("card.confidence", { pct: Math.round(d.analysis.confidence * 100) }, d.analysis.confidence >= 0.5 ? "ok" : "muted");
      }
    }
    if (badges.childElementCount) card.appendChild(badges);

    if (d.description) card.appendChild(el("p", "item-card-desc", d.description));

    if (d.kind === "area" && d.analysis?.keywords?.length) {
      const kwList = el("ul", "pill-list item-card-keywords");
      for (const kw of d.analysis.keywords) {
        kwList.appendChild(el("li", "keyword-pill", kw));
      }
      card.appendChild(kwList);
    }

    if (d.stats) {
      const grid = el("div", "item-card-stats");
      const addStat = (labelKey, value, wide = false) => {
        const cell = el("div", wide ? "item-stat item-stat-wide" : "item-stat");
        const label = el("span", "item-stat-label");
        bind(label, labelKey);
        const val = el("span", "item-stat-val", String(value));
        cell.append(label, val);
        grid.appendChild(cell);
      };
      if (d.kind === "area") {
        addStat("card.stat.repos", formatCount(d.stats.repos));
        addStat("card.stat.stars", formatCount(d.stats.stars));
        addStat("card.stat.forks", formatCount(d.stats.forks));
        if (d.stats.commits !== null) addStat("card.stat.commits", formatCount(d.stats.commits));
        addStat("card.stat.active", formatCount(d.stats.activeCount));
        addStat("card.stat.size", formatSizeKb(d.stats.sizeKb));
        if (d.stats.topLanguages?.length) {
          addStat("card.stat.languages", d.stats.topLanguages.join(", "), true);
        }
      } else {
        addStat("card.stat.stars", formatCount(d.stats.stars));
        addStat("card.stat.forks", formatCount(d.stats.forks));
        if (d.stats.commits !== null) addStat("card.stat.commits", formatCount(d.stats.commits));
        if (d.stats.language) addStat("card.stat.language", d.stats.language);
        if (d.stats.sizeKb !== null) addStat("card.stat.size", formatSizeKb(d.stats.sizeKb));
        if (d.stats.updated) addStat("card.stat.updated", d.stats.updated);
      }
      if (grid.childElementCount) card.appendChild(grid);
    }

    if (d.kind === "area" && d.analysis?.timeline?.length) {
      const tlHead = el("p", "item-card-sub");
      bind(tlHead, "card.timeline");
      const tlList = el("ul", "item-card-timeline");
      for (const entry of d.analysis.timeline.slice(0, MAX_TIMELINE_PREVIEW)) {
        const li = el("li", "item-card-tl-row");
        const dateSpan = el("span", "tl-date", entry.created || "—");
        const btn = el("button", "item-card-rel tl-repo", entry.repo);
        btn.type = "button";
        btn.addEventListener("click", () => onPickRelated?.(entry.repo));
        li.append(dateSpan, btn);
        tlList.appendChild(li);
      }
      card.append(tlHead, tlList);
    }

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
    if ((d.kind === "repo" || d.kind === "area") && onDetails) {
      const more = el("button", "item-card-more");
      more.type = "button";
      bind(more, "card.details");
      more.addEventListener("click", () => {
        if (d.kind === "area") onDetails(d.id, "area");
        else onDetails(d.id);
      });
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

