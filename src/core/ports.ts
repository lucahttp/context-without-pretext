import type {
  ChunkDraft,
  ChunkerConfig,
  ChunkInput,
  DocsHit,
  FileState,
  LexicalHit,
  Profile,
  SearchFilter,
  StoredChunk,
  TraceDirection,
  VectorHit,
} from "./types.js";

/** Persistence port. The core never imports a database driver. */
export interface Store {
  /** Ensure schema. Any change in the embedding or chunker signature drops the derived tables (full rebuild). */
  init(embedding: { model: string; dims: number; chunker?: string }): Promise<void>;
  close(): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  getFile(path: string): Promise<FileState | null>;
  listFiles(): Promise<FileState[]>;
  replaceFile(file: FileState, chunks: ChunkInput[]): Promise<void>;
  touchFile(path: string, fetchedAt: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  searchLexical(query: string, filter: SearchFilter, limit: number): Promise<LexicalHit[]>;
  searchVector(embedding: number[], filter: SearchFilter, limit: number): Promise<VectorHit[]>;
  getChunks(keys: string[]): Promise<StoredChunk[]>;
  counts(profile: Profile): Promise<{
    files: number;
    chunks: number;
    byKind: Record<string, number>;
    byVisibility: Record<string, number>;
  }>;
}

export type EmbedRole = "passage" | "query";

/** Embedding port. */
export interface Embedder {
  readonly provider: string;
  readonly model: string;
  readonly dims: number;
  embed(texts: string[], role?: EmbedRole): Promise<number[][]>;
}

/** Web fetch port (Firecrawl Local in production, fakes in tests). */
export interface WebFetcher {
  readonly name: string;
  fetchMarkdown(url: string): Promise<{ markdown: string }>;
}

/** Query-time code graph port (codebase-memory-mcp CLI in production). */
export interface CodeGraphAdapter {
  readonly name: string;
  trace(input: { project: string; symbol: string; direction: TraceDirection; depth: number }): Promise<unknown>;
}

/** Query-time library documentation port (neuledge/context CLI in production). */
export interface LibraryDocsAdapter {
  readonly name: string;
  query(input: {
    library: string;
    topic: string;
    version?: string;
  }): Promise<{ library: string; version?: string; results: DocsHit[] }>;
}

/** Symbol-aware code chunking port (tree-sitter WASM in production, plain fallback in core). */
export interface CodeChunker {
  chunk(request: { path: string; language: string; source: string; cfg: ChunkerConfig }): Promise<ChunkDraft[]>;
}

/** Remote public repository port (GitHub raw in production, fakes in tests). */
export interface PublicRepoFetcher {
  readonly name: string;
  listFiles(repo: string, ref: string, patterns: string[]): Promise<string[]>;
  fetchFile(repo: string, ref: string, path: string): Promise<string>;
}

/** Cross-encoder reranker port (transformers.js sequence classification in production). */
export interface Reranker {
  readonly name: string;
  score(query: string, documents: string[]): Promise<number[]>;
}
