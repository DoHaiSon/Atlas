import { cleanReadme, splitIdentifier } from "./text.js";

/**
 * Five plain-word answers about one GitHub profile, built from AtlasData.
 *
 * Shape returned by buildAnswers:
 *
 * {
 *   username: string,
 *   referenceDate: string,               // ISO date the activity states are measured from
 *   areas: Area[],                       // 1. what this person works on (3 to 6 when the data allows)
 *   startHere: Pick[],                   // 2. where to start (3 to 5 when the data allows)
 *   activity: Activity,                  // 3. what is active, slowing or dormant
 *   stack: Stack[],                      // 4. languages and tools per area
 *   tidy: TidyItem[],                    // 5. what needs tidying (owner view)
 *   urls: { [repo: string]: string },    // link for every repo named above
 * }
 *
 * Area     { id, name, summary, bestRepo, repoCount, repos: string[], clusterIds: number[] }
 * Pick     { repo, reason, kind: "stars"|"forks"|"docs"|"recent"|"area", areaId, count? }
 *          count is the star or fork number for "stars" and "forks" picks.
 * Activity { referenceDate,
 *            repos: { repo, state: "active"|"slowing"|"dormant"|"unknown", pushedAt, days, archived }[],
 *            byArea: { areaId, active, slowing, dormant, unknown, repos: { active, slowing, dormant } }[],
 *            byYear: { year, counts: { [areaId]: number } }[],
 *            byYearBasis: "created"|"pushed" }
 * Stack    { areaId, basis: "bytes"|"primary",
 *            languages: { name, bytes, repoCount, repos: string[] }[],
 *            tools: { name, repoCount, repos: string[] }[] }
 * TidyItem { repo, issue, note, repos: string[] }
 *          issue is one of TIDY_ISSUES.
 *
 * Every answer carries the repo names it rests on.
 */

export const ACTIVE_DAYS = 90;
export const SLOWING_DAYS = 365;
export const MAX_AREAS = 6;
export const MAX_PICKS = 5;

export const TIDY_ISSUES = {
  "no-description": "No description",
  "no-readme": "No README found",
  "no-topics": "No topics",
  "no-licence": "No licence",
  "fork-untouched": "Fork with no own commits",
  "near-duplicate": "Looks like a copy of another repo",
  "dormant-not-archived": "No updates in over a year, not archived",
};

const OTHER_NAME = "Other work";
const PROPER_START = new Set(["Rust", "LaTeX", "WebAssembly", "Markdown"]);
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Plain area names and the words that point to them (README keywords, top terms
 * and GitHub topics). Weight 1 unless given.
 */
