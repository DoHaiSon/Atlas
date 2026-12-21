import rulesData from "../rules/repo-types.json" with { type: "json" };
import type { RawRepo, RepoTypeMatch, StarShape } from "./types.js";

interface RepoTypeRule {
  id: string;
  labelVi: string;
  shape: StarShape;
  priority: number;
  minScore: number;
  signals: {
    isProfileRepo?: boolean;
    isFork?: boolean;
    prefixGroup?: boolean;
    nameRegex?: string;
    descRegex?: string;
    readmeRegex?: string;
    fileRegex?: string;
    depPackages?: string[];
    fileExtRatio?: { ext: string; minRatio: number; weight: number };
  };
}

const RULES = [...(rulesData as RepoTypeRule[])].sort((a, b) => b.priority - a.priority);

export function detectPrefixGroups(repoNames: string[]): Set<string> {
  const prefixCounts = new Map<string, number>();
  for (const name of repoNames) {
    const idx = name.indexOf("-");
    if (idx > 1) {
      const prefix = name.slice(0, idx + 1).toLowerCase();
      prefixCounts.set(prefix, (prefixCounts.get(prefix) ?? 0) + 1);
    }
  }
  const activePrefixes = new Set<string>();
  for (const [prefix, count] of prefixCounts) {
    if (count >= 3) activePrefixes.add(prefix);
  }
  return activePrefixes;
}

export function classifyRepoType(
  repo: RawRepo,
  username: string,
  dependencies: string[],
  activePrefixes: Set<string>
): RepoTypeMatch {
  const nameLower = repo.name.toLowerCase();
  const descLower = repo.description.toLowerCase();
  const readmeLower = repo.readme.slice(0, 4000).toLowerCase();
  const depSet = new Set(dependencies);

  let best: RepoTypeMatch | null = null;
  let bestComposite = -1;

  for (const rule of RULES) {
    let score = 0;
    const evidence: string[] = [];
    const s = rule.signals;

    if (s.isProfileRepo && nameLower === username.toLowerCase()) {
      score += 2.0;
      evidence.push("Tên repo trùng tên tài khoản");
    }

    if (s.isFork && repo.fork) {
      score += 2.0;
      evidence.push("Repo là bản fork");
    }

    if (s.prefixGroup) {
      for (const prefix of activePrefixes) {
        if (nameLower.startsWith(prefix)) {
          score += 1.1;
          evidence.push(`Tiền tố nhóm ${prefix}*`);
          break;
        }
      }
    }

    if (s.nameRegex) {
      const re = new RegExp(s.nameRegex, "i");
      if (re.test(repo.name)) {
        score += 1.0;
        evidence.push(`Khớp tên repo`);
      }
    }

    if (s.descRegex && repo.description) {
      const re = new RegExp(s.descRegex, "i");
      if (re.test(descLower)) {
        score += 1.2;
        evidence.push(`Khớp mô tả`);
      }
    }

    if (s.readmeRegex && repo.readme) {
      const re = new RegExp(s.readmeRegex, "i");
      if (re.test(readmeLower)) {
        score += 1.0;
        evidence.push(`Khớp nội dung README`);
      }
    }

    if (s.fileRegex && repo.files.length > 0) {
      const re = new RegExp(s.fileRegex, "i");
      const hit = repo.files.find((f) => re.test(f));
      if (hit) {
        score += 1.2;
        evidence.push(`Có file ${hit}`);
      }
    }

    if (s.depPackages && depSet.size > 0) {
      const hits = s.depPackages.filter((pkg) => depSet.has(pkg.toLowerCase()));
      if (hits.length > 0) {
        score += 1.2;
        evidence.push(`Thư viện ${hits.slice(0, 3).join(", ")}`);
      }
    }

    if (s.fileExtRatio && repo.files.length > 0) {
      const exts = s.fileExtRatio.ext.split(",").map((e) => e.trim().toLowerCase());
      const matchingCount = repo.files.filter((f) =>
        exts.some((ext) => f.toLowerCase().endsWith(ext))
      ).length;
      const ratio = matchingCount / repo.files.length;
      if (ratio >= s.fileExtRatio.minRatio) {
        score += s.fileExtRatio.weight;
        evidence.push(`${Math.round(ratio * 100)}% file thuộc loại ${s.fileExtRatio.ext}`);
      }
    }

    if (score >= rule.minScore) {
      const composite = score * 100 + rule.priority;
      if (composite > bestComposite) {
        bestComposite = composite;
        best = {
          typeId: rule.id,
          labelVi: rule.labelVi,
          shape: rule.shape,
          confidence: +Math.min(0.98, 0.5 + (score - rule.minScore) * 0.25).toFixed(2),
          evidence
        };
      }
    }
  }

  if (best) return best;

  return {
    typeId: "uncertain",
    labelVi: "Chưa rõ",
    shape: "circle",
    confidence: 0,
    evidence: []
  };
}
