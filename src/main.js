/**
 * Phase 1 entry point for the Atlas overview page.
 *
 * Binds ``data-i18n`` elements inside ``#main [data-section="overview"]``,
 * fetches the bundled sample fixture ``data/DoHaiSon.atlas.json``, and renders
 * a responsive profile summary and topic cluster cards inside the Liquid Glass
 * panel. Switching sample profiles or languages updates the view in place.
 */
import { bind, currentLang } from "./i18n/index.js";

export const SAMPLE_PROFILES = ["DoHaiSon", "karpathy", "simonw", "BurntSushi"];
export const DEFAULT_PROFILE = "DoHaiSon";

const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_VISIBLE_KEYWORDS = 6;
const MAX_VISIBLE_REPOS = 4;

/**
 * Resolve the base URL prefix for static fixture requests.
 *
 * Returns
 * -------
 * Normalized base path ending with a forward slash.
 */
function baseUrl() {
  const raw = import.meta.env?.BASE_URL || "./";
  return raw.endsWith("/") ? raw : raw + "/";
}

/**
 * Create an HTML element with optional class name and text content.
 *
 * Parameters
 * ----------
 * tag
 *     Element tag name.
 * className
 *     CSS class string, or empty string.
 * text
 *     Optional initial text content.
 *
 * Returns
 * -------
 * The created DOM element.
 */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/**
 * Reference an icon symbol from the hidden sprite built by ``src/shell.js``.
 *
 * Parameters
 * ----------
 * name
 *     Symbol suffix in ``#i-<name>``.
 * size
 *     Width and height in CSS pixels.
 *
 * Returns
 * -------
 * An inline ``<svg>`` element hidden from screen readers.
 */
function spriteIcon(name, size = 16) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

/**
 * Format an ISO timestamp using the active UI language.
 *
 * Parameters
 * ----------
 * iso
 *     ISO date string from the atlas fixture.
 *
 * Returns
 * -------
 * Localized short date string, or an empty string when invalid.
 */
function formatDate(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const locale = currentLang() === "vi" ? "vi-VN" : "en-US";
  try {
    return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Convert a 0 to 1 ratio into a clamped integer percentage.
 *
 * Parameters
 * ----------
 * value
 *     Numeric ratio value.
 *
 * Returns
 * -------
 * Rounded percentage between 0 and 100.
 */
function toPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num * 100)));
}

/**
 * Create a translated badge pill with an optional tone attribute.
 *
 * Parameters
 * ----------
 * key
 *     Translation key.
 * tone
 *     Tone identifier matching CSS ``[data-tone]``.
 * iconName
 *     Optional sprite icon name.
 *
 * Returns
 * -------
 * The badge ``<span>`` element.
 */
