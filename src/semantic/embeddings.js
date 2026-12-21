export const DEFAULT_EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
export const MULTILINGUAL_EMBEDDING_MODEL =
  "Xenova/paraphrase-multilingual-MiniLM-L12-v2";

const pipelineCache = new Map();

/**
 * Lazily load and cache a Transformers.js feature extraction pipeline.
 *
 * Removes failed entries from the cache so callers can retry later.
 *
 * Parameters
 * ----------
 * modelId
 *     Hugging Face model identifier to load.
 * cacheDir
 *     Optional local filesystem cache directory for Node environments.
 *
 * Returns
 * -------
 * extractor
 *     Promise resolving to the initialized feature extraction pipeline.
 */
async function getExtractor(modelId, cacheDir) {
  const key = `${modelId}::${cacheDir ?? "browser"}`;
  if (!pipelineCache.has(key)) {
    const loadPromise = (async () => {
      const { pipeline, env } = await import("@huggingface/transformers");
      if (cacheDir) {
        env.cacheDir = cacheDir;
        env.allowLocalModels = true;
      }
      return pipeline("feature-extraction", modelId, {
        dtype: "q8",
      });
    })().catch((err) => {
      pipelineCache.delete(key);
      throw err;
    });
    pipelineCache.set(key, loadPromise);
  }
  return pipelineCache.get(key);
}

/**
 * Compute the dot product between two normalized embedding vectors.
 *
 * Parameters
 * ----------
 * a
 *     First numeric vector.
 * b
 *     Second numeric vector.
 *
 * Returns
 * -------
 * similarity
 *     Dot product clamped to the range [-1, 1].
 */
export function cosineDot(a, b) {
  let dot = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
  }
  return Math.max(-1, Math.min(1, dot));
}

/**
 * Compute sentence embeddings and pairwise cosine similarity using Transformers.js.
 *
 * Lazily imports @huggingface/transformers and gracefully returns null when
 * embeddings are disabled or model loading fails.
 *
 * Parameters
 * ----------
 * texts
 *     Ordered array of document texts to embed.
 * options
 *     Optional settings including disableEmbeddings, modelId, and cacheDir.
 *
 * Returns
 * -------
 * result
 *     Object with modelId, vectors, and similarityMatrix, or null on fallback.
 */
export async function computeEmbeddings(texts, options = {}) {
  if (options.disableEmbeddings || !texts || texts.length === 0) return null;
  const modelId = options.modelId ?? DEFAULT_EMBEDDING_MODEL;
  try {
    const extractor = await getExtractor(modelId, options.cacheDir);
    const vectors = [];
    for (const text of texts) {
      const safeText = text.trim() || "empty repository";
      const out = await extractor(safeText, { pooling: "mean", normalize: true });
      vectors.push(Float32Array.from(out.data));
    }

    const n = vectors.length;
    const similarityMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i += 1) {
      similarityMatrix[i][i] = 1;
      for (let j = i + 1; j < n; j += 1) {
        const sim = Math.max(0, cosineDot(vectors[i], vectors[j]));
        similarityMatrix[i][j] = sim;
        similarityMatrix[j][i] = sim;
      }
    }

    return { modelId, vectors, similarityMatrix };
  } catch {
    return null;
  }
}
