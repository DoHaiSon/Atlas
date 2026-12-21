#!/usr/bin/env bash
# Export a GitHub profile to atlas-input.json for offline Mode C in Atlas.
# Requires gh CLI (authenticated) and python3.
set -euo pipefail

USERNAME="${1:-}"
OUT_FILE="${2:-atlas-input.json}"

if [ -z "$USERNAME" ]; then
  USERNAME="$(gh api user --jq '.login')"
fi

echo "Exporting GitHub profile '$USERNAME' to $OUT_FILE ..."

python3 - "$USERNAME" "$OUT_FILE" <<'PY'
import base64
import json
import subprocess
import sys

username = sys.argv[1]
out_file = sys.argv[2]

def gh_json(args):
    res = subprocess.run(["gh", "api"] + args, capture_output=True, text=True)
    if res.returncode != 0:
        return None
    try:
        return json.loads(res.stdout)
    except json.JSONDecodeError:
        return None

user = gh_json([f"users/{username}"]) or {"login": username}
raw_repos = gh_json([f"users/{username}/repos?per_page=100&sort=pushed"]) or []

graphql_query = """
query($login: String!) {
  user(login: $login) {
    pullRequests { totalCount }
    mergedPRs: pullRequests(states: MERGED) { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestReviewContributions
      contributionYears
      contributionCalendar {
        weeks {
          contributionDays {
            date
            contributionCount
          }
        }
      }
    }
  }
}
"""

gql = gh_json(["graphql", "-f", f"query={graphql_query}", "-f", f"login={username}"])
stats = None
if gql and isinstance(gql.get("data"), dict) and gql["data"].get("user"):
    gu = gql["data"]["user"]
    cc = gu.get("contributionsCollection") or {}
    cal = ((cc.get("contributionCalendar") or {}).get("weeks")) or []
    days = []
    by_year = {}
    for w in cal:
        for d in w.get("contributionDays") or []:
            cnt = int(d.get("contributionCount") or 0)
            date = d.get("date") or ""
            days.append({"date": date, "count": cnt})
            if len(date) >= 4:
                yr = date[:4]
                by_year[yr] = by_year.get(yr, 0) + cnt
    stats = {
        "totalCommits": int(cc.get("totalCommitContributions") or 0),
        "totalPRs": int((gu.get("pullRequests") or {}).get("totalCount") or 0),
        "mergedPRs": int((gu.get("mergedPRs") or {}).get("totalCount") or 0),
        "totalIssues": int((gu.get("issues") or {}).get("totalCount") or 0),
        "totalReviews": int(cc.get("totalPullRequestReviewContributions") or 0),
        "calendarDays": days,
        "contributionsByYear": by_year,
    }

repos_out = []
manifest_names = {"package.json", "requirements.txt", "pyproject.toml", "go.mod", "Cargo.toml"}

for r in raw_repos[:100]:
    name = r.get("name")
    if not name:
        continue
    branch = r.get("default_branch") or "main"

    readme_text = ""
    rm = gh_json([f"repos/{username}/{name}/readme"])
    if isinstance(rm, dict) and rm.get("content"):
        try:
            readme_text = base64.b64decode(rm["content"]).decode("utf-8", errors="replace")[:4000]
        except Exception:
            readme_text = ""

    tree = gh_json([f"repos/{username}/{name}/git/trees/{branch}?recursive=1"])
    files = []
    if isinstance(tree, dict) and isinstance(tree.get("tree"), list):
        files = [item["path"] for item in tree["tree"] if item.get("type") == "blob" and item.get("path")][:300]

    manifests = {}
    for mf in manifest_names:
        if mf in files:
            mf_obj = gh_json([f"repos/{username}/{name}/contents/{mf}"])
            if isinstance(mf_obj, dict) and mf_obj.get("content"):
                try:
                    manifests[mf] = base64.b64decode(mf_obj["content"]).decode("utf-8", errors="replace")[:8000]
                except Exception:
                    pass

    langs = gh_json([f"repos/{username}/{name}/languages"]) or {}
    lic = (r.get("license") or {}).get("spdx_id") if isinstance(r.get("license"), dict) else None

    repos_out.append({
        "name": name,
        "description": r.get("description") or "",
        "language": r.get("language"),
        "topics": r.get("topics") or [],
        "fork": bool(r.get("fork")),
        "archived": bool(r.get("archived")),
        "created_at": r.get("created_at") or "",
        "pushed_at": r.get("pushed_at") or "",
        "size": int(r.get("size") or 0),
        "stargazers_count": int(r.get("stargazers_count") or 0),
        "forks_count": int(r.get("forks_count") or 0),
        "open_issues_count": int(r.get("open_issues_count") or 0),
        "license": lic,
        "html_url": r.get("html_url") or f"https://github.com/{username}/{name}",
        "readme": readme_text,
        "files": files,
        "manifests": manifests,
        "languages": langs if isinstance(langs, dict) else {},
    })

payload = {
    "username": user.get("login") or username,
    "exported_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
    "user": {
        "login": user.get("login") or username,
        "followers": user.get("followers"),
        "public_repos": user.get("public_repos"),
        "created_at": user.get("created_at"),
    },
    "stats": stats,
    "repos": repos_out,
}

with open(out_file, "w", encoding="utf-8") as fh:
    json.dump(payload, fh, indent=2)

print(f"Wrote {len(repos_out)} repositories to {out_file}")
PY