function createBadge(key, tone, iconName = "") {
  const badge = el("span", "badge");
  badge.dataset.tone = tone;
  if (iconName) badge.appendChild(spriteIcon(iconName, 14));
  const label = el("span");
  bind(label, key);
  badge.appendChild(label);
  return badge;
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
 * Render the loading state inside the overview section.
 *
 * Parameters
 * ----------
 * container
 *     The ``#main [data-section="overview"]`` element.
 * username
 *     Profile currently being loaded.
 */
function renderLoading(container, username) {
  container.setAttribute("aria-busy", "true");
  container.dataset.state = "loading";
  const card = el("div", "state-card");
  const msg = el("p", "state-message");
  msg.setAttribute("role", "status");
  msg.appendChild(spriteIcon("sparkles", 18));
  const textNode = el("span");
  bind(textNode, "overview.loading", { username });
  msg.appendChild(textNode);
  card.appendChild(msg);
  container.replaceChildren(card);
}

/**
 * Render the error state with a retry button inside the overview section.
 *
 * Parameters
 * ----------
 * container
 *     The ``#main [data-section="overview"]`` element.
 * username
 *     Profile that failed to load.
 * onRetry
 *     Callback invoked when the user presses retry.
 */
function renderError(container, username, onRetry) {
  container.setAttribute("aria-busy", "false");
  container.dataset.state = "error";
  const card = el("div", "state-card is-error");
  const msg = el("p", "state-message");
  msg.setAttribute("role", "alert");
  msg.appendChild(spriteIcon("warn", 18));
  const textNode = el("span");
  bind(textNode, "overview.error", { username });
  msg.appendChild(textNode);
  card.appendChild(msg);

  const actions = el("div", "state-actions");
  const retry = el("button", "btn");
  retry.type = "button";
  retry.appendChild(spriteIcon("refresh", 16));
  const retryLabel = el("span");
  bind(retryLabel, "overview.retry");
  retry.appendChild(retryLabel);
  retry.addEventListener("click", onRetry);
  actions.appendChild(retry);
  card.appendChild(actions);

  container.replaceChildren(card);
}

/**
 * Build a single cluster card element with keywords, metrics, and repo preview.
 *
 * Parameters
 * ----------
 * cluster
 *     Cluster record from the atlas JSON.
 * index
 *     Zero-based display order index.
 * repoUrls
 *     Map of repository name to GitHub HTML URL.
 *
 * Returns
 * -------
 * The ``<li>`` cluster card element.
 */
function buildClusterCard(cluster, index, repoUrls) {
  const item = el("li", "cluster-card");
  if (cluster.isUncertain) item.classList.add("is-uncertain");

  const repoNames = Array.isArray(cluster.repoNames) ? cluster.repoNames : [];
  const keywords = Array.isArray(cluster.keywords) ? cluster.keywords.slice(0, MAX_VISIBLE_KEYWORDS) : [];
  const confidencePct = toPercent(cluster.confidence);
  const hasCoverage = Number.isFinite(Number(cluster.keywordCoverage));
  const coveragePct = hasCoverage ? toPercent(cluster.keywordCoverage) : null;

  const head = el("div", "cluster-head");
  const titleWrap = el("div", "cluster-heading-wrap");
  const title = el("h3", "cluster-title");
  const displayId = Number.isFinite(Number(cluster.id)) ? Number(cluster.id) + 1 : index + 1;
  bind(title, "clusters.item_title", { id: displayId });
  const count = el("p", "cluster-count");
  bind(count, "clusters.repo_count", { n: repoNames.length });
  titleWrap.append(title, count);
  head.appendChild(titleWrap);

  const badges = el("div", "cluster-badges");
  if (cluster.isUncertain) badges.appendChild(createBadge("clusters.uncertain", "partial", "warn"));
  if (cluster.isDormant) badges.appendChild(createBadge("clusters.dormant", "muted"));
  if (badges.childElementCount > 0) head.appendChild(badges);
  item.appendChild(head);

  const meterBlock = el("div", "cluster-meter-block");
  const meterRow = el("div", "cluster-meter-row");
  const confLabel = el("span");
  bind(confLabel, "clusters.confidence", { pct: confidencePct });
  meterRow.appendChild(confLabel);
  if (coveragePct !== null) {
    const covLabel = el("span");
    bind(covLabel, "clusters.coverage", { pct: coveragePct });
    meterRow.appendChild(covLabel);
  }
  const meter = el("progress", "confidence-meter");
  meter.max = 100;
  meter.value = confidencePct;
  bind(meter, "clusters.confidence", { pct: confidencePct }, "aria-label");
  meterBlock.append(meterRow, meter);
  item.appendChild(meterBlock);

  const kwSection = el("div");
  const kwLabel = el("p", "cluster-group-label");
  bind(kwLabel, "clusters.keywords_label");
  kwSection.appendChild(kwLabel);
  if (keywords.length > 0) {
    const kwList = el("ul", "cluster-keywords");
    for (const term of keywords) {
      kwList.appendChild(el("li", "keyword-pill", String(term)));
    }
    kwSection.appendChild(kwList);
  } else {
    const emptyKw = el("p", "cluster-empty-note");
    bind(emptyKw, "clusters.no_keywords");
    kwSection.appendChild(emptyKw);
  }
  item.appendChild(kwSection);

  if (repoNames.length > 0) {
    const repoSection = el("div");
    const repoLabel = el("p", "cluster-group-label");
    bind(repoLabel, "clusters.repos_label");
    const repoList = el("ul", "cluster-repos");
    for (const name of repoNames.slice(0, MAX_VISIBLE_REPOS)) {
      const li = el("li");
      const href = repoUrls.get(name);
      if (href) {
        const link = el("a", "repo-pill", name);
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener";
        li.appendChild(link);
      } else {
        li.appendChild(el("span", "repo-pill", name));
      }
      repoList.appendChild(li);
    }
    if (repoNames.length > MAX_VISIBLE_REPOS) {
      const moreLi = el("li");
      const more = el("span", "repo-pill repo-more");
      bind(more, "clusters.more_repos", { n: repoNames.length - MAX_VISIBLE_REPOS });
      moreLi.appendChild(more);
      repoList.appendChild(moreLi);
    }
    repoSection.append(repoLabel, repoList);
    item.appendChild(repoSection);
  }

  return item;
}

/**
 * Render the loaded atlas overview summary and cluster cards.
 *
 * Parameters
 * ----------
 * container
 *     The ``#main [data-section="overview"]`` element.
 * data
 *     Parsed atlas fixture object.
 * options
 *     Optional object containing ``activeProfile`` and ``onSelectProfile``.
 */
export function renderOverview(container, data, { activeProfile = DEFAULT_PROFILE, onSelectProfile = null } = {}) {
  container.setAttribute("aria-busy", "false");
  container.dataset.state = "ready";

  const username = String(data.username || activeProfile);
  const clusters = Array.isArray(data.clusters) ? data.clusters : [];
  const nodes = Array.isArray(data.nodes) ? data.nodes : [];
  const repoCount = Number.isFinite(Number(data.repoCount)) ? Number(data.repoCount) : nodes.length;
  const uncertainCount = nodes.filter((node) => node && node.isUncertain).length;
  const bridgeCount = Array.isArray(data.bridgeRepos) ? data.bridgeRepos.length : 0;
  const linkCount = Array.isArray(data.dependencyEdges) ? data.dependencyEdges.length : 0;
  const usedEmbeddings = Boolean(data.usedEmbeddings);
  const modelName = String(data.embeddingModel || "");

  const repoUrls = new Map();
  for (const node of nodes) {
    if (node && node.repoName && typeof node.htmlUrl === "string" && /^https:\/\/github\.com\//.test(node.htmlUrl)) {
      repoUrls.set(node.repoName, node.htmlUrl);
    }
  }

  const layout = el("div", "overview-layout");
  const card = el("div", "overview-card glass");

  const head = el("div", "overview-head");
  const titleBlock = el("div", "overview-title-block");
  const eyebrow = el("p", "overview-eyebrow");
  bind(eyebrow, "overview.title");
  const heading = el("h2", "overview-heading");
  bind(heading, "overview.heading", { username });
  const summary = el("p", "overview-summary");
  bind(summary, "overview.summary", { repos: repoCount, clusters: clusters.length });
  titleBlock.append(eyebrow, heading, summary);

  const badges = el("div", "overview-badges");
  badges.appendChild(createBadge("overview.sample_badge", "accent", "info"));
  badges.appendChild(
    createBadge(
      usedEmbeddings ? "overview.embedding_active" : "overview.tfidf_fallback",
      usedEmbeddings ? "ok" : "region",
      usedEmbeddings ? "sparkles" : "layers",
    ),
  );
  head.append(titleBlock, badges);
  card.appendChild(head);

  if (typeof onSelectProfile === "function") {
    const switcher = el("div", "profile-switcher");
    const label = el("span", "profile-switcher-label");
    bind(label, "profiles.label");
    const pills = el("div", "profile-pills");
    pills.setAttribute("role", "group");
    bind(pills, "profiles.label", {}, "aria-label");
    for (const profile of SAMPLE_PROFILES) {
      const btn = el("button", "profile-pill");
      btn.type = "button";
      const isActive = profile === activeProfile;
      if (isActive) btn.classList.add("active");
      btn.setAttribute("aria-pressed", String(isActive));
      bind(btn, `profile.${profile}`);
      btn.addEventListener("click", () => {
        if (profile !== activeProfile) onSelectProfile(profile);
      });
      pills.appendChild(btn);
    }
    switcher.append(label, pills);
    card.appendChild(switcher);
  }

  const stats = el("ul", "overview-stats");
  const statEntries = [
    ["git", "overview.stat_repos", repoCount],
    ["network", "overview.stat_clusters", clusters.length],
    ["warn", "overview.stat_uncertain", uncertainCount],
    ["layers", "overview.stat_bridges", bridgeCount],
    ["tag", "overview.stat_links", linkCount],
  ];
  for (const [iconName, key, count] of statEntries) {
    const stat = el("li", "overview-stat");
    stat.appendChild(spriteIcon(iconName, 16));
    const statText = el("span");
    bind(statText, key, { n: count });
    stat.appendChild(statText);
    stats.appendChild(stat);
  }
  card.appendChild(stats);

  const meta = el("div", "overview-meta");
  const modelItem = el("span", "meta-item meta-model");
  if (usedEmbeddings && modelName) bind(modelItem, "overview.model", { model: modelName });
  else bind(modelItem, "overview.model_tfidf");
  meta.appendChild(modelItem);

  if (data.generatedAt) {
    const dateItem = el("span", "meta-item");
    bind(dateItem, "overview.generated", { date: () => formatDate(data.generatedAt) });
    meta.appendChild(dateItem);
  }

  const profileLink = el("a", "meta-link");
  profileLink.href = `https://github.com/${encodeURIComponent(username)}`;
  profileLink.target = "_blank";
  profileLink.rel = "noopener";
  const linkText = el("span");
  bind(linkText, "overview.profile_link");
  profileLink.append(linkText, spriteIcon("external", 14));
  meta.appendChild(profileLink);
  card.appendChild(meta);

  const disclaimer = el("p", "overview-disclaimer");
  disclaimer.appendChild(spriteIcon("info", 16));
  const disclaimerText = el("span");
  bind(disclaimerText, "overview.disclaimer");
  disclaimer.appendChild(disclaimerText);
  card.appendChild(disclaimer);

  layout.appendChild(card);

  const clusterSection = el("div", "cluster-section");
  const sectionTitle = el("h2", "cluster-section-title");
  bind(sectionTitle, "clusters.title");
  clusterSection.appendChild(sectionTitle);

  if (clusters.length === 0) {
    const empty = el("div", "state-card");
    const emptyText = el("p", "state-message");
    bind(emptyText, "overview.empty");
    empty.appendChild(emptyText);
    clusterSection.appendChild(empty);
  } else {
    const grid = el("ul", "cluster-grid");
    clusters.forEach((cluster, index) => {
      grid.appendChild(buildClusterCard(cluster, index, repoUrls));
    });
    clusterSection.appendChild(grid);
  }

  layout.appendChild(clusterSection);
  container.replaceChildren(layout);
}

/**
 * Boot the Phase 1 Atlas overview inside the provided document.
 *
 * Parameters
 * ----------
 * doc
 *     Document containing ``#main [data-section="overview"]``.
 *
 * Returns
 * -------
 * Promise that resolves once the initial sample fixture settles.
 */
export function startAtlasApp(doc) {
  const container = doc.querySelector('#main [data-section="overview"]');
  if (!container) return Promise.resolve();

  let requestSeq = 0;
  let currentProfile = DEFAULT_PROFILE;

  const loadAndRender = async (username) => {
    const seq = ++requestSeq;
    currentProfile = username;
    renderLoading(container, username);
    try {
      const data = await loadSampleAtlas(username);
      if (seq !== requestSeq) return;
      renderOverview(container, data, {
        activeProfile: username,
        onSelectProfile: (next) => { void loadAndRender(next); },
      });
    } catch {
      if (seq !== requestSeq) return;
      renderError(container, username, () => { void loadAndRender(currentProfile); });
    }
  };

  return loadAndRender(DEFAULT_PROFILE);
}

if (typeof document !== "undefined" && document.querySelector('#main [data-section="overview"]')) {
  void startAtlasApp(document);
}
