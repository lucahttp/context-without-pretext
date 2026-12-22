import { resolve } from "node:path";
import { createEmbedder } from "./adapters/embedders.js";
import { FirecrawlLocalFetcher } from "./adapters/firecrawl-web.js";
import { TursoStore } from "./adapters/turso-store.js";
import { loadManifest } from "./core/manifest.js";
import type { Embedder, WebFetcher } from "./core/ports.js";
import { ContextRouter } from "./core/router.js";
import type { Profile } from "./core/types.js";

export const DEFAULT_MANIFEST = "context.index.yaml";
export const DEFAULT_DB = ".context/router.db";

export interface OpenRouterOptions {
  manifestPath?: string;
  dbPath?: string;
  profile?: Profile;
  /** Pass null to disable web fetching (offline). */
  webFetcher?: WebFetcher | null;
  embedder?: Embedder;
  now?: () => Date;
}

/** Composition root: the only place where core is wired to concrete adapters. */
export async function openContextRouter(options: OpenRouterOptions = {}): Promise<ContextRouter> {
  const manifestPath = resolve(options.manifestPath ?? DEFAULT_MANIFEST);
  const dbPath = resolve(options.dbPath ?? DEFAULT_DB);
  const loaded = await loadManifest(manifestPath);
  const embedder = options.embedder ?? createEmbedder(loaded.manifest.embedding);
  const store = await TursoStore.open(dbPath);
  await store.init({ model: embedder.model, dims: embedder.dims });
  const webFetcher =
    options.webFetcher === null ? undefined : (options.webFetcher ?? new FirecrawlLocalFetcher());
  return new ContextRouter({
    manifest: loaded.manifest,
    manifestHash: loaded.hash,
    manifestPath: loaded.manifestPath,
    rootDir: loaded.rootDir,
    dbPath,
    profile: options.profile ?? "private",
    store,
    embedder,
    ...(webFetcher ? { webFetcher } : {}),
    ...(options.now ? { now: options.now } : {}),
  });
}
