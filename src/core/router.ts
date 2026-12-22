import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { glob } from "tinyglobby";
import { stringify as yamlStringify } from "yaml";
import { chunkMarkdown, estimateTokens, okfVersion } from "./chunking.js";
import { sha256Hex } from "./hashing.js";
import { acquireLock } from "./lock.js";
import type { CodeGraphAdapter, Embedder, LibraryDocsAdapter, Store, WebFetcher } from "./ports.js";
import { rrfFuse, trimToBudget } from "./ranking.js";
import {
  chunkKey,
  errorMessage,
  type AdapterSource,
  type ChunkDraft,
  type ChunkInput,
  type DocsResponse,
  type HealthReport,
  type IndexedKind,
  type Manifest,
  type MemorySource,
  type PendingSource,
  type Profile,
  type SearchFilter,
  type SearchHit,
  type SearchOptions,
  type SearchResponse,
  type SourceDecl,
  type SyncReport,
  type TraceDirection,
  type TraceResponse,
  type Visibility,
  type WebSource,
} from "./types.js";

export interface ContextRouterOptions {
  manifest: Manifest;
  manifestHash: string;
  manifestPath: string;
  rootDir: string;
  dbPath: string;
  profile: Profile;
  store: Store;
  embedder: Embedder;
  webFetcher?: WebFetcher;
  /** Query-time adapters; wired by the composition root when the manifest declares them. */
  codeGraph?: CodeGraphAdapter;
  libraryDocs?: LibraryDocsAdapter;
  now?: () => Date;
}

const MEMORY_IGNORE = ["**/node_modules/**", "**/.git/**", "**/.context/**", "**/dist/**"];
const DAY_MS = 86_400_000;

function isIndexedSource(source: SourceDecl): source is Extract<SourceDecl, { kind: IndexedKind }> {
  return source.kind === "memory" || source.kind === "web";
}

function isFresh(fetchedAt: string, ttlDays: number, now: Date): boolean {
  const time = Date.parse(fetchedAt);
  return !Number.isNaN(time) && now.getTime() - time < ttlDays * DAY_MS;
}

/**
 * Core of the context router: manifest-driven sync, hybrid retrieval, citations, ACL.
 * Imports only core modules; storage, embeddings, web fetching and MCP are injected ports.
 */
export class ContextRouter {
  readonly manifest: Manifest;
  readonly manifestHash: string;
  readonly manifestPath: string;
  readonly rootDir: string;
  readonly dbPath: string;
  readonly profile: Profile;
  private readonly store: Store;
  private readonly embedder: Embedder;
  private readonly webFetcher: WebFetcher | undefined;
  private readonly codeGraph: CodeGraphAdapter | undefined;
  private readonly libraryDocs: LibraryDocsAdapter | undefined;
  private readonly now: () => Date;
  private syncInFlight: Promise<SyncReport> | null = null;

  constructor(options: ContextRouterOptions) {
    this.manifest = options.manifest;
    this.manifestHash = options.manifestHash;
    this.manifestPath = options.manifestPath;
    this.rootDir = options.rootDir;
    this.dbPath = options.dbPath;
    this.profile = options.profile;
    this.store = options.store;
    this.embedder = options.embedder;
    this.webFetcher = options.webFetcher;
    this.codeGraph = options.codeGraph;
    this.libraryDocs = options.libraryDocs;
    this.now = options.now ?? (() => new Date());
  }

  /** Visible adapter sources for this profile. Private sources are invisible to the public profile. */
  private visibleAdapterSources(kind: "code_graph" | "library_docs"): AdapterSource[] {
    return this.manifest.sources.filter(
      (source): source is AdapterSource =>
        source.kind === kind && (this.profile === "private" || source.visibility === "public"),
    );
  }

  /** True when the manifest declares this adapter kind for the profile and an adapter is wired for it. */
  hasAdapter(kind: "code_graph" | "library_docs"): boolean {
    const adapter = kind === "code_graph" ? this.codeGraph : this.libraryDocs;
    if (!adapter) return false;
    return this.visibleAdapterSources(kind).some((source) => source.adapter === adapter.name);
  }