const DOMAINS = [
  { name: "Language models", terms: ["llm", "llms", "gpt", "nanogpt", "transformer", "transformers", "tokenizer", "bpe", "openai", "anthropic", "claude", "gemini", "ollama", "prompt", "prompts", "chatbot", "rag", "chatgpt"] },
  { name: "Neural networks", terms: ["neural", "torch", "pytorch", "tensorflow", "keras", "convnet", "cnn", "rnn", "lstm", "autograd", "backprop", "backpropagation", "deep"] },
  { name: "Machine learning", terms: ["svm", "libsvm", "regression", "classifier", "classification", "tsne", "forest", "forests", "learners", "sklearn", "scikit", "reinforcement", "ml", "boosting"] },
  { name: "Wireless signals", terms: ["channel", "mimo", "ofdm", "signal", "signals", "antenna", "antennas", "wireless", "radio", "sdr", "beamforming", "equalizer", "equalizers", "gnuradio", "bladerf", "usrp", "doa", "modulation", "spectrum", "estimation", "lte", "5g", "rf"] },
  { name: "Blockchain", terms: ["blockchain", "ethereum", "eth", "solidity", "contract", "contracts", "web3", "defi", "bitcoin"] },
  { name: "Security", terms: ["security", "malware", "botnet", "mirai", "intrusion", "attack", "attacks", "vulnerability", "exploit", "cyber", "cybersecurity", "phishing", "ctf", "anomaly", { t: "detection", w: 0.5 }] },
  { name: "LaTeX and theses", terms: ["latex", "beamer", "thesis", "theses", "tex", "overleaf", "dissertation"] },
  { name: "Project templates", terms: ["cookiecutter", "boilerplate", "scaffold", "starter", { t: "template", w: 0.5 }] },
  { name: "Teaching", terms: ["course", "courses", "student", "students", "lecture", "lectures", "teaching", "homework", "assignment", "assignments", "tutorial", "tutorials"] },
  { name: "Websites and blogs", terms: ["blog", "homepage", "website", "jekyll", "hugo", "html", "css", "frontend", "react", "vue", "svelte", "browser"] },
  { name: "Scrapers and feeds", terms: ["scraping", "scrape", "scraper", "scrapers", "crawler", "crawl", "feed", "feeds", "rss", "atom"] },
  { name: "Databases", terms: ["database", "databases", "sqlite", "sql", "postgres", "postgresql", "mysql", "datasette"] },
  { name: "Plugins", terms: ["plugin", "plugins", "extension", "extensions", "addon"] },
  { name: "WebAssembly", terms: ["webassembly", "wasm", "pyodide", "emscripten"] },
  { name: "Command-line tools", terms: ["cli", "command", "terminal", "shell", "click"] },
  { name: "Benchmarks", terms: ["benchmark", "benchmarks", "performance", "profiling"] },
  { name: "Text search", terms: ["regex", "regexp", "grep", "ripgrep", "pcre", "pcre2", "unicode", "utf8", "string", "strings", "automata", "finite", "search"] },
  { name: "Rust crates", terms: ["crate", "crates", "rust", "cargo"] },
  { name: "Desktop and X11", terms: ["x11", "xcb", "ewmh", "icccm", "xgb", "wm"] },
  { name: "Games and sports", terms: ["game", "games", "nfl", "sports", "gaming"] },
  { name: "3D graphics", terms: ["blender", "render", "rendering", "3d", "graphics", "shader", "opengl", "webgl", "threejs"] },
  { name: "Research papers", terms: ["papers", "paper", "arxiv", "citation", "citations", "nips", "neurips"] },
  { name: "Social media", terms: ["twitter", "tweets", "mastodon", "fediverse", "bluesky"] },
  { name: "Nature data", terms: ["inaturalist", "naturalist", "birds", "wildlife", "species"] },
  { name: "Networking", terms: ["tcp", "udp", "router", "protocol", "packet", "vpn", "dns", "p2p", "webrtc", "turn"] },
  { name: "Hardware", terms: ["arduino", "firmware", "embedded", "fpga", "verilog", "microcontroller", "esp32", "raspberry"] },
  { name: "Data science", terms: ["pandas", "notebook", "notebooks", "jupyter", "numpy", "matplotlib", "visualization"] },
  { name: "Document conversion", terms: ["pandoc", "docx", "epub", "converting", "conversion", "converter"] },
  { name: "Markdown parsers", terms: ["markdown", "commonmark", "cmark", "libcmark", "djot", "markup", "parser", "parsing"] },
  { name: "Dotfiles", terms: ["dotfiles", "vim", "neovim", "emacs"] },
  { name: "Object tracking", terms: ["tracking", "tracker", "mot", "glmb", "rfs", "multisensor", "sensor", "sensors", "association", "kalman", "radar", "target", "targets", "object_tracking", "multi_object"] },
  { name: "Federated learning", terms: ["federated", "dpfl", "differential", "privacy", "gaussian", "mnist", "client", "clients", "drowsiness", "collaborative", "federated_learning", "differential_privacy"] },
  { name: "Earth observation", terms: ["carbon", "co2", "methane", "ghg", "sentinel", "satellite", "nasa", "emissions", "climate"] },
  { name: "Optimization and assignment", terms: ["assignment", "assignments", "lap", "linear", "hungarian", "solver", "differentiable", "optimization", "linear_assignment"] },
].map((domain) => ({
  name: domain.name,
  terms: new Map(
    domain.terms.map((entry) =>
      typeof entry === "string" ? [entry, 1] : [entry.t, entry.w],
    ),
  ),
}));

