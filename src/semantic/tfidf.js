/**
 * Compute L2-normalized TF-IDF vectors, cosine similarities, and global means.
 *
 * Uses sublinear term frequency weighting and smooth inverse document frequency.
 *
 * Parameters
 * ----------
 * tokenLists
 *     Array of token arrays, one per repository document.
 *
 * Returns
 * -------
 * result
 *     Object with vectors, similarityMatrix, and globalMeanTfidf map.
 */
export function computeTfidf(tokenLists) {
  const n = tokenLists.length;
  const df = new Map();

  for (const tokens of tokenLists) {
    const seen = new Set(tokens);
    for (const term of seen) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const vectors = [];
  const globalSum = new Map();

  for (const tokens of tokenLists) {
    const tf = new Map();
    for (const term of tokens) {
      tf.set(term, (tf.get(term) ?? 0) + 1);
    }

    const vec = new Map();
    let normSq = 0;
    for (const [term, count] of tf) {
      const idf = Math.log((n + 1) / ((df.get(term) ?? 0) + 1)) + 1;
      const weight = (1 + Math.log(count)) * idf;
      vec.set(term, weight);
      normSq += weight * weight;
    }

    const norm = Math.sqrt(normSq);
    if (norm > 0) {
      for (const [term, weight] of vec) {
        const normalized = weight / norm;
        vec.set(term, normalized);
        globalSum.set(term, (globalSum.get(term) ?? 0) + normalized);
      }
    }
    vectors.push(vec);
  }

  const globalMeanTfidf = new Map();
  for (const [term, sum] of globalSum) {
    globalMeanTfidf.set(term, sum / Math.max(1, n));
  }

  const similarityMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i += 1) {
    similarityMatrix[i][i] = 1;
    const vecA = vectors[i];
    for (let j = i + 1; j < n; j += 1) {
      const vecB = vectors[j];
      let dot = 0;
      const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
      for (const [term, weightA] of smaller) {
        const weightB = larger.get(term);
        if (weightB !== undefined) dot += weightA * weightB;
      }
      similarityMatrix[i][j] = dot;
      similarityMatrix[j][i] = dot;
    }
  }

  return { vectors, similarityMatrix, globalMeanTfidf };
}