  /** Delegate a symbol trace to the configured code graph adapter (codebase-memory-mcp). */
  async trace(input: { symbol: string; direction?: TraceDirection; depth?: number }): Promise<TraceResponse> {
    const symbol = input.symbol.trim();
    if (!symbol) throw new Error("context_trace requires a symbol name");
    const direction: TraceDirection = input.direction ?? "both";
    if (direction !== "inbound" && direction !== "outbound" && direction !== "both") {
      throw new Error(`Invalid direction "${String(direction)}": expected inbound, outbound or both`);
    }
    const depth = input.depth ?? 3;
    if (!Number.isInteger(depth) || depth < 1 || depth > 15) {
      throw new Error("depth must be an integer between 1 and 15");
    }
    const adapter = this.codeGraph;
    const source = adapter
      ? this.visibleAdapterSources("code_graph").find(
          (candidate) =>
            candidate.adapter === adapter.name &&
            typeof candidate.options?.project === "string" &&
            candidate.options.project.trim().length > 0,
        )
      : undefined;
    if (!adapter || !source) {
      throw new Error(
        `No wired code_graph adapter with a project is available for the ${this.profile} profile (declare one in the manifest)`,
      );
    }
    const project = String(source.options?.project).trim();
    const result = await adapter.trace({ project, symbol, direction, depth });
    return { adapter: source.adapter, sourceId: source.id, project, symbol, direction, depth, result };
  }

  /** Delegate a documentation lookup to the configured library docs adapter (neuledge/context). */
  async docs(input: {
    library: string;
    topic: string;
    version?: string;
    limit?: number;
    budgetTokens?: number;
  }): Promise<DocsResponse> {
    const library = input.library.trim().toLowerCase();
    const topic = input.topic.trim();
    if (!library || !topic) throw new Error("context_docs requires library and topic");
    const limit = Math.min(10, Math.max(1, input.limit ?? 3));
    const budgetTokens = Math.max(0, input.budgetTokens ?? 2000);
    const adapter = this.libraryDocs;
    const sources = adapter
      ? this.visibleAdapterSources("library_docs").filter((source) => source.adapter === adapter.name)
      : [];
    if (!adapter || sources.length === 0) {
      throw new Error(`No wired library_docs adapter is available for the ${this.profile} profile`);
    }
    let unrestricted = false;
    const allowed = new Set<string>();
    for (const source of sources) {
      const libraries = Array.isArray(source.options?.libraries)
        ? source.options.libraries.filter((item): item is string => typeof item === "string").map((item) => item.toLowerCase())
        : [];
      if (libraries.length === 0) unrestricted = true;
      else for (const item of libraries) allowed.add(item);
    }
    if (!unrestricted && allowed.size > 0 && !allowed.has(library)) {
      throw new Error(`Library "${library}" is not declared for the library_docs adapter. Allowed: ${[...allowed].sort().join(", ")}`);
    }
    const answer = await adapter.query({ library, ...(input.version ? { version: input.version } : {}), topic });
    const withTokens = answer.results.slice(0, limit).map((hit) => ({ ...hit, tokens: estimateTokens(hit.content) }));
    const kept = trimToBudget(withTokens, budgetTokens).map(({ tokens: _tokens, ...hit }) => hit);
    return {
      adapter: sources[0]!.adapter,
      sourceId: sources[0]!.id,
      library: answer.library,
      ...(answer.version ? { version: answer.version } : {}),
      topic,
      results: kept,
      tokensUsed: kept.reduce((sum, hit) => sum + estimateTokens(hit.content), 0),
      notes: kept.length === 0 ? ["no documentation matched"] : [],
    };
  }

  close(): Promise<void> {
    return this.store.close();
  }

  /** Incremental, idempotent index build from the manifest. One writer at a time. */
  async sync(): Promise<SyncReport> {
    if (!this.syncInFlight) {
      this.syncInFlight = this.doSync().finally(() => {
        this.syncInFlight = null;
      });
    }
    return this.syncInFlight;
  }