/**
 * Compare two strings without locale rules, so output is identical everywhere.
 *
 * Parameters
 * ----------
 * a
 *     First string.
 * b
 *     Second string.
 *
 * Returns
 * -------
 * order
 *     -1, 0 or 1.
 */
function cmp(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Parse a date value to milliseconds, or NaN when absent or invalid.
 *
 * Parameters
 * ----------
 * value
 *     Date, ISO string or empty value.
 *
 * Returns
 * -------
 * ms
 *     Milliseconds since epoch, or NaN.
 */
function toMs(value) {
  if (!value) return NaN;
  return new Date(value).getTime();
}

/**
 * Read one field, preferring the raw repo record over the AtlasData node.
 * A field is known only when the source carries it.
 *
 * Parameters
 * ----------
 * raw
 *     Raw repo record or undefined.
 * key
 *     Field name in the raw record.
 *
 * Returns
 * -------
 * field
 *     { known, value }.
 */
function rawField(raw, key) {
  if (raw && Object.hasOwn(raw, key)) return { known: true, value: raw[key] };
  return { known: false, value: undefined };
}

/**
 * Merge an AtlasData node with its raw repo record into one flat record, and
 * note which facts the data actually shows.
 *
 * Parameters
 * ----------
 * node
 *     AtlasData node.
 * raw
 *     Raw repo record with the same name, or undefined.
 * licenceSeen
 *     True when the node data source reports licences for at least one repo.
 * username
 *     Profile owner.
 *
 * Returns
 * -------
 * record
 *     Flat repo record used by every answer.
 */
function buildRecord(node, raw, licenceSeen, username) {
  const name = node.repoName;

  const descField = rawField(raw, "description");
  const description = (descField.known ? descField.value : node.description) ?? "";

  const readmeField = rawField(raw, "readme");
  let readme = { known: true, value: Boolean(node.hasReadme), length: 0 };
  if (readmeField.known) {
    if (typeof readmeField.value === "string") {
      const cleaned = cleanReadme(readmeField.value, Infinity);
      readme = { known: true, value: readmeField.value.trim().length > 0, length: cleaned.length };
    } else {
      readme = { known: false, value: false, length: 0 };
    }
  } else if (node.hasReadme) {
    readme.length = (node.readmeExcerpt ?? "").length;
  }

  const topicsField = rawField(raw, "topics");
  const topics = {
    known: topicsField.known && Array.isArray(topicsField.value),
    value: Array.isArray(topicsField.value) ? topicsField.value : [],
  };

  const licenceField = rawField(raw, "license");
  const licenceValue = licenceField.known ? licenceField.value : node.license;
  const licence = {
    known: licenceField.known || licenceSeen,
    value: licenceValue ?? null,
  };

  const forkField = rawField(raw, "fork");
  const fork = forkField.known ? Boolean(forkField.value) : node.typeId === "fork-or-mirror";

  const archivedField = rawField(raw, "archived");
  const archived = {
    known: archivedField.known || !raw,
    value: archivedField.known ? Boolean(archivedField.value) : Boolean(node.archived),
  };

  const createdAt = rawField(raw, "createdAt").value ?? raw?.created_at ?? "";
  const pushedAt = node.pushedAt || rawField(raw, "pushedAt").value || raw?.pushed_at || "";

  const langBytes = raw && raw.languages && typeof raw.languages === "object"
    ? Object.fromEntries(
        Object.entries(raw.languages).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]),
      )
    : {};

  return {
    name,
    url: node.htmlUrl || raw?.htmlUrl || `https://github.com/${username}/${name}`,
    clusterId: node.clusterId,
    description,
    readme,
    topics,
    licence,
    fork,
    archived,
    createdAt,
    pushedAt,
    stars: Number(node.stars ?? raw?.stargazersCount ?? 0) || 0,
    forks: Number(node.forks ?? raw?.forksCount ?? 0) || 0,
    sizeKB: Number(raw?.sizeKB ?? raw?.size ?? 0) || 0,
    commitCount: raw?.commitCount,
    language: node.language ?? raw?.language ?? null,
    languageBytes: langBytes,
    dependencies: Array.isArray(node.dependencies) ? node.dependencies : [],
    topTerms: Array.isArray(node.topTerms) ? node.topTerms : [],
    isProfile: node.typeId === "profile-readme" || name.toLowerCase() === String(username).toLowerCase(),
  };
}

