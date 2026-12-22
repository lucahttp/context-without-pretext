import { createHash } from "node:crypto";
import type { Embedder, EmbedRole } from "../core/ports.js";
import type { EmbeddingConfig, PoolingMode } from "../core/types.js";

/**
 * Deterministic feature-hashing embedder. No model download, no network.
 * Used by tests and offline demos; it captures lexical overlap, not semantics.
 */
export class HashEmbedder implements Embedder {
  readonly provider = "hash";

  constructor(
    readonly model: string,
    readonly dims: number,
  ) {}

  async embed(texts: string[], _role: EmbedRole = "passage"): Promise<number[][]> {
    return texts.map((text) => hashVector(text, this.dims));
  }
}

export function hashVector(text: string, dims: number): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  for (const token of tokens) {
    const digest = createHash("sha256").update(token).digest();
    const index = digest.readUInt32BE(0) % dims;
    const sign = (digest[4]! & 1) === 0 ? 1 : -1;
    const weight = 1 + Math.log(1 + token.length);
    vec[index] = (vec[index] ?? 0) + sign * weight;
  }
  const norm = Math.sqrt(vec.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) {
    vec[0] = 1;
    return vec;
  }
  return vec.map((value) => value / norm);
}

type Extractor = (text: string, options: Record<string, unknown>) => Promise<{ tolist(): number[][] }>;

/**
 * Local ONNX embeddings through @huggingface/transformers (transformers.js).
 * The model is loaded lazily on first use and cached on disk by the library.
 */
export class TransformersEmbedder implements Embedder {
  readonly provider = "transformers";
  private extractor: Extractor | null = null;

  constructor(
    readonly model: string,
    readonly dims: number,
    private readonly options: {
      dtype?: string;
      normalize?: boolean;
      pooling?: PoolingMode;
      queryPrefix?: string;
      passagePrefix?: string;
    } = {},
  ) {}

  private async getExtractor(): Promise<Extractor> {
    if (this.extractor) return this.extractor;
    const { pipeline, env } = await import("@huggingface/transformers");
    const cacheDir = process.env.TRANSFORMERS_CACHE_DIR ?? process.env.HF_HOME;
    if (cacheDir) env.cacheDir = cacheDir;
    if (process.env.HF_HUB_OFFLINE === "1") env.allowRemoteModels = false;
    // The manifest accepts any dtype string; transformers.js types its known presets.
    const dtype = (this.options.dtype ?? "q8") as "q8";
    const extractor = await pipeline("feature-extraction", this.model, { dtype });
    this.extractor = extractor as unknown as Extractor;
    return this.extractor;
  }

  async embed(texts: string[], role: EmbedRole = "passage"): Promise<number[][]> {
    if (texts.length === 0) return [];
    const extractor = await this.getExtractor();
    const normalize = this.options.normalize ?? true;
    const pooling = this.options.pooling ?? "mean";
    const prefix = role === "query" ? (this.options.queryPrefix ?? "") : (this.options.passagePrefix ?? "");
    const vectors: number[][] = [];
    for (const text of texts) {
      const output = await extractor(prefix + text, { pooling, normalize });
      const vector = output.tolist()[0];
      if (!vector) throw new Error(`Embedding model ${this.model} returned an empty vector`);
      if (vector.length !== this.dims) {
        throw new Error(
          `Embedding dimension mismatch: ${this.model} returned ${vector.length} dims, manifest declares ${this.dims}`,
        );
      }
      vectors.push(vector);
    }
    return vectors;
  }
}

export function createEmbedder(config: EmbeddingConfig): Embedder {
  if (config.provider === "hash") return new HashEmbedder(config.model, config.dims);
  if (config.provider === "transformers") {
    return new TransformersEmbedder(config.model, config.dims, {
      ...(config.dtype ? { dtype: config.dtype } : {}),
      ...(config.normalize !== undefined ? { normalize: config.normalize } : {}),
      ...(config.pooling ? { pooling: config.pooling } : {}),
      ...(config.queryPrefix !== undefined ? { queryPrefix: config.queryPrefix } : {}),
      ...(config.passagePrefix !== undefined ? { passagePrefix: config.passagePrefix } : {}),
    });
  }
  throw new Error(`Unknown embedding provider: ${String((config as { provider?: unknown }).provider)}`);
}