  private async doSync(): Promise<SyncReport> {
    await mkdir(dirname(this.dbPath), { recursive: true });
    const release = await acquireLock(`${this.dbPath}.lock`);
    try {
      const now = this.now();
      const nowIso = now.toISOString();
      const pending: PendingSource[] = [];
      const declaredPaths = new Set<string>();
      const sources = this.manifest.sources.filter(
        (source): source is MemorySource | WebSource =>
          isIndexedSource(source) && (this.profile === "private" || source.visibility === "public"),
      );
      let indexedFiles = 0;
      let indexedChunks = 0;
      let skippedFiles = 0;
      let removedFiles = 0;

      for (const source of sources) {
        if (source.kind === "memory") {
          const matched = await glob(source.paths, {
            cwd: this.rootDir,
            onlyFiles: true,
            dot: false,
            ignore: MEMORY_IGNORE,
          });
          const paths = [...new Set(matched.map((p) => p.replace(/\\/g, "/")))].sort();
          const rawByPath = new Map<string, Buffer>();
          const bundleRoots: string[] = [];
          for (const relPath of paths) {
            const raw = await readFile(join(this.rootDir, relPath));
            rawByPath.set(relPath, raw);
            if (relPath === "index.md" || relPath.endsWith("/index.md")) {
              if (okfVersion(raw.toString("utf8"))) {
                bundleRoots.push(relPath === "index.md" ? "" : relPath.slice(0, -"/index.md".length));
              }
            }
          }
          // OKF reserves index.md (navigation) and log.md (history) inside a bundle: they are not concepts.
          const isReserved = (relPath: string): boolean => {
            const base = basename(relPath);
            if (base !== "index.md" && base !== "log.md") return false;
            return bundleRoots.some((root) => root === "" || relPath.startsWith(`${root}/`));
          };
          for (const relPath of paths) {
            if (isReserved(relPath)) {
              skippedFiles += 1;
              continue;
            }
            declaredPaths.add(relPath);
            const raw = rawByPath.get(relPath);
            if (!raw) continue;
            const hash = sha256Hex(raw);
            const existing = await this.store.getFile(relPath);
            if (
              existing &&
              existing.sourceId === source.id &&
              existing.visibility === source.visibility &&
              existing.kind === "memory" &&
              existing.contentHash === hash
            ) {
              skippedFiles += 1;
              continue;
            }
            const drafts = chunkMarkdown(raw.toString("utf8"), this.manifest.chunker, basename(relPath));
            const chunks = await this.buildChunks(source.id, relPath, "memory", source.visibility, drafts);
            await this.store.replaceFile(
              {
                path: relPath,
                sourceId: source.id,
                kind: "memory",
                visibility: source.visibility,
                contentHash: hash,
                chunkCount: chunks.length,
                indexedAt: nowIso,
                fetchedAt: nowIso,
                ttlDays: null,
              },
              chunks,
            );
            indexedFiles += 1;
            indexedChunks += chunks.length;
          }
          continue;
        }

        for (const url of source.urls) {
          declaredPaths.add(url);
          const existing = await this.store.getFile(url);
          const sameOwner =
            existing !== null &&
            existing.sourceId === source.id &&
            existing.visibility === source.visibility &&
            existing.kind === "web";
          if (sameOwner && existing.ttlDays !== null && isFresh(existing.fetchedAt, existing.ttlDays, now)) {
            skippedFiles += 1;
            continue;
          }
          try {
            if (!this.webFetcher) throw new Error("no web fetcher configured");
            const { markdown } = await this.webFetcher.fetchMarkdown(url);
            const hash = sha256Hex(markdown);
            if (sameOwner && existing.contentHash === hash) {
              await this.store.touchFile(url, nowIso);
              skippedFiles += 1;
              continue;
            }
            const drafts = chunkMarkdown(markdown, this.manifest.chunker, url);
            const chunks = await this.buildChunks(source.id, url, "web", source.visibility, drafts);
            await this.store.replaceFile(
              {
                path: url,
                sourceId: source.id,
                kind: "web",
                visibility: source.visibility,
                contentHash: hash,
                chunkCount: chunks.length,
                indexedAt: nowIso,
                fetchedAt: nowIso,
                ttlDays: source.ttlDays,
              },
              chunks,
            );
            indexedFiles += 1;
            indexedChunks += chunks.length;
          } catch (err) {
            // Keep the last good copy (if any) and report the source as pending.
            pending.push({
              sourceId: source.id,
              kind: "web",
              target: url,
              error: errorMessage(err),
            });
          }
        }
      }

      for (const file of await this.store.listFiles()) {
        const prune = !declaredPaths.has(file.path) && (this.profile === "private" || file.visibility === "public");
        if (prune) {
          await this.store.deleteFile(file.path);
          removedFiles += 1;
        }
      }

      await this.store.setMeta("manifest_hash", this.manifestHash);
      await this.store.setMeta("last_sync_at", nowIso);
      await this.store.setMeta("pending", JSON.stringify(pending));
      return {
        manifestHash: this.manifestHash,
        syncedAt: nowIso,
        indexedFiles,
        indexedChunks,
        skippedFiles,
        removedFiles,
        pending,
      };
    } finally {
      await release();
    }
  }

