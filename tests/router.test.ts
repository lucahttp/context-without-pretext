import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../src/core/chunking.js";
import { createTestProject, defaultManifest } from "./helpers.js";

describe("ContextRouter sync", () => {
  it("indexes memory and web sources, then skips unchanged files", async () => {
    const project = await createTestProject();
    const router = await project.open();
    const first = await router.sync();
    expect(first.indexedFiles).toBe(6); // 4 markdown files + 2 urls
    expect(first.indexedChunks).toBeGreaterThanOrEqual(6);
    expect(first.pending).toEqual([]);
    expect(project.fetcher.calls).toHaveLength(2);

    const health = await router.health();
    expect(health.manifestSynced).toBe(true);
    expect(health.counts.files).toBe(6);
    expect(health.counts.byKind.memory).toBeGreaterThanOrEqual(4);
    expect(health.counts.byKind.web).toBeGreaterThanOrEqual(2);
    expect(health.declared.find((d) => d.id === "graph")?.mode).toBe("adapter");

    const second = await router.sync();
    expect(second.indexedFiles).toBe(0);
    expect(second.indexedChunks).toBe(0);
    expect(second.skippedFiles).toBe(6);
    expect(project.fetcher.calls).toHaveLength(2);
    await router.close();
  });

  it("reindexes only changed files and removes deleted ones", async () => {
    const project = await createTestProject();
    const router = await project.open();
    await router.sync();

    await project.write(
      "docs/guide.md",
      "# Operator guide\n\n## Sync\n\nRun context sync after cloning. Updated value: koalafresh.\n",
    );
    const afterEdit = await router.sync();
    expect(afterEdit.indexedFiles).toBe(1);
    expect(afterEdit.skippedFiles).toBe(5);
    const found = await router.search({ query: "koalafresh", scope: "memory" });
    expect(found.hits[0]?.path).toBe("docs/guide.md");

    await rm(join(project.dir, "docs/removed-later.md"));
    const afterDelete = await router.sync();
    expect(afterDelete.removedFiles).toBe(1);
    const gone = await router.search({ query: "ephemeralquebracho", scope: "memory" });
    expect(gone.hits).toHaveLength(0);
    await router.close();
  });

  it("refreshes web sources after the TTL and keeps the last good copy on failure", async () => {
    const project = await createTestProject();
    const router = await project.open();
    await router.sync();
    expect(project.fetcher.calls).toHaveLength(2);

    project.clock.advance(3 * 86_400_000);
    const fresh = await router.sync();
    expect(fresh.indexedFiles).toBe(0);
    expect(project.fetcher.calls).toHaveLength(2);

    project.clock.advance(8 * 86_400_000);
    project.fetcher.pages["https://example.test/guide"] =
      "# Web Guide\n\n## Rate limits\n\nfreshport: the local port changed in the new release.\n";
    project.fetcher.failUrls.add("https://example.test/other");
    const partial = await router.sync();
    expect(partial.indexedFiles).toBe(1);
    expect(partial.pending).toHaveLength(1);
    expect(partial.pending[0]?.target).toBe("https://example.test/other");

    const updated = await router.search({ query: "freshport", scope: "web" });
    expect(updated.hits.length).toBeGreaterThan(0);
    const kept = await router.search({ query: "telemetry", scope: "web" });
    expect(kept.hits.some((hit) => hit.path === "https://example.test/other")).toBe(true);

    const health = await router.health();
    expect(health.stale.map((item) => item.path)).toEqual(["https://example.test/other"]);
    expect(health.pending).toHaveLength(1);
    await router.close();
  });

  it("reports staleness when the manifest changes and prunes sources dropped from it", async () => {
    const project = await createTestProject();
    const router = await project.open();
    await router.sync();
    expect((await router.search({ query: "ephemeralquebracho" })).hits.length).toBeGreaterThan(0);

    await project.writeManifest(
      defaultManifest({
        sources: [
          { id: "memory", kind: "memory", visibility: "private", paths: ["docs/adr/**/*.md", "context/notes/**/*.md"] },
          {
            id: "web",
            kind: "web",
            visibility: "public",
            ttlDays: 7,
            urls: ["https://example.test/guide", "https://example.test/other"],
          },
        ],
      }),
    );
    const changed = await project.open();
    const staleHealth = await changed.health();
    expect(staleHealth.manifestSynced).toBe(false);
    const staleSearch = await changed.search({ query: "Turso" });
    expect(staleSearch.notes.join(" ")).toMatch(/stale/);

    const report = await changed.sync();
    expect(report.removedFiles).toBe(2); // docs/guide.md and docs/removed-later.md
    expect((await changed.search({ query: "ephemeralquebracho" })).hits).toHaveLength(0);
    expect((await changed.health()).manifestSynced).toBe(true);
    await changed.close();
    await router.close();
  });

  it("skips index.md and log.md inside OKF bundles, but indexes them outside bundles", async () => {
    const project = await createTestProject({
      files: {
        "docs/index.md": '---\nokf_version: "0.3"\ntitle: Docs\n---\n\n# Docs\n\n* [Concept](concept.md) - A typed concept.\n',
        "docs/concept.md": "---\ntype: Note\ntitle: Bundle concept\n---\n\n# Bundle concept\n\nInside an OKF bundle, uniqueokfterm lives here.\n",
        "docs/log.md": "# Directory Update Log\n\n## 2026-12-22\n* **Creation**: uniqueokflogterm.\n",
        "notes/index.md": "# Plain docs index\n\nNot an OKF bundle, so uniqueplainindexterm is indexed normally.\n",
      },
      manifest: defaultManifest({
        sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md", "notes/**/*.md"] }],
      }),
    });
    const router = await project.open();
    const report = await router.sync();
    expect(report.indexedFiles).toBe(2); // docs/concept.md + notes/index.md
    const health = await router.health();
    expect(health.files.map((file) => file.path)).toEqual(["docs/concept.md", "notes/index.md"]);
    expect((await router.search({ query: "uniqueokfterm" })).hits.some((hit) => hit.path === "docs/concept.md")).toBe(true);
    expect((await router.search({ query: "uniqueplainindexterm" })).hits.some((hit) => hit.path === "notes/index.md")).toBe(true);
    expect((await router.search({ query: "uniqueokflogterm" })).hits.some((hit) => hit.path.startsWith("docs/"))).toBe(false);
    await router.close();
  });

  it("drops and rebuilds the derived index when the embedding recipe changes", async () => {
    const project = await createTestProject();
    const router = await project.open();
    await router.sync();
    expect((await router.health()).counts.chunks).toBeGreaterThan(0);
    await router.close();

    const manifestV2 = await project.writeManifest(
      defaultManifest({ embedding: { provider: "hash", model: "hash-test", dims: 128 } }),
      "context.index.v2.yaml",
    );
    const routerV2 = await project.open("private", { manifestPath: manifestV2 });
    const health = await routerV2.health();
    expect(health.counts.chunks).toBe(0);
    expect(health.manifestSynced).toBe(false);
    const report = await routerV2.sync();
    expect(report.indexedFiles).toBe(6);
    expect((await routerV2.search({ query: "ZEBRA-CANARY-9137" })).hits.length).toBeGreaterThan(0);
    await routerV2.close();
  });
});

