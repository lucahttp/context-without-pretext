export type Visibility = "public" | "private";
export type Profile = "private" | "public";
export type IndexedKind = "memory" | "web" | "code" | "public_code";
export type SourceKind = IndexedKind | "library_docs" | "code_graph";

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
  /** Optional cross-encoder reranker applied to the top RRF candidates. */
  rerank?: RerankConfig;
}

export interface RerankConfig {
  model: string;
  dtype?: string;
  topN: number;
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

export interface CodeSource extends SourceBase {
  kind: "code";
  paths: string[];
}

/** Pinned remote public code/docs fetched from GitHub at a fixed ref (tag, branch or SHA). */
export interface PublicCodeSource extends SourceBase {
  kind: "public_code";
  adapter: "github-raw";
  repo: string;
  ref: string;
  paths: string[];
  ttlDays: number;
}

export interface AdapterSource extends SourceBase {
  kind: "library_docs" | "code_graph";
  adapter: string;
  options?: Record<string, unknown>;
}

export type SourceDecl = MemorySource | WebSource | CodeSource | PublicCodeSource | AdapterSource;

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
  /** OKF frontmatter metadata (only meaningful for markdown concepts). */
  okf?: OkfStored;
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
  status?: OkfStatus;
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
  status: OkfStatus;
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
  /** Include concepts whose OKF status is deprecated or unknown (default false). */
  includeDeprecated?: boolean;
}

export interface SearchOptions {
  query: string;
  scope?: "auto" | IndexedKind;
  limit?: number;
  budgetTokens?: number;
  includeDeprecated?: boolean;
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
  /** Cross-encoder score when a reranker is configured (higher is better). */
  rerankScore?: number;
  conceptType?: string;
  status?: OkfStatus;
  trust?: OkfTrust;
  stale?: boolean;
  tags?: string[];
}

export interface SearchResponse {
  profile: Profile;
  query: string;
  hits: SearchHit[];
  tokensUsed: number;
  notes: string[];
}

export type TraceDirection = "inbound" | "outbound" | "both";
export type OkfStatus = "draft" | "stable" | "deprecated" | "unknown";
export type OkfTrust = "unverified" | "machine-confirmed" | "human-reviewed";

/** OKF metadata persisted per file (staleness is recomputed against the current clock). */
export interface OkfStored {
  type?: string;
  description?: string;
  tags: string[];
  status: OkfStatus;
  trust: OkfTrust;
  staleAfter?: string;
  invalidStaleAfter?: string;
  supersededBy?: string;
  generatedAt?: string;
}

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
  /** "starter" when no manifest file exists yet and the built-in starter manifest is in use. */
  manifestSource: "file" | "starter";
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
  okf: {
    concepts: number;
    byType: Record<string, number>;
    byStatus: Record<string, number>;
    byTrust: Record<string, number>;
    stale: Array<{ path: string; staleAfter: string }>;
    invalidStaleAfter: Array<{ path: string; value: string }>;
    superseded: Array<{ path: string; supersededBy: string }>;
  };
  lastSyncAt: string | null;
}

export function chunkKey(sourceId: string, path: string, seq: number): string {
  return `${sourceId}:${path}#${seq}`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