  private async buildChunks(
    sourceId: string,
    path: string,
    kind: IndexedKind,
    visibility: Visibility,
    drafts: ChunkDraft[],
  ): Promise<ChunkInput[]> {
    if (drafts.length === 0) return [];
    const vectors = await this.embedder.embed(
      drafts.map((draft) => `${draft.title}\n\n${draft.content}`),
      "passage",
    );
    return drafts.map((draft, index) => {
      const vector = vectors[index];
      if (!vector) throw new Error(`Embedder returned ${vectors.length} vectors for ${drafts.length} chunks`);
      return {
        chunkKey: chunkKey(sourceId, path, draft.seq),
        sourceId,
        kind,
        visibility,
        path,
        title: draft.title,
        content: draft.content,
        tokens: draft.tokens,
        contentHash: sha256Hex(draft.content),
        embedding: vector,
      };
    });
  }

  /** Hybrid BM25 + vector search fused with RRF, filtered by the active profile. */
  async search(options: SearchOptions): Promise<SearchResponse> {
    const query = options.query.trim();
    const limit = Math.min(50, Math.max(1, options.limit ?? 8));
    const budgetTokens = options.budgetTokens ?? 2000;
    const notes: string[] = [];
    if (!query) {
      return { profile: this.profile, query, hits: [], tokensUsed: 0, notes: ["empty query"] };
    }
    const scope = options.scope ?? "auto";
    const filter: SearchFilter =
      scope === "auto" ? { profile: this.profile } : { profile: this.profile, kind: scope };

    const lexical = await this.store.searchLexical(query, filter, 50);
    let vectorKeys: string[] = [];
    if (this.manifest.index.vectorWeight > 0) {
      try {
        const [queryVector] = await this.embedder.embed([query], "query");
        if (queryVector) {
          const vectorHits = await this.store.searchVector(queryVector, filter, 50);
          const maxDistance = 1 - this.manifest.index.minVectorSimilarity + 1e-9;
          vectorKeys = vectorHits.filter((hit) => hit.distance <= maxDistance).map((hit) => hit.chunkKey);
        }
      } catch (err) {
        notes.push(`vector search unavailable: ${errorMessage(err)}`);
      }
    }

    const fused = rrfFuse(
      [
        { keys: lexical.map((hit) => hit.chunkKey), weight: this.manifest.index.lexicalWeight },
        { keys: vectorKeys, weight: this.manifest.index.vectorWeight },
      ],
      this.manifest.index.rrfK,
    );
    const ranked = [...fused.entries()]
      .sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
      .slice(0, limit);
    const chunkMap = new Map(
      (await this.store.getChunks(ranked.map(([key]) => key))).map((chunk) => [chunk.chunkKey, chunk]),
    );

    const hits: SearchHit[] = [];
    for (const [key, entry] of ranked) {
      const chunk = chunkMap.get(key);
      if (!chunk) continue;
      // Defense in depth: the store already filters, the core filters again.
      if (this.profile === "public" && chunk.visibility !== "public") continue;
      const lexicalRank = entry.ranks[0] ?? null;
      const vectorRank = entry.ranks[1] ?? null;
      hits.push({
        chunkKey: chunk.chunkKey,
        sourceId: chunk.sourceId,
        kind: chunk.kind,
        visibility: chunk.visibility,
        path: chunk.path,
        title: chunk.title,
        content: chunk.content,
        tokens: chunk.tokens,
        score: Number(entry.score.toFixed(6)),
        matched: lexicalRank !== null && vectorRank !== null ? "both" : lexicalRank !== null ? "lexical" : "vector",
        lexicalRank,
        vectorRank,
      });
    }

    const trimmed = trimToBudget(hits, budgetTokens);
    const tokensUsed = trimmed.reduce((sum, hit) => sum + hit.tokens, 0);
    if ((await this.store.getMeta("manifest_hash")) !== this.manifestHash) {
      notes.push("index is stale relative to the manifest: run context_sync");
    }
    const pending = await this.readPending();
    if (pending.length > 0) {
      notes.push(`${pending.length} remote source(s) pending from the last sync`);
    }
    return { profile: this.profile, query, hits: trimmed, tokensUsed, notes };
  }

