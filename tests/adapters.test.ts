import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { CodebaseMemoryCliAdapter } from "../src/adapters/cbm-graph.js";
import { NeuledgeContextCliAdapter } from "../src/adapters/neuledge-docs.js";
import { parseJsonOutput, runCli } from "../src/adapters/run-cli.js";
import { createTestProject, defaultManifest, FakeCodeGraph, FakeLibraryDocs } from "./helpers.js";

const fixtures = join(process.cwd(), "tests", "fixtures");

describe("runCli helpers", () => {
  it("parses JSON even with noisy log lines around it", () => {
    expect(parseJsonOutput('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonOutput('log line\n{"a":[1,2]}\ntrailing log')).toEqual({ a: [1, 2] });
    expect(() => parseJsonOutput("no json here")).toThrow(/not JSON/);
    expect(() => parseJsonOutput("  ")).toThrow(/no output/);
  });

  it("reports missing binaries and failing commands", async () => {
    await expect(runCli("definitely-not-a-real-binary-xyz", [])).rejects.toThrow(/CLI not found/);
    await expect(runCli(process.execPath, ["-e", "console.error('boom'); process.exit(2)"])).rejects.toThrow(
      /CLI failed[\s\S]*boom/,
    );
  });
});

describe("CLI adapters (fixtures, no external tools)", () => {
  it("CodebaseMemoryCliAdapter runs trace_path and parses JSON with noise", async () => {
    const adapter = new CodebaseMemoryCliAdapter({ bin: join(fixtures, "fake-cbm-cli.mjs") });
    const result = await adapter.trace({ project: "proj", symbol: "rrfFuse", direction: "inbound", depth: 2 });
    expect(result).toEqual({
      function: "rrfFuse",
      project: "proj",
      direction: "inbound",
      depth: 2,
      callers: [{ name: "search", hop: 1 }],
    });
  });

  it("NeuledgeContextCliAdapter normalizes context query output and passes version", async () => {
    const adapter = new NeuledgeContextCliAdapter({ bin: join(fixtures, "fake-context-cli.mjs") });
    const answer = await adapter.query({ library: "zod", topic: "coerce string", version: "4.6.7" });
    expect(answer).toEqual({
      library: "zod@4.6.7",
      version: "4.6.7",
      results: [{ title: "T1", content: "Docs body for coerce string", source: "docs/x.mdx" }],
    });
  });
});

describe("ContextRouter adapters", () => {
  it("trace delegates with the manifest project and validates inputs", async () => {
    const project = await createTestProject();
    const codeGraph = new FakeCodeGraph();
    const router = await project.open("private", { codeGraph });
    const traced = await router.trace({ symbol: "rrfFuse", direction: "inbound", depth: 2 });
    expect(traced).toMatchObject({
      adapter: "codebase-memory-mcp",
      sourceId: "graph",
      project: "router-tests",
      symbol: "rrfFuse",
      direction: "inbound",
      depth: 2,
    });
    expect(codeGraph.calls).toEqual([{ project: "router-tests", symbol: "rrfFuse", direction: "inbound", depth: 2 }]);
    expect(router.hasAdapter("code_graph")).toBe(true);
    await expect(router.trace({ symbol: "   " })).rejects.toThrow(/requires a symbol/);
    await expect(router.trace({ symbol: "x", depth: 0 })).rejects.toThrow(/depth/);
    await expect(router.trace({ symbol: "x", depth: 16 })).rejects.toThrow(/depth/);
    await router.close();
  });

  it("docs enforces the manifest allow-list, budget and limit", async () => {
    const project = await createTestProject();
    const libraryDocs = new FakeLibraryDocs();
    const router = await project.open("private", { libraryDocs });
    const answer = await router.docs({ library: "ZOD", topic: "coerce string" });
    expect(answer).toMatchObject({
      adapter: "neuledge-context",
      sourceId: "libs",
      library: "zod@4.6.7",
      version: "4.6.7",
    });
    expect(answer.results.length).toBe(2);
    expect(answer.tokensUsed).toBeGreaterThan(0);
    expect(libraryDocs.calls[0]).toEqual({ library: "zod", topic: "coerce string" });

    const limited = await router.docs({ library: "zod", topic: "coerce", limit: 1, budgetTokens: 1 });
    expect(limited.results).toHaveLength(1);

    await expect(router.docs({ library: "react", topic: "hooks" })).rejects.toThrow(/not declared[\s\S]*zod/);
    await expect(router.docs({ library: "zod", topic: "  " })).rejects.toThrow(/requires library and topic/);

    await router.docs({ library: "zod", topic: "coerce", version: "4.6.7" });
    expect(libraryDocs.calls.at(-1)).toEqual({ library: "zod", topic: "coerce", version: "4.6.7" });
    await router.close();
  });

  it("public profile can use the public docs adapter but never the private code graph", async () => {
    const project = await createTestProject();
    const owner = await project.open("private", { codeGraph: new FakeCodeGraph(), libraryDocs: new FakeLibraryDocs() });
    await owner.sync();
    await owner.close();

    const codeGraph = new FakeCodeGraph();
    const libraryDocs = new FakeLibraryDocs();
    const publicRouter = await project.open("public", { codeGraph, libraryDocs });
    expect(publicRouter.hasAdapter("library_docs")).toBe(true);
    expect(publicRouter.hasAdapter("code_graph")).toBe(false);
    await expect(publicRouter.trace({ symbol: "rrfFuse" })).rejects.toThrow(/No wired code_graph adapter/);
    const docs = await publicRouter.docs({ library: "zod", topic: "coerce" });
    expect(docs.results.length).toBeGreaterThan(0);
    expect(codeGraph.calls).toHaveLength(0);

    const health = await publicRouter.health();
    expect(health.declared.map((entry) => [entry.id, entry.wired])).toEqual([
      ["libs", true],
      ["web", undefined],
    ]);
    await publicRouter.close();
  });

  it("fails clearly when the manifest lacks adapter sources", async () => {
    const project = await createTestProject({
      manifest: defaultManifest({
        sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] }],
      }),
    });
    const router = await project.open("private");
    expect(router.hasAdapter("code_graph")).toBe(false);
    expect(router.hasAdapter("library_docs")).toBe(false);
    await expect(router.trace({ symbol: "x" })).rejects.toThrow(/No wired code_graph adapter/);
    await expect(router.docs({ library: "zod", topic: "x" })).rejects.toThrow(/No wired library_docs adapter/);
    await router.close();
  });
});

describe("openContextRouter rootDir", () => {
  it("resolves memory paths from an explicit content root when the manifest lives elsewhere", async () => {
    const manifest = defaultManifest({
      sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] }],
    });
    const project = await createTestProject({ manifest });
    const configDir = join(project.dir, "config");
    await mkdir(configDir, { recursive: true });
    const manifestPath = join(configDir, "context.index.yaml");
    await writeFile(manifestPath, stringify(manifest), "utf8");

    const router = await project.open("private", { manifestPath, rootDir: project.dir, webFetcher: null });
    const report = await router.sync();
    expect(report.indexedFiles).toBeGreaterThan(0);
    const hit = await router.search({ query: "reciprocal rank fusion" });
    expect(hit.hits[0]?.path).toBe("docs/adr/0001-storage.md");
    await router.close();
  });
});
