import type { DependencyEdge } from "./types.js";

function normalizePkg(name: string): string {
  return name.trim().toLowerCase().replace(/^@/, "").replace(/[_]/g, "-");
}

export function parseManifests(manifests: Record<string, string>): string[] {
  const deps = new Set<string>();

  if (manifests["package.json"]) {
    try {
      const pkg = JSON.parse(manifests["package.json"]) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      for (const name of Object.keys(pkg.dependencies ?? {})) {
        deps.add(normalizePkg(name));
      }
      for (const name of Object.keys(pkg.devDependencies ?? {})) {
        deps.add(normalizePkg(name));
      }
    } catch {
      // Ignore malformed package.json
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
      for (const m of depBlockMatch[1].matchAll(/["']([A-Za-z0-9_.-]+)/g)) {
        deps.add(normalizePkg(m[1]));
      }
    }
  }

  if (manifests["go.mod"]) {
    for (const rawLine of manifests["go.mod"].split(/\r?\n/)) {
      const line = rawLine.trim();
      const m = line.match(/^(?:require\s+)?([a-z0-9.-]+\/[^\s]+)/i);
      if (m) deps.add(m[1].toLowerCase());
    }
  }

  if (manifests["Cargo.toml"]) {
    const depSection = manifests["Cargo.toml"].split(/\[dependencies\]/i)[1] ?? "";
    const untilNext = depSection.split(/\n\[/)[0] ?? "";
    for (const rawLine of untilNext.split(/\r?\n/)) {
      const m = rawLine.trim().match(/^([A-Za-z0-9_-]+)\s*=/);
      if (m) deps.add(normalizePkg(m[1]));
    }
  }

  return Array.from(deps).sort();
}

export function computeDependencySimilarity(
  repoNames: string[],
  depLists: string[][]
): { matrix: number[][]; edges: DependencyEdge[] } {
  const n = repoNames.length;
  const matrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const edges: DependencyEdge[] = [];
  const sets = depLists.map((list) => new Set(list));

  for (let i = 0; i < n; i += 1) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < n; j += 1) {
      const setA = sets[i];
      const setB = sets[j];
      if (setA.size === 0 || setB.size === 0) continue;

      const shared: string[] = [];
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
        jaccard: +jaccard.toFixed(4)
      });
    }
  }

  return { matrix, edges };
}
