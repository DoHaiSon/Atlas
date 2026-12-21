import stopwordsData from "../rules/stopwords.json" with { type: "json" };
import type { RawRepo } from "./types.js";

const STOPWORDS = new Set<string>([
  ...stopwordsData.english,
  ...stopwordsData.vietnamese,
  ...stopwordsData.githubBoilerplate,
  ...stopwordsData.commonNames
]);

export function cleanReadme(markdown: string, maxChars = 1800): string {
  if (!markdown) return "";
  let text = markdown;
  // Remove fenced code blocks
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/~~~[\s\S]*?~~~/g, " ");
  // Remove BibTeX blocks
  text = text.replace(/@(?:article|inproceedings|misc|book)\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, " ");
  // Remove HTML comments and tags
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<[^>]+>/g, " ");
  // Remove markdown image badges and images
  text = text.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ");
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  // Unwrap markdown links while keeping anchor label
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // Remove inline code and bare URLs
  text = text.replace(/`[^`]+`/g, " ");
  text = text.replace(/https?:\/\/\S+/g, " ");
  // Collapse whitespace
  text = text.replace(/[#>*_|=~-]+/g, " ");
  text = text.replace(/\s+/g, " ").trim();
  return text.slice(0, maxChars);
}

export function splitIdentifier(text: string): string[] {
  if (!text) return [];
  // Split camelCase / PascalCase before lowercasing
  const decamel = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return decamel
    .toLowerCase()
    .split(/[^a-z0-9\p{L}]+/u)
    .filter(Boolean);
}

export function buildStopwordSet(username: string): Set<string> {
  const result = new Set(STOPWORDS);
  for (const part of splitIdentifier(username)) {
    if (part.length >= 2) result.add(part);
  }
  result.add(username.toLowerCase());
  return result;
}

export function extractTokens(repo: RawRepo, username: string): {
  cleanedReadme: string;
  tokens: string[];
  embeddingText: string;
} {
  const stopSet = buildStopwordSet(username);
  const cleanedReadme = cleanReadme(repo.readme, 1800);

  const nameTokens = splitIdentifier(repo.name);
  const descTokens = splitIdentifier(repo.description);
  const topicTokens = repo.topics.flatMap((t) => splitIdentifier(t));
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
    ...readmeTokens
  ];

  const tokens = weighted.filter((tok) => {
    if (tok.length < 2) return false;
    if (/^\d+$/.test(tok)) return false;
    if (stopSet.has(tok)) return false;
    return true;
  });

  const nameReadable = splitIdentifier(repo.name).join(" ");
  const topicReadable = repo.topics.join(" ");
  const parts = [
    nameReadable,
    repo.description,
    topicReadable,
    repo.language ?? "",
    cleanedReadme.slice(0, 1200)
  ].filter(Boolean);

  return {
    cleanedReadme,
    tokens,
    embeddingText: parts.join(". ")
  };
}
