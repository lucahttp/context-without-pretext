import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { openContextRouter } from "../src/compose.js";
import type { WebFetcher } from "../src/core/ports.js";
import type { ContextRouter } from "../src/core/router.js";
import type { Profile } from "../src/core/types.js";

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
      { id: "graph", kind: "code_graph", visibility: "private", adapter: "codebase-memory-mcp" },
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
  open(profile?: Profile, extra?: { manifestPath?: string; webFetcher?: WebFetcher | null; k?: number }): Promise<ContextRouter>;
}

export async function createTestProject(options: {
  files?: Record<string, string>;
  pages?: Record<string, string>;
  manifest?: Record<string, unknown>;
} = {}): Promise<TestProject> {
  const dir = await mkdtemp(join(tmpdir(), "context-router-test-"));
  const files = options.files ?? DEFAULT_FILES;
  for (const [relPath, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, relPath)), { recursive: true });
    await writeFile(join(dir, relPath), content, "utf8");
  }
  const manifestPath = join(dir, "context.index.yaml");
  const fetcher = new FakeWebFetcher(options.pages ?? DEFAULT_PAGES);
  const clock = createClock();
  const dbPath = join(dir, ".context", "router.db");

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
        now: clock.now,
      });
      return router;
    },
  };

  await project.writeManifest(options.manifest ?? defaultManifest());
  return project;
}