  /** Save a private OKF concept under context/notes/ and index it. Disabled in the public profile. */
  async remember(input: {
    title: string;
    content: string;
    description?: string;
    tags?: string[];
  }): Promise<{ file: string; indexed: boolean }> {
    if (this.profile === "public") {
      throw new Error("context_remember is disabled in the public profile");
    }
    const now = this.now();
    const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "").replace("T", "-");
    const slug =
      input.title
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "note";
    const dir = join(this.rootDir, "context", "notes");
    await mkdir(dir, { recursive: true });
    let relPath = `context/notes/${stamp}-${slug}.md`;
    for (let counter = 1; counter < 100; counter++) {
      try {
        await access(join(this.rootDir, relPath));
        relPath = `context/notes/${stamp}-${slug}-${counter}.md`;
      } catch {
        break;
      }
    }
    const plain = input.content.replace(/\s+/g, " ").trim();
    const description = (input.description?.trim() || (plain.length > 160 ? `${plain.slice(0, 157)}...` : plain)).trim();
    const frontmatter: Record<string, unknown> = {
      type: "Note",
      title: input.title,
      ...(description ? { description } : {}),
      ...(input.tags?.length ? { tags: input.tags } : {}),
      generated: { by: "agent:context-router", at: now.toISOString() },
    };
    const markdown = `---\n${yamlStringify(frontmatter).trimEnd()}\n---\n\n${input.content.trim()}\n`;
    await writeFile(join(this.rootDir, relPath), markdown, "utf8");
    await this.sync();
    const file = await this.store.getFile(relPath);
    return { file: relPath, indexed: Boolean(file) };
  }

  private async readPending(): Promise<PendingSource[]> {
    const raw = await this.store.getMeta("pending");
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as PendingSource[]) : [];
    } catch {
      return [];
    }
  }

  /** Cheap status for agents: what is indexed, pending, stale and under which recipe. Respects the profile. */
  async health(): Promise<HealthReport> {
    const counts = await this.store.counts(this.profile);
    const allFiles = await this.store.listFiles();
    const files = this.profile === "public" ? allFiles.filter((file) => file.visibility === "public") : allFiles;
    const manifestSynced = (await this.store.getMeta("manifest_hash")) === this.manifestHash;
    const visibilityBySource = new Map(this.manifest.sources.map((source) => [source.id, source.visibility] as const));
    const allPending = await this.readPending();
    const pending =
      this.profile === "public"
        ? allPending.filter((item) => visibilityBySource.get(item.sourceId) === "public")
        : allPending;
    const now = this.now();
    const stale = files
      .filter((file) => file.kind === "web" && file.ttlDays !== null && !isFresh(file.fetchedAt, file.ttlDays, now))
      .map((file) => ({ path: file.path, fetchedAt: file.fetchedAt, ttlDays: file.ttlDays as number }));
    const declared = this.manifest.sources
      .filter((source) => this.profile === "private" || source.visibility === "public")
      .map((source) => ({
        id: source.id,
        kind: source.kind,
        visibility: source.visibility,
        mode: isIndexedSource(source) ? ("indexed" as const) : ("adapter" as const),
        ...(source.kind === "library_docs" || source.kind === "public_code" || source.kind === "code_graph"
          ? {
              adapter: source.adapter,
              wired:
                (source.kind === "library_docs" && this.hasAdapter("library_docs")) ||
                (source.kind === "code_graph" && this.hasAdapter("code_graph")),
            }
          : {}),
      }));
    return {
      profile: this.profile,
      project: this.manifest.project,
      dbPath: this.dbPath,
      manifestPath: this.manifestPath,
      manifestHash: this.manifestHash,
      manifestSynced,
      embedding: { provider: this.embedder.provider, model: this.embedder.model, dims: this.embedder.dims },
      counts,
      files: files.map((file) => ({
        path: file.path,
        sourceId: file.sourceId,
        kind: file.kind,
        visibility: file.visibility,
        chunks: file.chunkCount,
        indexedAt: file.indexedAt,
        contentHash: file.contentHash,
      })),
      declared,
      pending,
      stale,
      lastSyncAt: await this.store.getMeta("last_sync_at"),
    };
  }
}