/**
 * Rank repos by how much others use them (stars, then forks), then docs and recency.
 *
 * Parameters
 * ----------
 * a
 *     First repo record.
 * b
 *     Second repo record.
 *
 * Returns
 * -------
 * order
 *     Negative when a ranks first.
 */
function byUse(a, b) {
  return (
    b.stars + b.forks - (a.stars + a.forks) ||
    b.stars - a.stars ||
    b.readme.length - a.readme.length ||
    (toMs(b.pushedAt) || 0) - (toMs(a.pushedAt) || 0) ||
    cmp(a.name, b.name)
  );
}

/**
 * Choose the best repo of a group, skipping forks and archived repos when possible.
 *
 * Parameters
 * ----------
 * records
 *     Repo records of one group.
 *
 * Returns
 * -------
 * name
 *     Repo name, or null for an empty group.
 */
function bestOf(records) {
  const own = records.filter((r) => !r.fork && !r.archived.value && !r.isProfile);
  const pool = own.length > 0 ? own : records;
  if (pool.length === 0) return null;
  return [...pool].sort(byUse)[0].name;
}

/**
 * Turn a word or topic into a capitalised plain phrase.
 *
 * Parameters
 * ----------
 * word
 *     Raw word, possibly hyphenated.
 *
 * Returns
 * -------
 * phrase
 *     Words joined by spaces, first letter upper case.
 */
function plainWord(word) {
  const text = String(word).replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Most common primary language of a group, when it covers at least 60 percent of it.
 *
 * Parameters
 * ----------
 * records
 *     Repo records of one group.
 *
 * Returns
 * -------
 * language
 *     Language name or null.
 */
function dominantLanguage(records) {
  const counts = new Map();
  for (const r of records) {
    if (r.language) counts.set(r.language, (counts.get(r.language) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0];
  if (!top || top[1] < Math.max(1, Math.ceil(records.length * 0.6))) return null;
  return top[0];
}

/**
 * Name one cluster in plain words from its README keywords, top terms and topics.
 *
 * Parameters
 * ----------
 * cluster
 *     AtlasData cluster or undefined.
 * records
 *     Repo records in the cluster.
 *
 * Returns
 * -------
 * naming
 *     { name, key }: the plain area name, and the main topic it starts with.
 *     Clusters that share a key become one area, so names never repeat.
 */
function nameCluster(cluster, records) {
  const named = (name, key = name) => ({ name, key });
  if (!cluster || cluster.isUncertain || records.length === 0) return named(OTHER_NAME);

  const termCounts = new Map();
  const bump = (term, n) => termCounts.set(term, (termCounts.get(term) ?? 0) + n);
  const topTermCounts = new Map();
  for (const r of records) {
    for (const t of new Set(r.topTerms.map((x) => String(x).toLowerCase()))) {
      topTermCounts.set(t, (topTermCounts.get(t) ?? 0) + 1);
    }
  }
  const docCounts = cluster.keywordDocCounts ?? {};
  for (const term of new Set([...Object.keys(docCounts), ...topTermCounts.keys()])) {
    bump(term, Math.max(Number(docCounts[term] ?? 0), topTermCounts.get(term) ?? 0));
  }
  const nameCounts = new Map();
  for (const r of records) {
    for (const t of new Set(splitIdentifier(r.name))) {
      nameCounts.set(t, (nameCounts.get(t) ?? 0) + 1);
      if (!Object.hasOwn(docCounts, t) && !topTermCounts.has(t)) bump(t, 1);
    }
  }
  const topicCounts = new Map();
  for (const r of records) {
    for (const topic of new Set(r.topics.value.map((x) => String(x).toLowerCase()))) {
      topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
      const parts = topic.split("-").filter(Boolean);
      for (const part of new Set([topic, ...parts])) bump(part, 2);
    }
  }

  const scored = DOMAINS.map((domain) => {
    let score = 0;
    for (const [term, weight] of domain.terms) score += (termCounts.get(term) ?? 0) * weight;
    return { name: domain.name, score };
  })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score || cmp(a.name, b.name));

  const minScore = Math.max(2, records.length * 0.4);
  if (scored.length > 0 && scored[0].score >= minScore) {
    const [first, second] = scored;
    const joinable = second && !first.name.includes(" and ") && !second.name.includes(" and ");
    if (joinable && second.score >= Math.max(minScore, first.score * 0.5)) {
      const word = second.name.split(" ")[0];
      const tail = PROPER_START.has(word)
        ? second.name
        : second.name.charAt(0).toLowerCase() + second.name.slice(1);
      return named(`${first.name} and ${tail}`, first.name);
    }
    return named(first.name);
  }

  const sharedTopics = [...topicCounts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));
  if (sharedTopics.length > 0) return named(plainWord(sharedTopics[0][0]));

  const lang = dominantLanguage(records);
  if (lang) return named(`${lang} projects`);

  const words = (cluster.keywords ?? []).filter((w) => /^[a-z][a-z0-9]{3,}$/.test(w));
  const family = words.find((w) => (nameCounts.get(w) ?? 0) >= 2);
  if (family) return named(`${plainWord(family)} and related`);
  if (words.length >= 2) return named(`${plainWord(words[0])} and ${words[1]}`);
  if (words.length === 1) return named(plainWord(words[0]));
  return named(OTHER_NAME);
}

/**
 * Lower-case slug of an area name, unique within the profile.
 *
 * Parameters
 * ----------
 * name
 *     Area name.
 * used
 *     Set of ids already taken.
 *
 * Returns
 * -------
 * id
 *     Unique slug.
 */
function slugId(name, used) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "area";
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  used.add(id);
  return id;
}

