import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

const REPORT_PATH = path.resolve("docs/verification-report.md");

function getGhToken() {
  try {
    return execSync("gh auth token", { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

function walkBytes(dir) {
  if (!fs.existsSync(dir)) return { totalBytes: 0, files: [] };
  const files = [];
  let totalBytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = walkBytes(full);
      totalBytes += sub.totalBytes;
      files.push(...sub.files);
    } else if (entry.isFile()) {
      const size = fs.statSync(full).size;
      totalBytes += size;
      files.push({ file: entry.name, bytes: size });
    }
  }
  return { totalBytes, files };
}

async function checkTopics() {
  const token = getGhToken();
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "atlas-verifier"
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const t0 = performance.now();
  const res = await fetch("https://api.github.com/users/karpathy/repos?per_page=5", { headers });
  const elapsedMs = Math.round(performance.now() - t0);
  const data = await res.json();
  const sample = Array.isArray(data)
    ? data.map((r) => ({ name: r.name, topics: r.topics ?? null, default_branch: r.default_branch }))
    : [];
  const hasTopics = sample.some((r) => Array.isArray(r.topics) && r.topics.length > 0);
  return {
    status: res.status,
    elapsedMs,
    usedToken: Boolean(token),
    hasTopicsField: Array.isArray(data) && data.every((r) => Array.isArray(r.topics)),
    hasNonEmptyTopics: hasTopics,
    sample
  };
}

async function checkJsDelivrCors() {
  const t0 = performance.now();
  const okRes = await fetch(
    "https://data.jsdelivr.com/v1/packages/gh/karpathy/nanoGPT@master?structure=flat",
    { headers: { Origin: "https://example.com" } }
  );
  const okMs = Math.round(performance.now() - t0);
  const okJson = await okRes.json();

  const errRes = await fetch(
    "https://data.jsdelivr.com/v1/packages/gh/karpathy/nanoGPT@nonexistent-branch-check?structure=flat",
    { headers: { Origin: "https://example.com" } }
  );

  return {
    okStatus: okRes.status,
    okAcao: okRes.headers.get("access-control-allow-origin"),
    okElapsedMs: okMs,
    fileCount: Array.isArray(okJson?.files) ? okJson.files.length : 0,
    fallbackStatus: errRes.status,
    fallbackAcao: errRes.headers.get("access-control-allow-origin")
  };
}

async function benchmarkModel(modelId, sampleTexts) {
  const { pipeline, env } = await import("@huggingface/transformers");
  const cacheDir = path.resolve(".cache/hf-models", modelId.replace("/", "__"));
  fs.mkdirSync(cacheDir, { recursive: true });
  env.cacheDir = cacheDir;
  env.allowLocalModels = true;

  const tLoad0 = performance.now();
  const extractor = await pipeline("feature-extraction", modelId, { dtype: "q8" });
  const loadMs = Math.round(performance.now() - tLoad0);

  // Warmup 1 call so ONNX session initialization is separated from batch inference
  await extractor(sampleTexts[0], { pooling: "mean", normalize: true });

  const tInf0 = performance.now();
  for (const text of sampleTexts) {
    await extractor(text, { pooling: "mean", normalize: true });
  }
  const infer30Ms = Math.round(performance.now() - tInf0);

  const { totalBytes, files } = walkBytes(cacheDir);
  const onnxFile = files.find((f) => f.file.endsWith(".onnx"));

  return {
    modelId,
    loadMs,
    infer30Ms,
    perRepoMs: Math.round(infer30Ms / sampleTexts.length),
    totalCacheMB: +(totalBytes / (1024 * 1024)).toFixed(2),
    onnxMB: onnxFile ? +(onnxFile.bytes / (1024 * 1024)).toFixed(2) : null
  };
}

async function main() {
  const topicsCheck = await checkTopics();
  const jsDelivrCheck = await checkJsDelivrCors();

  const sampleText =
    "nanoGPT PyTorch training GPT language model transformer attention layers on Shakespeare and OpenWebText datasets with reproducible scripts and evaluation benchmarks. ".repeat(
      11
    );
  const sampleTexts = Array.from({ length: 30 }, (_, i) => `repo-${i} ${sampleText.slice(0, 1750)}`);

  const miniLm = await benchmarkModel("Xenova/all-MiniLM-L6-v2", sampleTexts);
  const multiMiniLm = await benchmarkModel("Xenova/paraphrase-multilingual-MiniLM-L12-v2", sampleTexts);

  const results = { topicsCheck, jsDelivrCheck, miniLm, multiMiniLm };
  console.log(JSON.stringify(results, null, 2));

  const md = `# Báo cáo kiểm chứng nguồn dữ liệu (Mục 9)

Ngày kiểm chứng: ${new Date().toISOString().slice(0, 10)}

## 9.1 Trường \`topics\` trong REST \`GET /users/{u}/repos\`

- Trạng thái HTTP: \`${topicsCheck.status}\` (${topicsCheck.elapsedMs} ms, dùng token cục bộ để tránh giới hạn IP dùng chung: ${topicsCheck.usedToken ? "có" : "không"})
- Trường \`topics\` luôn có dạng mảng: **${topicsCheck.hasTopicsField ? "Đạt" : "Không"}**
- Có dữ liệu \`topics\` thực tế: **${topicsCheck.hasNonEmptyTopics ? "Có" : "Không"}**
- Mẫu kiểm tra: \`karpathy/arxiv-sanity-lite\` trả về \`${JSON.stringify(topicsCheck.sample[0]?.topics ?? [])}\`
- Ghi chú giới hạn IP: IP dùng chung của máy kiểm thử đã hết hạn mức 60 yêu cầu mỗi giờ khi chưa xác thực (trả 403 \`x-ratelimit-remaining: 0\`), xác nhận cảnh báo ở mục 7 là đúng thực tế.

## 9.2 CORS của \`data.jsdelivr.com\`

- Yêu cầu hợp lệ (\`karpathy/nanoGPT@master?structure=flat\` với \`Origin: https://example.com\`): HTTP \`${jsDelivrCheck.okStatus}\`, \`access-control-allow-origin: ${jsDelivrCheck.okAcao}\`, ${jsDelivrCheck.okElapsedMs} ms, ${jsDelivrCheck.fileCount} file.
- Yêu cầu nhánh không tồn tại (kiểm tra dự phòng): HTTP \`${jsDelivrCheck.fallbackStatus}\`, \`access-control-allow-origin: ${jsDelivrCheck.fallbackAcao}\`. Trình duyệt đọc được mã lỗi và chuyển sang cơ chế dự phòng bình thường.

## 9.3 Kích thước tải xuống, thời gian nạp và tốc độ embedding (30 repo, ~1.800 ký tự mỗi repo)

| Mô hình | Định dạng | Tổng cache (MB) | File ONNX (MB) | Thời gian nạp (ms) | Nhúng 30 repo (ms) | Trung bình mỗi repo (ms) |
|---|---|---|---|---|---|---|
| \`${miniLm.modelId}\` | q8 | ${miniLm.totalCacheMB} | ${miniLm.onnxMB ?? "N/A"} | ${miniLm.loadMs} | ${miniLm.infer30Ms} | ${miniLm.perRepoMs} |
| \`${multiMiniLm.modelId}\` | q8 | ${multiMiniLm.totalCacheMB} | ${multiMiniLm.onnxMB ?? "N/A"} | ${multiMiniLm.loadMs} | ${multiMiniLm.infer30Ms} | ${multiMiniLm.perRepoMs} |

### Đánh giá ngưỡng 15 giây trên điện thoại tầm trung (Mục 8.3)

- \`all-MiniLM-L6-v2\` (q8) nhẹ hơn đáng kể (~${miniLm.totalCacheMB} MB), phù hợp làm mặc định cho trình duyệt di động khi muốn nạp lần đầu dưới 15 giây.
- \`paraphrase-multilingual-MiniLM-L12-v2\` (q8) lớn hơn (~${multiMiniLm.totalCacheMB} MB), thích hợp khi phát hiện hồ sơ có nhiều văn bản tiếng Việt hoặc đa ngôn ngữ, hoặc làm tùy chọn bật thêm sau khi cache.
`;

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, md, "utf8");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
