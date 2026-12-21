import repoTypeRules from "../rules/repo-types.json" with { type: "json" };

const RULES = [...repoTypeRules].sort((a, b) => b.priority - a.priority);

/**
 * Detect hyphenated repository prefixes shared by at least three repositories.
 *
 * Parameters
 * ----------
 * repoNames
 *     Array of repository names in a profile.
 *
 * Returns
 * -------
 * activePrefixes
 *     Set of lowercase prefixes ending with a hyphen that appear three or more times.
 */
export function detectPrefixGroups(repoNames) {
  const prefixCounts = new Map();
  for (const name of repoNames) {
    const idx = name.indexOf("-");
    if (idx > 1) {
      const prefix = name.slice(0, idx + 1).toLowerCase();
      prefixCounts.set(prefix, (prefixCounts.get(prefix) ?? 0) + 1);
    }
  }

  const activePrefixes = new Set();
  for (const [prefix, count] of prefixCounts) {
    if (count >= 3) activePrefixes.add(prefix);
  }
  return activePrefixes;
}

/**
 * Classify a repository into a purpose type using static JSON rules.
 *
 * Parameters
 * ----------
 * repo
 *     Repository record with name, description, readme, files, and fork flag.
 * username
 *     GitHub username owning the repository.
 * dependencies
 *     Normalized dependency package list for the repository.
 * activePrefixes
 *     Set of recurring plugin prefixes detected across the profile.
 *
 * Returns
 * -------
 * classification
 *     Object with typeId, English label, shape, confidence, and evidence list.
 */
export function classifyRepoType(
  repo,
  username,
  dependencies = [],
  activePrefixes = new Set(),
) {
  const name = repo.name ?? "";
  const description = repo.description ?? "";
  const readme = repo.readme ?? "";
  const files = Array.isArray(repo.files) ? repo.files : [];

  const nameLower = name.toLowerCase();
  const descLower = description.toLowerCase();
  const readmeLower = readme.slice(0, 4000).toLowerCase();
  const depSet = new Set(dependencies);

  let best = null;
  let bestComposite = -1;

  for (const rule of RULES) {
    let score = 0;
    const evidence = [];
    const signals = rule.signals ?? {};

    if (signals.isProfileRepo && nameLower === (username ?? "").toLowerCase()) {
      score += 2;
      evidence.push("Profile repository");
    }

    if (signals.isFork && repo.fork) {
      score += 2;
      evidence.push("Forked repository");
    }

    if (signals.prefixGroup) {
      for (const prefix of activePrefixes) {
        if (nameLower.startsWith(prefix)) {
          score += 1.1;
          evidence.push(`Group prefix ${prefix}*`);
          break;
        }
      }
    }

    if (signals.nameRegex) {
      const re = new RegExp(signals.nameRegex, "i");
      if (re.test(name)) {
        score += 1;
        evidence.push("Matches repo name");
      }
    }

    if (signals.descRegex && description) {
      const re = new RegExp(signals.descRegex, "i");
      if (re.test(descLower)) {
        score += 1.2;
        evidence.push("Matches description");
      }
    }

    if (signals.readmeRegex && readme) {
      const re = new RegExp(signals.readmeRegex, "i");
      if (re.test(readmeLower)) {
        score += 1;
        evidence.push("Matches README");
      }
    }

    if (signals.fileRegex && files.length > 0) {
      const re = new RegExp(signals.fileRegex, "i");
      const hit = files.find((file) => re.test(file));
      if (hit) {
        score += 1.2;
        evidence.push(`Has file ${hit}`);
      }
    }

    if (signals.depPackages && depSet.size > 0) {
      const hits = signals.depPackages.filter((pkg) =>
        depSet.has(pkg.toLowerCase()),
      );
      if (hits.length > 0) {
        score += 1.2;
        evidence.push(`Uses package ${hits.slice(0, 3).join(", ")}`);
      }
    }

    if (signals.fileExtRatio && files.length > 0) {
      const exts = signals.fileExtRatio.ext
        .split(",")
        .map((ext) => ext.trim().toLowerCase());
      const matchingCount = files.filter((file) =>
        exts.some((ext) => file.toLowerCase().endsWith(ext)),
      ).length;
      const ratio = matchingCount / files.length;
      if (ratio >= signals.fileExtRatio.minRatio) {
        score += signals.fileExtRatio.weight;
        evidence.push(
          `${Math.round(ratio * 100)}% files match ${signals.fileExtRatio.ext}`,
        );
      }
    }

    if (score >= rule.minScore) {
      const composite = score * 100 + rule.priority;
      if (composite > bestComposite) {
        bestComposite = composite;
        best = {
          typeId: rule.id,
          label: rule.label,
          shape: rule.shape,
          confidence: +Math.min(
            0.98,
            0.5 + (score - rule.minScore) * 0.25,
          ).toFixed(2),
          evidence,
        };
      }
    }
  }

  if (best) return best;

  return {
    typeId: "uncertain",
    label: "Uncertain",
    shape: "circle",
    confidence: 0,
    evidence: [],
  };
}
