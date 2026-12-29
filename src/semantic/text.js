import stopwords from "../rules/stopwords.json" with { type: "json" };

const STOPWORDS = new Set([
  ...stopwords.english,
  ...stopwords.vietnamese,
  ...stopwords.githubBoilerplate,
  ...stopwords.commonNames,
]);

/**
 * Strip code blocks, markup, badges, links, and URLs from a README excerpt.
 *
 * Parameters
 * ----------
 * markdown
 *     Raw README markdown or plain text content.
 * maxChars
 *     Maximum number of cleaned characters to return.
 *
 * Returns
 * -------
 * cleaned
 *     Normalized plain text snippet capped at maxChars.
 */
export function cleanReadme(markdown, maxChars = 1800) {
  if (!markdown) return "";
  let text = markdown;
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/~~~[\s\S]*?~~~/g, " ");
  text = text.replace(
    /@(?:article|inproceedings|misc|book)\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi,
    " ",
  );
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<[^>]+>/g, " ");
  text = text.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ");
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/`[^`]+`/g, " ");
  text = text.replace(/https?:\/\/\S+/g, " ");
  text = text.replace(/[#>*_|=~-]+/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  return text.slice(0, maxChars);
}

/**
 * Split camelCase, kebab-case, snake_case, and Unicode text into lowercase tokens.
 *
 * Parameters
 * ----------
 * text
 *     Input identifier or prose string.
 *
 * Returns
 * -------
 * tokens
 *     Array of non-empty lowercase token strings.
 */
export function splitIdentifier(text) {
  if (!text) return [];
  const decamel = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return decamel
    .toLowerCase()
    .split(/[^a-z0-9\p{L}]+/u)
    .filter(Boolean);
}

/**
 * Build a per-profile stopword set including common names and username fragments.
 *
 * Parameters
 * ----------
 * username
 *     GitHub username whose fragments should be excluded from keywords.
 *
 * Returns
 * -------
 * stopSet
 *     Set of lowercase tokens to filter out during extraction.
 */
export function buildStopwordSet(username) {
  const result = new Set(STOPWORDS);
  if (username) {
    for (const part of splitIdentifier(username)) {
      if (part.length >= 2) result.add(part);
    }
    result.add(username.toLowerCase());
  }
  return result;
}

const LANGUAGE_TOKENS = new Set([
  "python",
  "javascript",
  "typescript",
  "matlab",
  "jupyter",
  "notebook",
  "html",
  "css",
  "shell",
  "bash",
  "cmake",
  "tex",
  "go",
  "rust",
  "java",
  "cpp",
]);

/**
 * Determine whether a token should be retained for lexical clustering.
 *
 * Parameters
 * ----------
 * tok
 *     Candidate lowercase token.
 * stopSet
 *     Per-profile stopword set.
 *
 * Returns
 * -------
 * keep
 *     True when the token is long enough, non-numeric, and not a stopword.
 */
function isUsefulToken(tok, stopSet) {
  if (tok.length < 2) return false;
  if (/^\d+$/.test(tok)) return false;
  if (stopSet.has(tok)) return false;
  return true;
}

/**
 * Build underscore-joined domain bigrams from adjacent useful non-language tokens.
 *
 * Parameters
 * ----------
 * rawTokens
 *     Ordered tokens from a single field such as name, description, or topic.
 * stopSet
 *     Per-profile stopword set.
 *
 * Returns
 * -------
 * bigrams
 *     Array of underscore-joined adjacent token pairs.
 */
function buildBigrams(rawTokens, stopSet) {
  const filtered = rawTokens.filter(
    (tok) => isUsefulToken(tok, stopSet) && !LANGUAGE_TOKENS.has(tok),
  );
  const bigrams = [];
  for (let i = 0; i < filtered.length - 1; i += 1) {
    if (filtered[i] === filtered[i + 1]) continue;
    bigrams.push(`${filtered[i]}_${filtered[i + 1]}`);
  }
  return bigrams;
}

/**
 * Extract cleaned README text, weighted tokens, and embedding text for a repo.
 *
 * Repository name, description, and topics are repeated once to boost their
 * lexical weight relative to body text from the README. Raw programming
 * language names are excluded when the repo already has at least three
 * distinct non-language tokens so clustering favors topic over language.
 *
 * Parameters
 * ----------
 * repo
 *     Raw repository record containing name, description, topics, language, and readme.
 * username
 *     Profile username used to filter self-referential tokens.
 *
 * Returns
 * -------
 * extracted
 *     Object with cleanedReadme, filtered tokens array, and embeddingText string.
 */
export function extractTokens(repo, username) {
  const stopSet = buildStopwordSet(username);
  const topics = Array.isArray(repo.topics) ? repo.topics : [];
  const description = repo.description ?? "";
  const cleanedReadme = cleanReadme(repo.readme ?? "", 1800);

  const nameTokens = splitIdentifier(repo.name);
  const descTokens = splitIdentifier(description);
  const topicTokens = topics.flatMap((topic) => splitIdentifier(topic));
  const langTokens = repo.language ? splitIdentifier(repo.language) : [];
  const readmeTokens = splitIdentifier(cleanedReadme);

  const bigrams = [
    ...buildBigrams(nameTokens, stopSet),
    ...buildBigrams(descTokens, stopSet),
    ...topics.flatMap((topic) => buildBigrams(splitIdentifier(topic), stopSet)),
  ];

  const weighted = [
    ...nameTokens,
    ...nameTokens,
    ...descTokens,
    ...descTokens,
    ...topicTokens,
    ...topicTokens,
    ...langTokens,
    ...readmeTokens,
  ];

  const filteredTokens = weighted.filter((tok) => isUsefulToken(tok, stopSet));
  const nonLangTokens = filteredTokens.filter((tok) => !LANGUAGE_TOKENS.has(tok));
  const baseTokens = new Set(nonLangTokens).size >= 3 ? nonLangTokens : filteredTokens;
  const tokens = [...baseTokens, ...bigrams];

  const nameReadable = splitIdentifier(repo.name).join(" ");
  const topicReadable = topics.join(" ");
  const parts = [
    nameReadable,
    description,
    topicReadable,
    repo.language ?? "",
    cleanedReadme.slice(0, 1200),
  ].filter(Boolean);

  return {
    cleanedReadme,
    tokens,
    embeddingText: parts.join(". "),
  };
}
