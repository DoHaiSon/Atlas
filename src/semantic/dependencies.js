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

// Build, lint, test and type tooling: shared by many repos, says nothing about what they do.
const TOOLING = [
  /^(pytest|pytest-.+|coverage|tox|nox|black|ruff|flake8|pylint|mypy|isort|pre-commit|setuptools|setuptools-scm|wheel|twine|build|hatchling|poetry-core|pip|cython)$/,
  /^(eslint|eslint-.+|.+\/eslint-plugin|typescript-eslint\/.+|prettier|prettier-.+|typescript|types\/.+|ts-node|tsx|nodemon|husky|lint-staged|vitest|jest|mocha|chai|babel\/.+|babel-.+|webpack|webpack-.+|rollup|rollup-.+|vite|esbuild|playwright\/test|playwright|jsdom|rimraf|concurrently|cross-env|npm-run-all)$/,
  /^(criterion|quickcheck-macros|pretty-assertions|cc|pkg-config|bindgen)$/,
  /^github\.com\/stretchr\/testify/,
];

// Everyday packages: shared by unrelated repos, so they only count beside a rarer one.
const GENERIC = new Set([
  "numpy", "scipy", "pandas", "matplotlib", "requests", "httpx", "urllib3", "tqdm", "pyyaml", "python-dotenv",
  "click", "rich", "typing-extensions", "six", "pydantic", "torch", "torchvision", "tensorflow", "jax", "scikit-learn",
  "flask", "django", "fastapi", "uvicorn", "starlette", "jinja2", "pillow", "beautifulsoup4", "lxml", "openai",
  "react", "react-dom", "vue", "lodash", "axios", "express", "dotenv", "chalk", "commander", "yargs", "uuid",
  "log", "env-logger", "anyhow", "thiserror", "serde", "serde-json", "serde-derive", "rand", "lazy-static",
  "once-cell", "libc", "tokio", "clap", "regex", "bytes", "futures", "cookiecutter",
]);

/**
 * How much a shared dependency says about two repos belonging together.
 *
 * Parameters
 * ----------
 * depLists
 *     Dependency arrays, one per repo of the profile.
 *
 * Returns
 * -------
 * rarity
 *     { weight(dep), rare(dep) }. weight is 0 for tooling and for packages in
 *     more than 40% of repos, smaller for everyday packages, larger when few
 *     repos use it. rare is true for a package that alone is a reason.
 */
export function dependencyRarity(depLists) {
  const n = depLists.length;
  const df = new Map();
  for (const list of depLists) for (const dep of new Set(list ?? [])) df.set(dep, (df.get(dep) ?? 0) + 1);
  const tooling = (dep) => TOOLING.some((re) => re.test(dep));
  const universal = (dep) => n >= 5 && (df.get(dep) ?? 0) > 0.4 * n;
  function weight(dep) {
    const count = df.get(dep) ?? 0;
    if (count === 0 || tooling(dep) || universal(dep)) return 0;
    const idf = Math.log(1 + n / count);
    return GENERIC.has(dep) ? idf * 0.25 : idf;
  }
  function rare(dep) {
    const count = df.get(dep) ?? 0;
    return weight(dep) > 0 && !GENERIC.has(dep) && count <= Math.max(2, Math.ceil(0.25 * n));
  }
  return { weight, rare };
}
