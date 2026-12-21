import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const SKETCH_PROFILES = ["karpathy", "simonw", "BurntSushi", "DoHaiSon"];
const DATA_OUT_DIR = path.resolve("docs/sketches/data");
const HTML_OUT_PATH = path.resolve("docs/sketches/atlas-preview.html");

const LANG_COLORS = {
  Python: "#3572A5",
  JavaScript: "#f1e05a",
  TypeScript: "#3178c6",
  "Jupyter Notebook": "#DA5B0B",
  C: "#555555",
  "C++": "#f34b7d",
  Cuda: "#3A4E3A",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Rust: "#dea584",
  Go: "#00ADD8",
  TeX: "#3D6117",
  MATLAB: "#e16737",
  Shell: "#89e051",
  WebAssembly: "#04133b",
  Lua: "#000080"
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderShape(shape, cx, cy, r, fill, opacity, isUncertain) {
  if (isUncertain) {
    return `<g opacity="0.55">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="2,2" />
      <text x="${cx}" y="${cy + 3.5}" text-anchor="middle" font-size="10" fill="#cbd5e1">?</text>
    </g>`;
  }
  const stroke = "#0f172a";
  switch (shape) {
    case "square":
      return `<rect x="${(cx - r).toFixed(1)}" y="${(cy - r).toFixed(1)}" width="${(r * 2).toFixed(1)}" height="${(r * 2).toFixed(1)}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1" />`;
    case "diamond": {
      const pts = `${cx},${cy - r * 1.2} ${cx + r * 1.2},${cy} ${cx},${cy + r * 1.2} ${cx - r * 1.2},${cy}`;
      return `<polygon points="${pts}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1" />`;
    }
    case "ring":
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${fill}" stroke-opacity="${opacity}" stroke-width="2.5" />`;
    case "triangle": {
      const h = r * 1.25;
      const pts = `${cx},${cy - h} ${cx + h},${cy + h * 0.85} ${cx - h},${cy + h * 0.85}`;
      return `<polygon points="${pts}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1" />`;
    }
    default:
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="1" />`;
  }
}

function renderSvgMap(atlas) {
  const W = 760;
  const H = 480;
  const PAD = 56;
  const toPx = (x, y) => ({
    cx: +(PAD + ((x + 1) / 2) * (W - PAD * 2)).toFixed(1),
    cy: +(PAD + ((y + 1) / 2) * (H - PAD * 2)).toFixed(1)
  });

  const nodePos = new Map();
  for (const n of atlas.nodes) {
    nodePos.set(n.repoName, toPx(n.x, n.y));
  }

  const edgesSvg = atlas.dependencyEdges
    .slice(0, 60)
    .map((e) => {
      const a = nodePos.get(e.source);
      const b = nodePos.get(e.target);
      if (!a || !b) return "";
      return `<line x1="${a.cx}" y1="${a.cy}" x2="${b.cx}" y2="${b.cy}" stroke="#475569" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3,3" />`;
    })
    .join("\n");

  const clusterLabelsSvg = atlas.clusters
    .filter((c) => !c.isUncertain)
    .map((c) => {
      const { cx, cy } = toPx(c.centroid.x, c.centroid.y);
      const confPct = Math.round(c.confidence * 100);
      return `<g>
        <circle cx="${cx}" cy="${cy}" r="36" fill="#38bdf8" fill-opacity="0.06" stroke="#38bdf8" stroke-opacity="0.28" stroke-dasharray="4,4" />
        <text x="${cx}" y="${Math.max(18, cy - 14)}" text-anchor="middle" font-size="11" font-weight="600" fill="#e2e8f0">${esc(c.keywords.slice(0, 3).join(", "))} (${confPct}%)</text>
      </g>`;
    })
    .join("\n");

  const nodesSvg = atlas.nodes
    .map((n) => {
      const { cx, cy } = nodePos.get(n.repoName);
      const r = +(3.8 + Math.min(7, n.size * 0.7)).toFixed(1);
      const opacity = +(0.35 + n.brightness * 0.65).toFixed(2);
      const fill = LANG_COLORS[n.language] || "#94a3b8";
      const shapeEl = renderShape(n.shape, cx, cy, r, fill, opacity, n.isUncertain);
      return `<g>
        <title>${esc(n.repoName)} | ${esc(n.typeLabelVi)} (${Math.round(n.typeConfidence * 100)}%) | ${esc(n.language || "N/A")}</title>
        ${shapeEl}
        <text x="${cx}" y="${(cy + r + 10).toFixed(1)}" text-anchor="middle" font-size="9" fill="#94a3b8">${esc(n.repoName.slice(0, 18))}</text>
      </g>`;
    })
    .join("\n");

  return `<svg viewBox="0 0 ${W} ${H}" class="star-map" role="img" aria-label="Bản đồ sao ${esc(atlas.username)}">
    <rect width="${W}" height="${H}" rx="12" fill="#0b1220" />
    ${edgesSvg}
    ${clusterLabelsSvg}
    ${nodesSvg}
  </svg>`;
}

