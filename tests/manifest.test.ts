import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadManifest, manifestHash, ManifestError, parseManifest } from "../src/core/manifest.js";
import { defaultManifest } from "./helpers.js";

describe("parseManifest", () => {
  it("applies defaults and sorts sources by id", () => {
    const manifest = parseManifest({
      version: 1,
      project: "demo",
      embedding: { provider: "hash", model: "h", dims: 32 },
      sources: [
        { id: "z-web", kind: "web", visibility: "public", urls: ["https://example.com/a"] },
        { id: "a-mem", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] },
        { id: "m-graph", kind: "code_graph", visibility: "private", adapter: "cbm", root: "." },
      ],
    });
    expect(manifest.chunker).toEqual({ maxTokens: 384, overlapTokens: 48 });
    expect(manifest.index).toEqual({
      rrfK: 60,
      lexicalWeight: 0.4,
      vectorWeight: 0.6,
      minVectorSimilarity: 0.2,
    });
    expect(manifest.sources.map((s) => s.id)).toEqual(["a-mem", "m-graph", "z-web"]);
    const web = manifest.sources.find((s) => s.id === "z-web");
    expect(web?.kind === "web" && web.ttlDays).toBe(14);
    const graph = manifest.sources.find((s) => s.id === "m-graph");
    expect(graph?.kind === "code_graph" && graph.options).toEqual({ root: "." });
  });

  it("produces the same hash regardless of source order", () => {
    const a = parseManifest(defaultManifest());
    const reversed = { ...defaultManifest(), sources: [...(defaultManifest().sources as unknown[])].reverse() };
    const b = parseManifest(reversed);
    expect(manifestHash(a)).toBe(manifestHash(b));
  });

  it("rejects invalid manifests with clear messages", () => {
    expect(() => parseManifest({ ...defaultManifest(), version: 2 })).toThrow(ManifestError);
    expect(() =>
      parseManifest({
        ...defaultManifest(),
        sources: [
          { id: "dup", kind: "memory", visibility: "private", paths: ["a.md"] },
          { id: "dup", kind: "memory", visibility: "private", paths: ["b.md"] },
        ],
      }),
    ).toThrow(/Duplicate source id/);
    expect(() =>
      parseManifest({
        ...defaultManifest(),
        sources: [{ id: "w", kind: "web", visibility: "public", urls: ["ftp://example.com"] }],
      }),
    ).toThrow(ManifestError);
    expect(() => parseManifest({ ...defaultManifest(), chunker: { maxTokens: 64, overlapTokens: 64 } })).toThrow(
      /overlapTokens/,
    );
    expect(() =>
      parseManifest({ ...defaultManifest(), index: { lexicalWeight: 0, vectorWeight: 0 } }),
    ).toThrow(/cannot both be zero/);
  });
});

describe("loadManifest", () => {
  it("loads YAML from disk and reports YAML errors", async () => {
    const dir = await mkdtemp(join(tmpdir(), "manifest-test-"));
    const good = join(dir, "context.index.yaml");
    await writeFile(good, "version: 1\nproject: x\nembedding: { provider: hash, model: h, dims: 8 }\nsources:\n  - { id: m, kind: memory, visibility: private, paths: ['a.md'] }\n");
    const loaded = await loadManifest(good);
    expect(loaded.manifest.project).toBe("x");
    expect(loaded.rootDir).toBe(dir);
    expect(loaded.hash).toHaveLength(64);

    const bad = join(dir, "bad.yaml");
    await writeFile(bad, "version: [unclosed\n");
    await expect(loadManifest(bad)).rejects.toThrow(/YAML error/);
    await expect(loadManifest(join(dir, "missing.yaml"))).rejects.toThrow(/Cannot read manifest/);
  });
});
