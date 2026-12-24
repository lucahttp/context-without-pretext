import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import type { ContextRouter } from "../src/core/router.js";
import { createMcpServer } from "../src/mcp/app.js";
import { createTestProject, FakeCodeGraph, FakeLibraryDocs } from "./helpers.js";

async function connect(router: ContextRouter): Promise<Client> {
  const server = createMcpServer(router);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function payload(result: unknown): any {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  const text = content.find((item) => item.type === "text")?.text;
  return JSON.parse(text ?? "null");
}

function text(result: unknown): string {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  return content.find((item) => item.type === "text")?.text ?? "";
}

describe("MCP surface", () => {
  it("private profile exposes search, health, sync, remember and both adapters", async () => {
    const project = await createTestProject();
    const codeGraph = new FakeCodeGraph();
    const libraryDocs = new FakeLibraryDocs();
    const router = await project.open("private", { codeGraph, libraryDocs });
    const client = await connect(router);

    expect(client.getServerVersion()?.name).toBe("context-without-pretext");
    expect(client.getInstructions()).toContain("context_health");
    expect(client.getInstructions()).toContain("context_search");
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(tools).toEqual([
      "context_docs",
      "context_health",
      "context_remember",
      "context_search",
      "context_sync",
      "context_trace",
    ]);

    const sync = payload(await client.callTool({ name: "context_sync", arguments: {} }));
    expect(sync.indexedFiles).toBe(6);

    const search = payload(
      await client.callTool({
        name: "context_search",
        arguments: { query: "Firecrawl Local port", scope: "web", budget_tokens: 500 },
      }),
    );
    expect(search.hits.length).toBeGreaterThan(0);
    expect(search.hits[0].path).toBe("https://example.test/guide");

    const health = payload(await client.callTool({ name: "context_health", arguments: {} }));
    expect(health.manifestSynced).toBe(true);
    expect(health.profile).toBe("private");

    const trace = payload(
      await client.callTool({
        name: "context_trace",
        arguments: { symbol: "rrfFuse", direction: "inbound", depth: 2 },
      }),
    );
    expect(trace).toMatchObject({
      adapter: "codebase-memory-mcp",
      project: "router-tests",
      symbol: "rrfFuse",
      direction: "inbound",
      depth: 2,
    });
    expect(trace.result).toMatchObject({ function: "rrfFuse", callers: [{ name: "search", hop: 1 }] });
    expect(codeGraph.calls).toEqual([{ project: "router-tests", symbol: "rrfFuse", direction: "inbound", depth: 2 }]);

    const docs = payload(
      await client.callTool({
        name: "context_docs",
        arguments: { library: "zod", topic: "coerce string", limit: 1, budget_tokens: 500 },
      }),
    );
    expect(docs).toMatchObject({ adapter: "neuledge-context", library: "zod@4.6.7", version: "4.6.7" });
    expect(docs.results).toHaveLength(1);
    expect(docs.results[0].source).toBe("packages/docs/content/v4/changelog.mdx");

    const denied = await client.callTool({
      name: "context_docs",
      arguments: { library: "react", topic: "hooks" },
    });
    expect((denied as { isError?: boolean }).isError).toBe(true);
    expect(text(denied)).toMatch(/not declared/);

    const badDepth = await client.callTool({
      name: "context_trace",
      arguments: { symbol: "rrfFuse", depth: 99 },
    });
    expect((badDepth as { isError?: boolean }).isError || /error|invalid/i.test(text(badDepth))).toBe(true);

    await client.close();
    await router.close();
  });

  it("public profile exposes public docs but hides remember and the private code graph", async () => {
    const project = await createTestProject();
    const owner = await project.open("private");
    await owner.sync();
    await owner.close();

    const libraryDocs = new FakeLibraryDocs();
    const router = await project.open("public", { libraryDocs, codeGraph: new FakeCodeGraph() });
    const client = await connect(router);
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(tools).toEqual(["context_docs", "context_health", "context_search", "context_sync"]);

    const canary = payload(
      await client.callTool({ name: "context_search", arguments: { query: "zebra canary 9137" } }),
    );
    expect(canary.hits).toEqual([]);

    const docs = payload(
      await client.callTool({ name: "context_docs", arguments: { library: "zod", topic: "coerce" } }),
    );
    expect(docs.results.length).toBeGreaterThan(0);

    const health = payload(await client.callTool({ name: "context_health", arguments: {} }));
    expect(health.declared.map((source: { id: string }) => source.id)).toEqual(["libs", "web"]);

    await client.close();
    await router.close();
  });
});
