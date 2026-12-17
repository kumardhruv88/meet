/**
 * Text → vector for titles (docs/19 §3.2). Production uses all-MiniLM-L6-v2
 * locally through transformers.js (ONNX on CPU, no paid APIs, nothing leaves
 * the server). The hashing embedder is the deterministic fallback: tests, and
 * any host where the model can't load.
 */
export interface Embedder {
  /** Stored with each vector; vectors from different models are never compared. */
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

export const DIM = 384;

export function normalize(v: number[]): number[] {
  let sum = 0;
  for (const x of v) sum += x * x;
  const len = Math.sqrt(sum);
  return len === 0 ? v : v.map((x) => x / len);
}

function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const STOP = new Set(
  'a an and the of to in on for with from by at as is are was be his her their its into who that this'.split(
    ' ',
  ),
);

/** Feature hashing of words and word pairs into a signed, normalized vector. */
export function hashEmbedder(dim = DIM): Embedder {
  const one = (text: string) => {
    const v = new Array<number>(dim).fill(0);
    const words = text
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 1 && !STOP.has(w));
    const add = (feature: string, weight: number) => {
      const h = fnv1a(feature);
      v[h % dim] = (v[h % dim] ?? 0) + (h & 0x80000000 ? -weight : weight);
    };
    words.forEach((w, i) => {
      add(w, 1);
      const next = words[i + 1];
      if (next !== undefined) add(`${w} ${next}`, 0.5);
    });
    return normalize(v);
  };
  return { model: `hash-${String(dim)}`, embed: (texts) => Promise.resolve(texts.map(one)) };
}

type Extractor = (
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

/**
 * all-MiniLM-L6-v2 (Apache-2.0, 384-dim). The model (~23 MB, quantized) is
 * downloaded once into the cache dir and loaded lazily on first use.
 */
export function miniLmEmbedder(onError: (error: unknown) => void, cacheDir?: string): Embedder {
  let extractor: Promise<Extractor | null> | null = null;
  const fallback = hashEmbedder();
  const load = () => {
    extractor ??= (async () => {
      try {
        const { pipeline, env } = await import('@huggingface/transformers');
        if (cacheDir !== undefined) env.cacheDir = cacheDir;
        const pipe = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
          dtype: 'q8',
        });
        return pipe;
      } catch (error) {
        onError(error);
        return null;
      }
    })();
    return extractor;
  };
  const embedder: Embedder & { model: string } = {
    model: 'minilm-l6-v2',
    async embed(texts) {
      const run = await load();
      if (run === null) {
        // The model isn't available here: switch to hashing for good.
        embedder.model = fallback.model;
        return fallback.embed(texts);
      }
      const out = await run(texts, { pooling: 'mean', normalize: true });
      return out.tolist();
    },
  };
  return embedder;
}
