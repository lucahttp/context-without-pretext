export type Visibility = "public" | "private";
export type Profile = "private" | "public";
export type IndexedKind = "memory" | "web";
export type SourceKind = IndexedKind | "library_docs" | "public_code" | "code_graph";

export type PoolingMode = "mean" | "cls" | "none" | "first_token" | "eos" | "last_token";

export interface EmbeddingConfig {
  provider: "transformers" | "hash";
  model: string;
  dims: number;
  dtype?: string;
  normalize?: boolean;
  pooling?: PoolingMode;
  queryPrefix?: string;
  passagePrefix?: string;
}

export interface ChunkerConfig {
  maxTokens: number;
  overlapTokens: number;
}

export interface IndexConfig {
  rrfK: number;
  lexicalWeight: number;
  vectorWeight: number;
  /** Vector hits below this cosine similarity are discarded. 0 disables the floor. */
  minVectorSimilarity: number;
}

interface SourceBase {
  id: string;
  visibility: Visibility;
}

export interface MemorySource extends SourceBase {
  kind: "memory";
  paths: string[];
}

export interface WebSource extends SourceBase {
  kind: "web";
  urls: string[];
  ttlDays: number;
}

export interface AdapterSource extends SourceBase {
  kind: "library_docs" | "public_code" | "code_graph";
  adapter: string;
  options?: Record<string, unknown>;
}

export type SourceDecl = MemorySource | WebSource | AdapterSource;

export interface Manifest {
  version: 1;
  project: string;
  embedding: EmbeddingConfig;
  chunker: ChunkerConfig;
  index: IndexConfig;
  sources: SourceDecl[];
}

export interface ChunkDraft {
  seq: number;
  title: string;
  content: string;
  tokens: number;
}

export interface FileState {
  path: string;
  sourceId: string;
  kind: SourceKind;
  visibility: Visibility;
  contentHash: string;
  chunkCount: number;
  indexedAt: string;
  fetchedAt: string;
  ttlDays: number | null;
}

export interface ChunkInput {
  chunkKey: string;
  sourceId: string;
  kind: SourceKind;
  visibility: Visibility;
  path: string;
  title: string;
  content: string;
  tokens: number;
  contentHash: string;
  embedding: number[];
}

export interface StoredChunk {
  chunkKey: string;
  sourceId: string;
  kind: SourceKind;
  visibility: Visibility;
  path: string;
  title: string;
  content: string;
  tokens: number;
  contentHash: string;
}

export interface LexicalHit {
  chunkKey: string;
  score: number;
}

export interface VectorHit {
  chunkKey: string;
  distance: number;
}

export interface SearchFilter {
  profile: Profile;
  kind?: IndexedKind;
}

export interface SearchOptions {
  query: string;
  scope?: "auto" | IndexedKind;
  limit?: number;
  budgetTokens?: number;
}

export interface SearchHit {
  chunkKey: string;
  sourceId: string;
  kind: SourceKind;
  visibility: Visibility;
  path: string;
  title: string;
  content: string;
  tokens: number;
  score: number;
  matched: "lexical" | "vector" | "both";
  lexicalRank: number | null;
  vectorRank: number | null;
}

export interface SearchResponse {
  profile: Profile;
  query: string;
  hits: SearchHit[];
  tokensUsed: number;
  notes: string[];
}

export type TraceDirection = "inbound" | "outbound" | "both";

export interface TraceResponse {
  adapter: string;
  sourceId: string;
  project: string;
  symbol: string;
  direction: TraceDirection;
  depth: number;
  result: unknown;
}

export interface DocsHit {
  title: string;
  content: string;
  source?: string;
}

export interface DocsResponse {
  adapter: string;
  sourceId: string;
  library: string;
  version?: string;
  topic: string;
  results: DocsHit[];
  tokensUsed: number;
  notes: string[];
}

export interface PendingSource {
  sourceId: string;
  kind: SourceKind;
  target: string;
  error: string;
}

export interface SyncReport {
  manifestHash: string;
  syncedAt: string;
  indexedFiles: number;
  indexedChunks: number;
  skippedFiles: number;
  removedFiles: number;
  pending: PendingSource[];
}

export interface HealthReport {
  profile: Profile;
  project: string;
  dbPath: string;
  manifestPath: string;
  manifestHash: string;
  manifestSynced: boolean;
  embedding: { provider: string; model: string; dims: number };
  counts: {
    files: number;
    chunks: number;
    byKind: Record<string, number>;
    byVisibility: Record<string, number>;
  };
  files: Array<{
    path: string;
    sourceId: string;
    kind: SourceKind;
    visibility: Visibility;
    chunks: number;
    indexedAt: string;
    contentHash: string;
  }>;
  declared: Array<{
    id: string;
    kind: SourceKind;
    visibility: Visibility;
    mode: "indexed" | "adapter";
    adapter?: string;
    wired?: boolean;
  }>;
  pending: PendingSource[];
  stale: Array<{ path: string; fetchedAt: string; ttlDays: number }>;
  lastSyncAt: string | null;
}

export function chunkKey(sourceId: string, path: string, seq: number): string {
  return `${sourceId}:${path}#${seq}`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
