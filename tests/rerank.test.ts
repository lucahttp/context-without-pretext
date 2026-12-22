import { describe, expect, it } from "vitest";
import { createTestProject, defaultManifest, FakeReranker } from "./helpers.js";

const documents = {
  "docs/cats.md": "# Cats\n\nfelinetopic all about cats and purring.\n",
  "docs/dogs.md": "# Dogs\n\nfelinetopic actually mentions dogs more: loyal companions.\n",
};

const base = { rrfK: 60, lexicalWeight: 0.4, vectorWeight: 0.6, minVectorSimilarity: 0.2 };

describe("cross-encoder reranking", () => {
  it("reorders RRF candidates by reranker score and records rerankScore", async () => {
    const project = await createTestProject({
      files: documents,
      manifest: defaultManifest({
        sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] }],
        index: { ...base },
      }),
    });
    const plain = await project.open("private", { webFetcher: null });
    await plain.sync();
    const before = await plain.search({ query: "felinetopic", limit: 2 });
    expect(before.hits.map((hit) => hit.path)).toEqual(["docs/cats.md", "docs/dogs.md"]);
    expect(before.hits[0]!.rerankScore).toBeUndefined();
    await plain.close();

    const rerankManifest = await project.writeManifest(
      defaultManifest({
        sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] }],
        index: { ...base, rerank: { model: "fake/reranker", dtype: "q8", topN: 10 } },
      }),
      "rerank.index.yaml",
    );
    const reranker = new FakeReranker("loyal companions");
    const router = await project.open("private", { manifestPath: rerankManifest, webFetcher: null, reranker });
    await router.sync();
    const after = await router.search({ query: "felinetopic", limit: 2 });
    expect(after.hits.map((hit) => hit.path)).toEqual(["docs/dogs.md", "docs/cats.md"]);
    expect(after.hits[0]!.rerankScore).toBeGreaterThan(after.hits[1]!.rerankScore!);
    expect(reranker.calls).toHaveLength(1);
    expect(reranker.calls[0]!.documents).toBe(2);
    await router.close();
  });

  it("keeps RRF order and adds a note when the reranker fails", async () => {
    const project = await createTestProject({
      files: documents,
      manifest: defaultManifest({
        sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] }],
        index: { ...base, rerank: { model: "fake/reranker", topN: 10 } },
      }),
    });
    const reranker = new FakeReranker("loyal companions");
    reranker.failWith = "model download failed";
    const router = await project.open("private", { webFetcher: null, reranker });
    await router.sync();
    const result = await router.search({ query: "felinetopic", limit: 2 });
    expect(result.hits.map((hit) => hit.path)).toEqual(["docs/cats.md", "docs/dogs.md"]);
    expect(result.notes.join(" ")).toMatch(/rerank unavailable: model download failed/);
    await router.close();
  });

  it("only sends candidates visible to the active profile to the reranker", async () => {
    const project = await createTestProject({
      files: { "docs/private.md": "# Private\n\nsharedtopic ZEBRA-CANARY-9137 loyal companions.\n" },
      pages: { "https://example.test/guide": "# Web\n\nsharedtopic loyal companions public page.\n" },
      manifest: defaultManifest({
        sources: [
          { id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] },
          { id: "web", kind: "web", visibility: "public", ttlDays: 7, urls: ["https://example.test/guide"] },
        ],
        index: { ...base, rerank: { model: "fake/reranker", topN: 10 } },
      }),
    });
    const owner = await project.open("private");
    await owner.sync();
    await owner.close();

    const reranker = new FakeReranker("loyal companions");
    const publicRouter = await project.open("public", { reranker });
    const result = await publicRouter.search({ query: "sharedtopic", limit: 5 });
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits.every((hit) => hit.visibility === "public")).toBe(true);
    expect(reranker.seen.flat().join("\n")).not.toContain("ZEBRA-CANARY-9137");
    await publicRouter.close();
  });
});