describe("ContextRouter search and memory", () => {
  it("returns cited hybrid hits, applies scope and respects the token budget", async () => {
    const project = await createTestProject();
    const router = await project.open();
    await router.sync();

    const result = await router.search({ query: "reciprocal rank fusion", scope: "memory" });
    expect(result.profile).toBe("private");
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits.every((hit) => hit.kind === "memory")).toBe(true);
    const top = result.hits[0]!;
    expect(top.path).toBe("docs/adr/0001-storage.md");
    expect(top.title).toBe("Storage decision");
    expect(top.matched).toBe("both");
    expect(top.lexicalRank).toBe(1);
    expect(top.vectorRank).toBe(1);
    expect(top.chunkKey).toBe("memory:docs/adr/0001-storage.md#0");
    expect(result.tokensUsed).toBe(result.hits.reduce((sum, hit) => sum + hit.tokens, 0));

    const many = await router.search({ query: "index manifest sync profile", limit: 10, budgetTokens: 10_000 });
    expect(many.hits.length).toBeGreaterThan(1);
    const tiny = await router.search({ query: "index manifest sync profile", limit: 10, budgetTokens: 1 });
    expect(tiny.hits).toHaveLength(1);

    const web = await router.search({ query: "firecrawl localhost port", scope: "web" });
    expect(web.hits.length).toBeGreaterThan(0);
    expect(web.hits.every((hit) => hit.kind === "web")).toBe(true);
    expect(web.hits[0]?.path).toBe("https://example.test/guide");

    const empty = await router.search({ query: "   " });
    expect(empty.hits).toEqual([]);
    expect(empty.notes).toContain("empty query");
    await router.close();
  });

  it("remember writes an OKF concept, indexes it and is searchable", async () => {
    const project = await createTestProject();
    const router = await project.open();
    await router.sync();
    const saved = await router.remember({
      title: "Decisión de caché",
      content: "Usamos TTL de 14 días para páginas web y wombat para invalidar.",
      tags: ["decision"],
    });
    expect(saved.file).toMatch(/^context\/notes\/\d{8}-\d{6}-decision-de-cache\.md$/);
    expect(saved.indexed).toBe(true);
    const written = await readFile(join(project.dir, saved.file), "utf8");
    const { data } = parseFrontmatter(written);
    expect(data.type).toBe("Note");
    expect(data.title).toBe("Decisión de caché");
    expect(typeof data.description).toBe("string");
    expect(data.tags).toEqual(["decision"]);
    expect((data.generated as { by: string }).by).toBe("agent:context-without-pretext");
    expect((data.generated as { at: string }).at).toMatch(/^2026-12-22T/);
    expect(written).toContain("wombat para invalidar");
    const found = await router.search({ query: "wombat" });
    expect(found.hits[0]?.path).toBe(saved.file);
    expect(found.hits[0]?.visibility).toBe("private");
    await router.close();
  });

  it("never exceeds one writer lock: concurrent sync calls share one run", async () => {
    const project = await createTestProject();
    const router = await project.open();
    const [a, b] = await Promise.all([router.sync(), router.sync()]);
    expect(a.syncedAt).toBe(b.syncedAt);
    expect(a.indexedFiles).toBe(6);
    expect(b.indexedFiles).toBe(6);
    await router.close();
  });

  it("lets two live routers share one database and see each other's writes", async () => {
    const project = await createTestProject();
    const first = await project.open("private");
    await first.sync();
    const second = await project.open("private");
    expect((await second.health()).manifestSynced).toBe(true);
    const before = await second.search({ query: "reciprocal rank fusion", scope: "memory" });
    expect(before.hits.length).toBeGreaterThan(0);

    const saved = await second.remember({
      title: "Shared note",
      content: "Visible from another router with the quokkafresh marker.",
    });
    expect(saved.indexed).toBe(true);

    const seen = await first.search({ query: "quokkafresh", scope: "memory" });
    expect(seen.hits[0]?.path).toBe(saved.file);
    const resync = await first.sync();
    expect(resync.removedFiles).toBe(0);
    expect(resync.indexedFiles).toBe(0);
    expect((await first.health()).manifestSynced).toBe(true);
    await first.close();
    await second.close();
  });
});
