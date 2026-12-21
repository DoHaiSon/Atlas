export const DEFAULT_EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
export const MULTILINGUAL_EMBEDDING_MODEL = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";

export interface EmbeddingOptions {
  modelId?: string;
  cacheDir?: string;
  disableEmbeddings?: boolean;
}

export interface EmbeddingResult {
  modelId: string;
  vectors: Float32Array[];
  similarityMatrix: number[][];
}

type FeaturePipeline = (
  text: string,
  options: { pooling: "mean"; normalize: true }
) => Promise<{ data: Float32Array | number[] }>;

const pipelineCache = new Map<string, Promise<FeaturePipeline>>();

async function getExtractor(modelId: string, cacheDir?: string): Promise<FeaturePipeline> {
  const key = `${modelId}::${cacheDir ?? "browser"}`;
  if (!pipelineCache.has(key)) {
    pipelineCache.set(
      key,
      (async () => {
        const { pipeline, env } = await import("@huggingface/transformers");
        if (cacheDir) {
          env.cacheDir = cacheDir;
          env.allowLocalModels = true;
        }
        return (await pipeline("feature-extraction", modelId, {
          dtype: "q8"
        })) as unknown as FeaturePipeline;
      })()
    );
  }
  return pipelineCache.get(key)!;
}

export function cosineDot(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
  }
  return Math.max(-1, Math.min(1, dot));
}

export async function computeEmbeddings(
  texts: string[],
  options: EmbeddingOptions = {}
): Promise<EmbeddingResult | null> {
  if (options.disableEmbeddings || texts.length === 0) return null;
  const modelId = options.modelId ?? DEFAULT_EMBEDDING_MODEL;

  try {
    const extractor = await getExtractor(modelId, options.cacheDir);
    const vectors: Float32Array[] = [];
    for (const text of texts) {
      const safeText = text.trim() || "empty repository";
      const out = await extractor(safeText, { pooling: "mean", normalize: true });
      vectors.push(Float32Array.from(out.data));
    }

    const n = vectors.length;
    const similarityMatrix = Array.from({ length: n }, () => new Array<number>(n).fill(0));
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
    // Gracefully fall back to TF-IDF when model download or WASM fails
    return null;
  }
}
