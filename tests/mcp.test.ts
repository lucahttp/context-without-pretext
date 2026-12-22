import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp/app.js";
import type { ContextRouter } from "../src/core/router.js";
import { createTestProject } from "./helpers.js";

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

describe("MCP surface", () => {
  it("private profile exposes search, health, sync and remember", async () => {
    const project = await createTestProject();
    const router = await project.open("private");
    const client = await connect(router);

    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(tools).toEqual(["context_health", "context_remember", "context_search", "context_sync"]);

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

    await client.close();
    await router.close();
  });

  it("public profile hides remember and never returns private chunks", async () => {
    const project = await createTestProject();
    const owner = await project.open("private");
    await owner.sync();
    await owner.close();

    const router = await project.open("public");
    const client = await connect(router);
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(tools).toEqual(["context_health", "context_search", "context_sync"]);

    const canary = payload(
      await client.callTool({ name: "context_search", arguments: { query: "zebra canary 9137" } }),
    );
    expect(canary.hits).toEqual([]);

    const health = payload(await client.callTool({ name: "context_health", arguments: {} }));
    expect(health.declared.map((source: { id: string }) => source.id)).toEqual(["web"]);

    await client.close();
    await router.close();
  });
});
