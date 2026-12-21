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

/**
 * Extract cleaned README text, weighted tokens, and embedding text for a repo.
 *
 * Repository name, description, and topics are repeated once to boost their
 * lexical weight relative to body text from the README.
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

  const tokens = weighted.filter((tok) => {
    if (tok.length < 2) return false;
    if (/^\d+$/.test(tok)) return false;
    if (stopSet.has(tok)) return false;
    return true;
  });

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
