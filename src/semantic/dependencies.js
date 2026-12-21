/**
 * Normalize a dependency package name for cross-manifest matching.
 *
 * Parameters
 * ----------
 * name
 *     Raw package name from a manifest file.
 *
 * Returns
 * -------
 * normalized
 *     Lowercase package identifier with leading scope symbol removed and underscores dashed.
 */
function normalizePkg(name) {
  return name.trim().toLowerCase().replace(/^@/, "").replace(/[_]/g, "-");
}

/**
 * Parse supported dependency manifests into a sorted list of unique packages.
 *
 * Supports package.json, requirements.txt, pyproject.toml, go.mod, and Cargo.toml.
 *
 * Parameters
 * ----------
 * manifests
 *     Map from manifest filename to raw file content.
 *
 * Returns
 * -------
 * packages
 *     Sorted array of normalized dependency names.
 */
export function parseManifests(manifests) {
  const deps = new Set();
  if (!manifests) return [];

  if (manifests["package.json"]) {
    try {
      const pkg = JSON.parse(manifests["package.json"]);
      for (const name of Object.keys(pkg.dependencies ?? {})) {
        deps.add(normalizePkg(name));
      }
      for (const name of Object.keys(pkg.devDependencies ?? {})) {
        deps.add(normalizePkg(name));
      }
    } catch {
      // Ignore malformed package.json files
    }
  }

  if (manifests["requirements.txt"]) {
    for (const rawLine of manifests["requirements.txt"].split(/\r?\n/)) {
      const line = rawLine.split("#")[0].trim();
      if (!line || line.startsWith("-")) continue;
      const match = line.match(/^([A-Za-z0-9_.-]+)/);
      if (match) deps.add(normalizePkg(match[1]));
    }
  }

  if (manifests["pyproject.toml"]) {
    const content = manifests["pyproject.toml"];
    const depBlockMatch = content.match(/dependencies\s*=\s*\[([\s\S]*?)\]/);
    if (depBlockMatch) {
      for (const match of depBlockMatch[1].matchAll(/["']([A-Za-z0-9_.-]+)/g)) {
        deps.add(normalizePkg(match[1]));
      }
    }
  }

  if (manifests["go.mod"]) {
    for (const rawLine of manifests["go.mod"].split(/\r?\n/)) {
      const line = rawLine.trim();
      const match = line.match(/^(?:require\s+)?([a-z0-9.-]+\/[^\s]+)/i);
      if (match) deps.add(match[1].toLowerCase());
    }
  }

  if (manifests["Cargo.toml"]) {
    const depSection = manifests["Cargo.toml"].split(/\[dependencies\]/i)[1] ?? "";
    const untilNext = depSection.split(/\n\[/)[0] ?? "";
    for (const rawLine of untilNext.split(/\r?\n/)) {
      const match = rawLine.trim().match(/^([A-Za-z0-9_-]+)\s*=/);
      if (match) deps.add(normalizePkg(match[1]));
    }
  }

  return Array.from(deps).sort();
}

/**
 * Compute pairwise Jaccard similarity and shared-dependency edges across repos.
 *
 * Parameters
 * ----------
 * repoNames
 *     Ordered list of repository names.
 * depLists
 *     Ordered list of normalized dependency arrays matching repoNames.
 *
 * Returns
 * -------
 * result
 *     Object containing the symmetric similarity matrix and edge records.
 */
export function computeDependencySimilarity(repoNames, depLists) {
  const n = repoNames.length;
  const matrix = Array.from({ length: n }, () => new Array(n).fill(0));
  const edges = [];
  const sets = depLists.map((list) => new Set(list));

  for (let i = 0; i < n; i += 1) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < n; j += 1) {
      const setA = sets[i];
      const setB = sets[j];
      if (setA.size === 0 || setB.size === 0) continue;

      const shared = [];
      for (const dep of setA) {
        if (setB.has(dep)) shared.push(dep);
      }
      if (shared.length === 0) continue;

      const unionSize = setA.size + setB.size - shared.length;
      const jaccard = unionSize > 0 ? shared.length / unionSize : 0;
      matrix[i][j] = jaccard;
      matrix[j][i] = jaccard;
      edges.push({
        source: repoNames[i],
        target: repoNames[j],
        sharedDeps: shared.sort(),
        jaccard: +jaccard.toFixed(4),
      });
    }
  }

  return { matrix, edges };
}