/**
 * One-line plain summary of an area.
 *
 * Parameters
 * ----------
 * records
 *     Repo records in the area.
 * best
 *     Best repo name.
 *
 * Returns
 * -------
 * summary
 *     Short sentence that names the best repo.
 */
function areaSummary(records, best) {
  const count = `${records.length} repo${records.length === 1 ? "" : "s"}`;
  const lang = dominantLanguage(records);
  const head = lang ? `${count}, mostly ${lang}.` : `${count}.`;
  return best ? `${head} Best known: ${best}.` : head;
}

/**
 * Build the areas answer: rename clusters in plain words, merge clusters on the
 * same main topic so area names are unique, and fold the smallest into "Other work" beyond MAX_AREAS.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData.
 * records
 *     Repo records.
 *
 * Returns
 * -------
 * result
 *     { areas, areaOfRepo } where areaOfRepo maps repo name to area id.
 */
function buildAreas(atlas, records) {
  const clusterById = new Map((atlas.clusters ?? []).map((c) => [c.id, c]));
  const byCluster = new Map();
  for (const r of records) {
    const cid = clusterById.has(r.clusterId) ? r.clusterId : -1;
    if (!byCluster.has(cid)) byCluster.set(cid, []);
    byCluster.get(cid).push(r);
  }

  const groups = new Map();
  for (const cid of [...byCluster.keys()].sort((a, b) => a - b)) {
    const members = byCluster.get(cid);
    const { name, key } = nameCluster(clusterById.get(cid), members);
    if (!groups.has(key)) groups.set(key, { name, records: [], clusterIds: [] });
    const group = groups.get(key);
    // Two clusters on the same main topic ("Neural networks" and "Neural
    // networks and data science") become one area named by that topic.
    if (group.name !== name) group.name = key;
    group.records.push(...members);
    group.clusterIds.push(cid);
  }

  let ordered = [...groups.values()].sort(
    (a, b) =>
      (a.name === OTHER_NAME) - (b.name === OTHER_NAME) ||
      b.records.length - a.records.length ||
      cmp(a.name, b.name),
  );
  if (ordered.length > MAX_AREAS) {
    const named = ordered.filter((g) => g.name !== OTHER_NAME);
    const keep = named.slice(0, MAX_AREAS - 1);
    const other = { name: OTHER_NAME, records: [], clusterIds: [] };
    for (const g of ordered) {
      if (keep.includes(g)) continue;
      other.records.push(...g.records);
      other.clusterIds.push(...g.clusterIds);
    }
    ordered = [...keep, other];
  }

  const used = new Set();
  const areaOfRepo = new Map();
  const areas = ordered.map((g) => {
    const id = slugId(g.name, used);
    const repos = [...g.records].sort(byUse).map((r) => r.name);
    for (const repo of repos) areaOfRepo.set(repo, id);
    const bestRepo = bestOf(g.records);
    return {
      id,
      name: g.name,
      summary: areaSummary(g.records, bestRepo),
      bestRepo,
      repoCount: repos.length,
      repos,
      clusterIds: [...g.clusterIds].sort((a, b) => a - b),
    };
  });
  return { areas, areaOfRepo };
}

