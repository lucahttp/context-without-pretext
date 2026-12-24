import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import picomatch from "picomatch";
import { openContextRouter } from "../src/compose.js";
import type {
  CodeChunker,
  CodeGraphAdapter,
  LibraryDocsAdapter,
  PublicRepoFetcher,
  Reranker,
  WebFetcher,
} from "../src/core/ports.js";
import type { ContextRouter } from "../src/core/router.js";
import type { DocsHit, Profile, TraceDirection } from "../src/core/types.js";

export class FakeReranker implements Reranker {
  readonly name = "fake-reranker";
  readonly calls: Array<{ query: string; documents: number }> = [];
  readonly seen: string[][] = [];
  failWith: string | null = null;

  constructor(private readonly prefer: string) {}

  async score(query: string, documents: string[]): Promise<number[]> {
    this.calls.push({ query, documents: documents.length });
    this.seen.push([...documents]);
    if (this.failWith) throw new Error(this.failWith);
    // Candidates mentioning the preferred text score higher; ties keep RRF order.
    return documents.map((doc, index) => (doc.toLowerCase().includes(this.prefer.toLowerCase()) ? 10 - index * 0.01 : 1 - index * 0.01));
  }
}

export class FakePublicRepoFetcher implements PublicRepoFetcher {
  readonly name = "github-raw";
  readonly calls: Array<{ op: "list" | "fetch"; repo?: string; ref?: string; path?: string }> = [];
  readonly failList = new Set<string>();
  readonly failFile = new Set<string>();

  constructor(private readonly repos: Record<string, Record<string, string>> = {}) {}

  setFile(repo: string, ref: string, path: string, content: string): void {
    const key = `${repo}@${ref}`;
    this.repos[key] ??= {};
    this.repos[key]![path] = content;
  }

  removeFile(repo: string, ref: string, path: string): void {
    delete this.repos[`${repo}@${ref}`]?.[path];
  }

  async listFiles(repo: string, ref: string, patterns: string[]): Promise<string[]> {
    this.calls.push({ op: "list", repo, ref });
    const key = `${repo}@${ref}`;
    if (this.failList.has(key)) throw new Error(`rate limited for ${key}`);
    const files = this.repos[key];
    if (!files) throw new Error(`repository not found: ${key}`);
    const matches = picomatch(patterns, { dot: true });
    return Object.keys(files).filter((path) => matches(path)).sort();
  }

  async fetchFile(repo: string, ref: string, path: string): Promise<string> {
    this.calls.push({ op: "fetch", repo, ref, path });
    const key = `${repo}@${ref}`;
    if (this.failFile.has(`${key}:${path}`)) throw new Error(`network down for ${key}:${path}`);
    const content = this.repos[key]?.[path];
    if (content === undefined) throw new Error(`404 ${key}:${path}`);
    return content;
  }
}

export class FakeCodeGraph implements CodeGraphAdapter {
  readonly name = "codebase-memory-mcp";
  readonly calls: Array<{ project: string; symbol: string; direction: TraceDirection; depth: number }> = [];

  async trace(input: { project: string; symbol: string; direction: TraceDirection; depth: number }): Promise<unknown> {
    this.calls.push(input);
    return {
      function: input.symbol,
      direction: input.direction,
      project: input.project,
      callers: [{ name: "search", hop: 1 }],
    };
  }
}

export class FakeLibraryDocs implements LibraryDocsAdapter {
  readonly name = "neuledge-context";
  readonly calls: Array<{ library: string; topic: string; version?: string }> = [];

  constructor(
    private readonly pages: Record<string, DocsHit[]> = {
      zod: [
        {
          title: "Migration guide > z.coerce updates",
          content: "The input type of all z.coerce schemas is now unknown. ".repeat(10).trim(),
          source: "packages/docs/content/v4/changelog.mdx",
        },
        {
          title: "Defining schemas > Primitives",
          content: "Use z.coerce.string() to coerce input values. ".repeat(10).trim(),
          source: "packages/docs/content/api.mdx",
        },
      ],
    },
  ) {}

  async query(input: {
    library: string;
    topic: string;
    version?: string;
  }): Promise<{ library: string; version?: string; results: DocsHit[] }> {
    this.calls.push(input);
    return {
      library: `${input.library}@4.6.7`,
      version: "4.6.7",
      results: this.pages[input.library] ?? [],
    };
  }
}

export class FakeWebFetcher implements WebFetcher {
  readonly name = "fake-web";
  readonly calls: string[] = [];
  readonly failUrls = new Set<string>();

  constructor(readonly pages: Record<string, string>) {}

  async fetchMarkdown(url: string): Promise<{ markdown: string }> {
    this.calls.push(url);
    if (this.failUrls.has(url)) throw new Error(`network down for ${url}`);
    const markdown = this.pages[url];
    if (!markdown) throw new Error(`404 ${url}`);
    return { markdown };
  }
}