function renderProfileSection(atlas) {
  const clusterRows = atlas.clusters
    .map((c) => {
      const reposHtml = c.repoNames
        .map((name) => {
          const node = atlas.nodes.find((n) => n.repoName === name);
          return `<span class="repo-chip" title="${esc(node?.typeEvidence.join(", ") || "")}">${esc(name)} <small>(${esc(node?.typeLabelVi || "Chưa rõ")})</small></span>`;
        })
        .join(" ");
      return `<tr>
        <td><strong>${esc(c.labelVi)}</strong>${c.isDormant ? ' <span class="badge-dormant">Tạm lắng</span>' : ""}</td>
        <td>${c.repoNames.length}</td>
        <td>${Math.round(c.confidence * 100)}%</td>
        <td>${Math.round(c.keywordCoverage * 100)}%</td>
        <td><code>${esc(c.keywords.join(", "))}</code></td>
        <td>${reposHtml}</td>
      </tr>`;
    })
    .join("\n");

  const findingsList = atlas.findings
    .map(
      (f) => `<li><strong>${esc(f.titleVi)}:</strong> ${esc(f.descriptionVi)}</li>`
    )
    .join("\n");

  return `<section class="profile-card" id="profile-${esc(atlas.username)}">
    <div class="profile-header">
      <div>
        <h2>${esc(atlas.username)}</h2>
        <p class="summary">${esc(atlas.summaryVi)}</p>
        <p class="disclaimer">${esc(atlas.disclaimerVi)} Mô hình nhúng: <code>${esc(atlas.embeddingModel || "TF-IDF")}</code>, ${atlas.repoCount} repo, ${atlas.dependencyEdges.length} cạnh chung thư viện.</p>
      </div>
    </div>
    ${renderSvgMap(atlas)}
    <h3>Phát hiện chính</h3>
    <ul class="findings">${findingsList}</ul>
    <h3>Chi tiết các chòm sao</h3>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Chòm sao</th><th>Repo</th><th>Tin cậy</th><th>Phủ từ khóa</th><th>Từ khóa</th><th>Thành phần và loại repo</th></tr>
        </thead>
        <tbody>${clusterRows}</tbody>
      </table>
    </div>
  </section>`;
}

async function main() {
  const outBundle = path.resolve(".cache/semantic-bundle.mjs");
  await build({
    entryPoints: [path.resolve("src/semantic/index.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: outBundle,
    external: ["@huggingface/transformers"]
  });
  const semantic = await import(outBundle);

  fs.mkdirSync(DATA_OUT_DIR, { recursive: true });
  const atlases = [];

  for (const user of SKETCH_PROFILES) {
    const fixture = JSON.parse(
      fs.readFileSync(path.resolve(`benchmarks/fixtures/${user}.json`), "utf8")
    );
    const atlas = await semantic.buildAtlasFromRaw(user, fixture.repos, {
      modelId: semantic.DEFAULT_EMBEDDING_MODEL,
      cacheDir: path.resolve(".cache/hf-models", semantic.DEFAULT_EMBEDDING_MODEL.replace("/", "__"))
    });
    fs.writeFileSync(
      path.join(DATA_OUT_DIR, `${user}.atlas.json`),
      JSON.stringify(atlas, null, 2),
      "utf8"
    );
    atlases.push(atlas);
    console.log(`Generated sketch data for ${user}: ${atlas.clusters.length} clusters`);
  }

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Phác thảo tĩnh Atlas ngữ nghĩa (Mục 8.5)</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; line-height: 1.5; }
    .container { max-width: 1120px; margin: 0 auto; }
    h1 { font-size: 1.75rem; margin-bottom: 6px; }
    .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 0.85rem; color: #94a3b8; margin-bottom: 24px; padding: 12px 16px; background: #1e293b; border-radius: 10px; }
    .profile-card { background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 22px; margin-bottom: 28px; }
    .summary { font-size: 1.05rem; color: #7dd3fc; margin: 4px 0; }
    .disclaimer { font-size: 0.85rem; color: #94a3b8; margin: 0 0 14px; }
    .star-map { width: 100%; height: auto; border: 1px solid #334155; border-radius: 12px; }
    .findings { margin: 8px 0 18px; padding-left: 20px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { border-bottom: 1px solid #334155; padding: 8px 10px; text-align: left; vertical-align: top; }
    th { color: #94a3b8; font-weight: 600; }
    .repo-chip { display: inline-block; background: #0f172a; border: 1px solid #334155; border-radius: 6px; padding: 2px 6px; margin: 2px; font-size: 0.8rem; }
    .repo-chip small { color: #94a3b8; }
    .badge-dormant { background: #78350f; color: #fde68a; font-size: 0.72rem; padding: 2px 6px; border-radius: 4px; margin-left: 4px; }
    code { color: #cbd5e1; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Phác thảo tĩnh Atlas ngữ nghĩa (số liệu thật)</h1>
    <div class="legend">
      <span><strong>Hình dạng:</strong> Tròn = Công cụ / Ứng dụng, Vuông = Mã bài báo, Thoi = Mẫu / Tài liệu, Vòng = Bộ dữ liệu, Tam giác = Học tập / Sổ tay, ? = Chưa rõ</span>
      <span><strong>Kích thước:</strong> log(1 + kích thước repo)</span>
      <span><strong>Độ sáng:</strong> Độ gần đây của commit cuối</span>
      <span><strong>Đường nối đứt nét:</strong> Chung thư viện phụ thuộc</span>
    </div>
    ${atlases.map(renderProfileSection).join("\n")}
  </div>
</body>
</html>`;

  fs.writeFileSync(HTML_OUT_PATH, html, "utf8");
  console.log(`Static preview written to ${HTML_OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