/**
 * Build the start-here answer: 3 to 5 picks with one short reason each.
 *
 * Parameters
 * ----------
 * records
 *     Repo records.
 * areas
 *     Areas answer.
 * areaOfRepo
 *     Map of repo name to area id.
 *
 * Returns
 * -------
 * picks
 *     Pick list.
 */
function buildStartHere(records, areas, areaOfRepo) {
  const pool = records.filter((r) => !r.fork && !r.archived.value && !r.isProfile);
  const picks = [];
  const taken = new Set();
  const add = (record, kind, reason, count) => {
    if (!record || taken.has(record.name) || picks.length >= MAX_PICKS) return;
    taken.add(record.name);
    const pick = { repo: record.name, reason, kind, areaId: areaOfRepo.get(record.name) ?? null };
    if (count !== undefined) pick.count = count;
    picks.push(pick);
  };
  const top = (list, score) =>
    [...list].filter((r) => !taken.has(r.name)).sort((a, b) => score(b) - score(a) || byUse(a, b))[0];

  const starred = top(pool.filter((r) => r.stars > 0), (r) => r.stars);
  if (starred) add(starred, "stars", `Most starred (${starred.stars} star${starred.stars === 1 ? "" : "s"})`, starred.stars);

  const forked = top(pool.filter((r) => r.forks > 0), (r) => r.forks);
  if (forked) add(forked, "forks", `Most forked (${forked.forks} fork${forked.forks === 1 ? "" : "s"})`, forked.forks);

  const documented = top(
    pool.filter((r) => r.readme.value && r.readme.length >= 200 && r.description),
    (r) => r.readme.length,
  );
  if (documented) add(documented, "docs", "Best documented");

  const recent = top(
    pool.filter((r) => r.readme.value && r.readme.length >= 200 && r.description && Number.isFinite(toMs(r.pushedAt))),
    (r) => toMs(r.pushedAt),
  );
  if (recent) add(recent, "recent", "Latest serious work");

  for (const area of areas) {
    if (picks.length >= 3) break;
    const best = top(pool.filter((r) => areaOfRepo.get(r.name) === area.id), () => 0);
    if (best) add(best, "area", `Best in ${area.name}`);
  }
  return picks;
}

/**
 * Activity state for a number of days since the last push.
 *
 * Parameters
 * ----------
 * days
 *     Days since last push, or NaN.
 *
 * Returns
 * -------
 * state
 *     "active", "slowing", "dormant" or "unknown".
 */
function stateFor(days) {
  if (!Number.isFinite(days)) return "unknown";
  if (days <= ACTIVE_DAYS) return "active";
  if (days <= SLOWING_DAYS) return "slowing";
  return "dormant";
}

