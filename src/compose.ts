import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { CodebaseMemoryCliAdapter } from "./adapters/cbm-graph.js";
import { createEmbedder } from "./adapters/embedders.js";
import { FirecrawlLocalFetcher } from "./adapters/firecrawl-web.js";
import { GitHubRawFetcher } from "./adapters/github-public.js";
import { NeuledgeContextCliAdapter } from "./adapters/neuledge-docs.js";
import { TransformersReranker } from "./adapters/transformers-reranker.js";
import { TreeSitterCodeChunker } from "./adapters/tree-sitter-code.js";
import { TursoStore } from "./adapters/turso-store.js";
import { loadManifest } from "./core/manifest.js";
import { starterManifest, starterManifestHash } from "./core/starter.js";
import type {
  CodeChunker,
  CodeGraphAdapter,
  Embedder,
  LibraryDocsAdapter,
  PublicRepoFetcher,
  Reranker,
  WebFetcher,
} from "./core/ports.js";
import { ContextRouter } from "./core/router.js";
import type { AdapterSource, Manifest, Profile } from "./core/types.js";

export const DEFAULT_MANIFEST = "context.index.yaml";
export const DEFAULT_DB = ".context/router.db";

export interface OpenRouterOptions {
  manifestPath?: string;
  dbPath?: string;
  profile?: Profile;
  /** Content root for relative memory paths and adapter home; defaults to the manifest directory. */
  rootDir?: string;
  /** Pass null to disable web fetching (offline). */
  webFetcher?: WebFetcher | null;
  embedder?: Embedder;
  codeGraph?: CodeGraphAdapter;
  libraryDocs?: LibraryDocsAdapter;
  codeChunker?: CodeChunker;
  publicRepo?: PublicRepoFetcher;
  reranker?: Reranker;
  now?: () => Date;
}

function findAdapterSource(
  manifest: Manifest,
  kind: "code_graph" | "library_docs",
  adapter: string,
): AdapterSource | undefined {
  return manifest.sources.find(
    (source): source is AdapterSource => source.kind === kind && source.adapter === adapter,
  );
}

function buildCodeGraph(manifest: Manifest): CodeGraphAdapter | undefined {
  if (!findAdapterSource(manifest, "code_graph", "codebase-memory-mcp")) return undefined;
  return new CodebaseMemoryCliAdapter();
}

function buildLibraryDocs(manifest: Manifest, rootDir: string): LibraryDocsAdapter | undefined {
  const source = findAdapterSource(manifest, "library_docs", "neuledge-context");
  if (!source) return undefined;
  const home = source.options?.home;
  return new NeuledgeContextCliAdapter({
    ...(typeof home === "string" && home.trim() ? { home: resolve(rootDir, home) } : {}),
  });
}

function buildReranker(manifest: Manifest): Reranker | undefined {
  const rerank = manifest.index.rerank;
  if (!rerank) return undefined;
  return new TransformersReranker({
    model: rerank.model,
    ...(rerank.dtype ? { dtype: rerank.dtype } : {}),
  });
}

/** Composition root: the only place where core is wired to concrete adapters. */
export async function openContextRouter(options: OpenRouterOptions = {}): Promise<ContextRouter> {
  const manifestPath = resolve(options.manifestPath ?? DEFAULT_MANIFEST);
  const dbPath = resolve(options.dbPath ?? DEFAULT_DB);
  // Missing default manifest on first run: use the built-in starter manifest in memory.
  // An explicit manifestPath (flag or env) is always read from disk, so typos fail loudly.
  const useStarter = options.manifestPath === undefined && !existsSync(manifestPath);
  const loaded = useStarter
    ? {
        manifest: starterManifest(),
        manifestPath,
        rootDir: dirname(manifestPath),
        hash: starterManifestHash(),
      }
    : await loadManifest(manifestPath);
  const rootDir = options.rootDir ? resolve(options.rootDir) : loaded.rootDir;
  const embedder = options.embedder ?? createEmbedder(loaded.manifest.embedding);
  const store = await TursoStore.open(dbPath);
  await store.init({
    model: embedder.model,
    dims: embedder.dims,
    chunker: `${loaded.manifest.chunker.maxTokens}:${loaded.manifest.chunker.overlapTokens}`,
  });
  const webFetcher =
    options.webFetcher === null ? undefined : (options.webFetcher ?? new FirecrawlLocalFetcher());
  const codeGraph = options.codeGraph ?? buildCodeGraph(loaded.manifest);
  const libraryDocs = options.libraryDocs ?? buildLibraryDocs(loaded.manifest, rootDir);
  const codeChunker = options.codeChunker ?? new TreeSitterCodeChunker();
  const hasPublicCode = loaded.manifest.sources.some((source) => source.kind === "public_code");
  const publicRepo = options.publicRepo ?? (hasPublicCode ? new GitHubRawFetcher() : undefined);
  const reranker = options.reranker ?? buildReranker(loaded.manifest);
  return new ContextRouter({
    manifest: loaded.manifest,
    manifestHash: loaded.hash,
    manifestPath: loaded.manifestPath,
    manifestSource: useStarter ? "starter" : "file",
    rootDir,
    dbPath,
    profile: options.profile ?? "private",
    store,
    embedder,
    ...(webFetcher ? { webFetcher } : {}),
    ...(codeGraph ? { codeGraph } : {}),
    ...(libraryDocs ? { libraryDocs } : {}),
    codeChunker,
    ...(publicRepo ? { publicRepo } : {}),
    ...(reranker ? { reranker } : {}),
    ...(options.now ? { now: options.now } : {}),
  });
}