export function createClock(startIso = "2026-12-22T12:00:00.000Z"): { now: () => Date; advance: (ms: number) => void } {
  let current = Date.parse(startIso);
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

export const DEFAULT_FILES: Record<string, string> = {
  "docs/adr/0001-storage.md": `---
title: Storage decision
---

# Storage decision

We store the derived index in a single Turso database file.
Hybrid ranking fuses bm25 lexical scores with vector similarity using reciprocal rank fusion.

## Consequences

The index is disposable: deleting it and running sync rebuilds everything from the manifest.
Private notes never leave the machine and are never embedded by contributor models.
`,
  "docs/guide.md": `# Operator guide

## Sync

Run context sync after cloning. The manifest declares every source and the embedding recipe.

## Profiles

The public profile only sees public sources. The private profile sees everything.
`,
  "context/notes/canary.md": `---
title: Private canary note
---

# Private canary note

The private launch code is ZEBRA-CANARY-9137 and it must never appear in public search results.
`,
  "docs/removed-later.md": `# Temporary doc

The word ephemeralquebracho appears only in this file that will be removed.
`,
};

export const DEFAULT_PAGES: Record<string, string> = {
  "https://example.test/guide": `# Web Guide

## Rate limits

Firecrawl Local serves the v2 API on localhost port 3002 and takes markdown snapshots.

## Pricing

Local scraping is free and does not consume cloud credits.
`,
  "https://example.test/other": `# Other page

This page talks about telemetry and update checks in local tools.
`,
};

export function defaultManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: 1,
    project: "router-tests",
    embedding: { provider: "hash", model: "hash-test", dims: 256 },
    chunker: { maxTokens: 120, overlapTokens: 20 },
    index: { rrfK: 60, lexicalWeight: 0.4, vectorWeight: 0.6, minVectorSimilarity: 0.2 },
    sources: [
      { id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md", "context/notes/**/*.md"] },
      {
        id: "web",
        kind: "web",
        visibility: "public",
        ttlDays: 7,
        urls: ["https://example.test/guide", "https://example.test/other"],
      },
      { id: "graph", kind: "code_graph", visibility: "private", adapter: "codebase-memory-mcp", project: "router-tests" },
      {
        id: "libs",
        kind: "library_docs",
        visibility: "public",
        adapter: "neuledge-context",
        libraries: ["zod"],
      },
    ],
    ...overrides,
  };
}

export interface TestProject {
  dir: string;
  manifestPath: string;
  dbPath: string;
  fetcher: FakeWebFetcher;
  clock: { now: () => Date; advance: (ms: number) => void };
  write(relPath: string, content: string): Promise<void>;
  writeManifest(manifest: unknown, fileName?: string): Promise<string>;
  open(
    profile?: Profile,
    extra?: {
      manifestPath?: string;
      webFetcher?: WebFetcher | null;
      codeGraph?: CodeGraphAdapter;
      libraryDocs?: LibraryDocsAdapter;
      codeChunker?: CodeChunker;
      publicRepo?: PublicRepoFetcher;
      reranker?: Reranker;
      rootDir?: string;
    },
  ): Promise<ContextRouter>;
}

export async function createTestProject(options: {
  files?: Record<string, string>;
  pages?: Record<string, string>;
  manifest?: Record<string, unknown>;
} = {}): Promise<TestProject> {
  const dir = await mkdtemp(join(tmpdir(), "context-without-pretext-test-"));
  const files = options.files ?? DEFAULT_FILES;
  for (const [relPath, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, relPath)), { recursive: true });
    await writeFile(join(dir, relPath), content, "utf8");
  }
  const manifestPath = join(dir, "context.index.yaml");
  const fetcher = new FakeWebFetcher(options.pages ?? DEFAULT_PAGES);
  const clock = createClock();
  const dbPath = join(dir, ".context", "index.db");

  const project: TestProject = {
    dir,
    manifestPath,
    dbPath,
    fetcher,
    clock,
    async write(relPath, content) {
      await mkdir(dirname(join(dir, relPath)), { recursive: true });
      await writeFile(join(dir, relPath), content, "utf8");
    },
    async writeManifest(manifest, fileName = "context.index.yaml") {
      const target = join(dir, fileName);
      await writeFile(target, stringify(manifest), "utf8");
      return target;
    },
    async open(profile = "private", extra = {}) {
      const router = await openContextRouter({
        manifestPath: extra.manifestPath ?? manifestPath,
        dbPath,
        profile,
        webFetcher: extra.webFetcher === undefined ? fetcher : extra.webFetcher,
        ...(extra.codeGraph ? { codeGraph: extra.codeGraph } : {}),
        ...(extra.libraryDocs ? { libraryDocs: extra.libraryDocs } : {}),
        ...(extra.codeChunker ? { codeChunker: extra.codeChunker } : {}),
        ...(extra.publicRepo ? { publicRepo: extra.publicRepo } : {}),
        ...(extra.reranker ? { reranker: extra.reranker } : {}),
        ...(extra.rootDir ? { rootDir: extra.rootDir } : {}),
        now: clock.now,
      });
      return router;
    },
  };

  await project.writeManifest(options.manifest ?? defaultManifest());
  return project;
}