/**
 * Build the activity answer measured from a fixed reference date.
 *
 * Parameters
 * ----------
 * records
 *     Repo records.
 * areas
 *     Areas answer.
 * areaOfRepo
 *     Map of repo name to area id.
 * referenceMs
 *     Reference time in milliseconds.
 *
 * Returns
 * -------
 * activity
 *     Activity answer.
 */
function buildActivity(records, areas, areaOfRepo, referenceMs) {
  const repos = records
    .map((r) => {
      const pushMs = toMs(r.pushedAt);
      const days = Number.isFinite(pushMs) ? Math.max(0, Math.floor((referenceMs - pushMs) / DAY_MS)) : null;
      return {
        repo: r.name,
        state: stateFor(days ?? NaN),
        pushedAt: r.pushedAt || null,
        days,
        archived: r.archived.value,
      };
    })
    .sort((a, b) => (a.days ?? Infinity) - (b.days ?? Infinity) || cmp(a.repo, b.repo));

  const byArea = areas.map((area) => {
    const row = { areaId: area.id, active: 0, slowing: 0, dormant: 0, unknown: 0, repos: { active: [], slowing: [], dormant: [] } };
    for (const item of repos) {
      if (areaOfRepo.get(item.repo) !== area.id) continue;
      row[item.state] += 1;
      if (row.repos[item.state]) row.repos[item.state].push(item.repo);
    }
    return row;
  });

  const allCreated = records.length > 0 && records.every((r) => Number.isFinite(toMs(r.createdAt)));
  const byYearBasis = allCreated ? "created" : "pushed";
  const years = new Map();
  for (const r of records) {
    const ms = toMs(byYearBasis === "created" ? r.createdAt : r.pushedAt);
    if (!Number.isFinite(ms)) continue;
    const year = new Date(ms).getUTCFullYear();
    if (!years.has(year)) years.set(year, {});
    const counts = years.get(year);
    const areaId = areaOfRepo.get(r.name);
    counts[areaId] = (counts[areaId] ?? 0) + 1;
  }
  const byYear = [...years.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, counts]) => ({
      year,
      counts: Object.fromEntries(areas.filter((a) => counts[a.id]).map((a) => [a.id, counts[a.id]])),
    }));

  return { referenceDate: new Date(referenceMs).toISOString(), repos, byArea, byYear, byYearBasis };
}

/**
 * Build the stack answer: languages and tools per area.
 *
 * Parameters
 * ----------
 * records
 *     Repo records.
 * areas
 *     Areas answer.
 * areaOfRepo
 *     Map of repo name to area id.
 *
 * Returns
 * -------
 * stack
 *     Stack list, one entry per area.
 */
function buildStack(records, areas, areaOfRepo) {
  return areas.map((area) => {
    const members = records.filter((r) => areaOfRepo.get(r.name) === area.id);
    const withBytes = members.filter((r) => Object.keys(r.languageBytes).length > 0);
    const basis =
      withBytes.length > 0 && members.every((r) => !r.language || Object.keys(r.languageBytes).length > 0)
        ? "bytes"
        : "primary";

    const langs = new Map();
    const entry = (name) => {
      if (!langs.has(name)) langs.set(name, { name, bytes: 0, repos: [] });
      return langs.get(name);
    };
    for (const r of members) {
      if (basis === "bytes") {
        for (const [lang, bytes] of Object.entries(r.languageBytes)) {
          const e = entry(lang);
          e.bytes += bytes;
          e.repos.push(r.name);
        }
      } else if (r.language) {
        entry(r.language).repos.push(r.name);
      }
    }
    const languages = [...langs.values()]
      .map((e) => ({ name: e.name, bytes: basis === "bytes" ? e.bytes : null, repoCount: e.repos.length, repos: e.repos.sort(cmp) }))
      .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0) || b.repoCount - a.repoCount || cmp(a.name, b.name))
      .slice(0, 5);

    const deps = new Map();
    for (const r of members) {
      for (const dep of new Set(r.dependencies)) {
        if (!deps.has(dep)) deps.set(dep, []);
        deps.get(dep).push(r.name);
      }
    }
    const tools = [...deps.entries()]
      .map(([name, repos]) => ({ name, repoCount: repos.length, repos: repos.sort(cmp) }))
      .sort((a, b) => b.repoCount - a.repoCount || cmp(a.name, b.name))
      .slice(0, 5);

    return { areaId: area.id, basis, languages, tools };
  });
}

