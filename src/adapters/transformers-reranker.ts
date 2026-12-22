import type { Reranker } from "../core/ports.js";

type TokenizerLike = (texts: string[], options: Record<string, unknown>) => unknown;
type ModelLike = (inputs: unknown) => Promise<{ logits?: { data?: ArrayLike<number> } }>;

/**
 * Cross-encoder reranker backed by @huggingface/transformers sequence classification.
 * Scores (query, passage) pairs and returns raw logits (higher = more relevant; num_labels=1 models).
 */
export class TransformersReranker implements Reranker {
  readonly name = "transformers-cross-encoder";
  private loaded: { tokenizer: TokenizerLike; model: ModelLike } | null = null;

  constructor(private readonly options: { model: string; dtype?: string; maxLength?: number }) {}

  private async load(): Promise<{ tokenizer: TokenizerLike; model: ModelLike }> {
    if (this.loaded) return this.loaded;
    const { AutoTokenizer, AutoModelForSequenceClassification, env } = await import("@huggingface/transformers");
    const cacheDir = process.env.TRANSFORMERS_CACHE_DIR ?? process.env.HF_HOME;
    if (cacheDir) env.cacheDir = cacheDir;
    if (process.env.HF_HUB_OFFLINE === "1") env.allowRemoteModels = false;
    const tokenizer = (await AutoTokenizer.from_pretrained(this.options.model)) as unknown as TokenizerLike;
    const model = (await AutoModelForSequenceClassification.from_pretrained(this.options.model, {
      dtype: (this.options.dtype ?? "q8") as "q8",
    })) as unknown as ModelLike;
    this.loaded = { tokenizer, model };
    return this.loaded;
  }

  async score(query: string, documents: string[]): Promise<number[]> {
    if (documents.length === 0) return [];
    const { tokenizer, model } = await this.load();
    const inputs = tokenizer(
      documents.map(() => query),
      {
        text_pair: documents,
        padding: true,
        truncation: true,
        max_length: this.options.maxLength ?? 512,
      },
    );
    const output = await model(inputs);
    const data = output.logits?.data;
    if (!data) throw new Error(`Reranker ${this.options.model} returned no logits`);
    return documents.map((_, index) => Number(data[index] ?? 0));
  }
}