/**
 * Build the tidy answer. Only flags what the data shows; unknown is never "missing".
 *
 * Parameters
 * ----------
 * records
 *     Repo records.
 * activity
 *     Activity answer.
 * duplicatePairs
 *     AtlasData duplicatePairs.
 *
 * Returns
 * -------
 * items
 *     Tidy items sorted by repo name, then issue order.
 */
function buildTidy(records, activity, duplicatePairs) {
  const items = [];
  const add = (repo, issue, repos = [repo]) =>
    items.push({ repo, issue, note: TIDY_ISSUES[issue], repos });
  const stateOf = new Map(activity.repos.map((a) => [a.repo, a.state]));
  const names = new Set(records.map((r) => r.name));

  for (const r of records) {
    if (r.archived.value) continue;
    if (r.fork) {
      const pushMs = toMs(r.pushedAt);
      const createdMs = toMs(r.createdAt);
      const untouched =
        r.commitCount === 0 ||
        (Number.isFinite(pushMs) && Number.isFinite(createdMs) && pushMs <= createdMs);
      if (untouched) add(r.name, "fork-untouched");
      continue;
    }
    if (!r.description.trim()) add(r.name, "no-description");
    if (r.readme.known && !r.readme.value) add(r.name, "no-readme");
    if (!r.isProfile && r.topics.known && r.topics.value.length === 0) add(r.name, "no-topics");
    if (!r.isProfile && r.licence.known && !r.licence.value) add(r.name, "no-licence");
    if (r.archived.known && stateOf.get(r.name) === "dormant") add(r.name, "dormant-not-archived");
  }

  for (const pair of duplicatePairs ?? []) {
    if (!names.has(pair.repoA) || !names.has(pair.repoB)) continue;
    add(pair.repoB, "near-duplicate", [pair.repoB, pair.repoA]);
  }

  const order = Object.keys(TIDY_ISSUES);
  return items.sort((a, b) => cmp(a.repo, b.repo) || order.indexOf(a.issue) - order.indexOf(b.issue));
}

/**
 * Build the five plain-word answers for one profile.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData from buildAtlasFromRaw (nodes, clusters, duplicatePairs, username).
 * options
 *     referenceDate: Date or ISO string that activity is measured from
 *     (defaults to atlas.generatedAt; the current time is never read).
 *     repos: optional raw repo records (same input as buildAtlasFromRaw) that
 *     add topics, licence, fork, creation date, README length and language bytes.
 *
 * Returns
 * -------
 * answers
 *     Object with username, referenceDate, areas, startHere, activity, stack, tidy and urls.
 */
export function buildAnswers(atlas, options = {}) {
  const referenceMs = toMs(options.referenceDate ?? atlas?.generatedAt);
  if (!Number.isFinite(referenceMs)) {
    throw new Error("buildAnswers needs a referenceDate");
  }
  const username = atlas?.username ?? "";
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const rawByName = new Map((options.repos ?? []).map((r) => [r.name, r]));
  const licenceSeen = nodes.some((n) => n.license);

  const records = nodes
    .map((node) => buildRecord(node, rawByName.get(node.repoName), licenceSeen, username))
    .sort((a, b) => cmp(a.name, b.name));

  const { areas, areaOfRepo } = buildAreas(atlas ?? {}, records);
  const startHere = buildStartHere(records, areas, areaOfRepo);
  const activity = buildActivity(records, areas, areaOfRepo, referenceMs);
  const stack = buildStack(records, areas, areaOfRepo);
  const tidy = buildTidy(records, activity, atlas?.duplicatePairs);
  const urls = Object.fromEntries(records.map((r) => [r.name, r.url]));

  return {
    username,
    referenceDate: activity.referenceDate,
    areas,
    startHere,
    activity,
    stack,
    tidy,
    urls,
  };
}
