import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ContextRouter } from "../src/core/router.js";
import { createMcpServer } from "../src/mcp/app.js";
import {
  defaultSkillDir,
  getSkillResult,
  listSkillsResult,
  loadSkill,
  readSkillDirectory,
  SKILL_EXTENSION,
} from "../src/mcp/skills.js";
import { createTestProject } from "./helpers.js";

async function connect(router: ContextRouter): Promise<Client> {
  const server = createMcpServer(router);
  const client = new Client({ name: "skills-test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

const genericResult = z.record(z.string(), z.unknown());

describe("Agent Skill folder (progressive disclosure)", () => {
  it("loads SKILL.md plus references and scripts with a complete digest manifest", () => {
    const skill = loadSkill();
    expect(skill.dir.replace(/\\/g, "/")).toBe(defaultSkillDir().replace(/\\/g, "/"));
    expect(skill.name).toBe("context-without-pretext");
    expect(skill.entry.uri).toBe("skill://context-without-pretext/SKILL.md");
    expect(skill.entry.frontmatter.name).toBe("context-without-pretext");
    expect(String(skill.entry.frontmatter.description).length).toBeGreaterThan(80);
    expect(String(skill.entry.frontmatter.description).length).toBeLessThanOrEqual(1024);
    expect(skill.entry.frontmatter.license).toBe("MIT");

    const relPaths = skill.files.map((file) => file.relPath);
    expect(relPaths[0]).toBe("SKILL.md");
    expect(relPaths).toEqual(
      expect.arrayContaining([
        "references/tools.md",
        "references/manifest.md",
        "references/cli.md",
        "references/troubleshooting.md",
        "scripts/context.mjs",
      ]),
    );
    expect(skill.entry.resources).toHaveLength(skill.files.length);
    for (const file of skill.files) {
      expect(file.uri).toBe(`skill://context-without-pretext/${file.relPath}`);
      expect(file.size).toBe(Buffer.byteLength(file.content, "utf8"));
      const digest = createHash("sha256").update(Buffer.from(file.content, "utf8")).digest("hex");
      expect(file.digest).toBe(`sha256:${digest}`);
    }
    const entry = skill.entry.resources.find((r) => r.uri === skill.entry.uri);
    expect(entry).toBeDefined();
    expect(entry!.digest).toMatch(/^sha256:[0-9a-f]{64}$/);

    // SKILL.md is a lean index; details live in references.
    const skillMd = skill.filesByUri.get(skill.entry.uri)!.content;
    expect(skillMd.length).toBeLessThan(6000);
    for (const tool of ["context_search", "context_health", "context_sync", "context_init", "context_remember", "context_docs", "context_trace"]) {
      expect(skillMd).toContain(tool);
    }
    for (const ref of ["references/tools.md", "references/manifest.md", "references/cli.md", "references/troubleshooting.md"]) {
      expect(skillMd).toContain(ref);
    }
    expect(skillMd).not.toContain("context-router");

    expect(skill.directories.get("skill://context-without-pretext")?.map((c) => c.name)).toEqual(
      expect.arrayContaining(["SKILL.md", "references", "scripts"]),
    );
    expect(skill.directories.get("skill://context-without-pretext/references")?.map((c) => c.uri)).toContain(
      "skill://context-without-pretext/references/tools.md",
    );
    expect(readSkillDirectory([skill], "skill://context-without-pretext/references")?.resources.length).toBe(4);
    expect(readSkillDirectory([skill], "skill://context-without-pretext/missing")).toBeUndefined();
    expect(getSkillResult([skill], "skill://context-without-pretext/SKILL.md")?.skill.uri).toBe(skill.entry.uri);
    expect(getSkillResult([skill], "skill://other/SKILL.md")).toBeUndefined();
    expect(listSkillsResult([skill])).toMatchObject({ resultType: "complete", ttlMs: 300_000, cacheScope: "public" });
  });
});

describe("MCP resources, skills extension and prompts", () => {
  it("serves skill resources, context resources and the skills extension methods over MCP", async () => {
    const project = await createTestProject();
    const router = await project.open("private");
    const client = await connect(router);
    try {
      const capabilities = client.getServerCapabilities();
      expect(capabilities?.resources).toBeDefined();
      expect(capabilities?.prompts).toBeDefined();
      expect(capabilities?.tools).toBeDefined();
      expect(client.getInstructions()).toContain("skill://context-without-pretext/SKILL.md");

      const discover = await client.request(
        { method: "server/discover" } as never,
        z.object({
          protocolVersion: z.string(),
          capabilities: z.record(z.string(), z.unknown()),
          serverInfo: z.object({ name: z.string(), version: z.string() }),
          instructions: z.string().optional(),
        }),
      );
      expect(discover.protocolVersion).toBe("2026-07-28");
      expect(discover.serverInfo).toEqual({ name: "context-without-pretext", version: "0.1.0" });
      expect((discover.capabilities as any).resources).toBeDefined();
      expect((discover.capabilities as any).extensions[SKILL_EXTENSION]).toEqual({ directoryRead: true });
      expect((discover.capabilities as any).experimental[SKILL_EXTENSION]).toEqual({ directoryRead: true });

      const resources = (await client.listResources()).resources;
      const uris = resources.map((resource) => resource.uri);
      expect(uris).toEqual(
        expect.arrayContaining([
          "skill://context-without-pretext/SKILL.md",
          "skill://context-without-pretext/references/tools.md",
          "skill://context-without-pretext/scripts/context.mjs",
          "context://manifest",
          "context://health",
        ]),
      );
      const skillResource = resources.find((resource) => resource.uri === "skill://context-without-pretext/SKILL.md")!;
      expect(skillResource.name).toBe("context-without-pretext");
      expect(skillResource.mimeType).toBe("text/markdown");
      expect(skillResource.description).toContain("Ground answers");

      const skill = loadSkill();
      const read = await client.readResource({ uri: "skill://context-without-pretext/SKILL.md" });
      const content = read.contents[0] as { text?: string; uri?: string; mimeType?: string };
      expect(content.text).toBe(skill.filesByUri.get(skill.entry.uri)!.content);
      expect(content.mimeType).toBe("text/markdown");

      const manifest = await client.readResource({ uri: "context://manifest" });
      const manifestText = String((manifest.contents[0] as { text?: string }).text);
      expect(manifestText).toContain("project: router-tests");
      expect(manifestText).toContain("kind: memory");
      const health = await client.readResource({ uri: "context://health" });
      const healthJson = JSON.parse(String((health.contents[0] as { text?: string }).text));
      expect(healthJson.profile).toBe("private");
      expect(healthJson.project).toBe("router-tests");

      const list = await client.request(
        { method: "skills/list", params: { _meta: {} } } as never,
        z.object({
          resultType: z.literal("complete"),
          skills: z.array(
            z.object({
              uri: z.string(),
              frontmatter: z.object({ name: z.string(), description: z.string() }).passthrough(),
              resources: z.array(z.object({ uri: z.string(), digest: z.string(), size: z.number() })),
            }),
          ),
          ttlMs: z.number(),
          cacheScope: z.string(),
        }),
      );
      expect(list.resultType).toBe("complete");
      expect(list.ttlMs).toBe(300_000);
      expect(list.cacheScope).toBe("public");
      expect(list.skills).toHaveLength(1);
      expect(list.skills[0]!.uri).toBe(skill.entry.uri);
      expect(list.skills[0]!.resources.length).toBe(skill.files.length);

      const got = await client.request(
        { method: "skills/get", params: { uri: skill.entry.uri } } as never,
        z.object({ resultType: z.literal("complete"), skill: z.object({ uri: z.string() }), ttlMs: z.number(), cacheScope: z.string() }),
      );
      expect(got.skill.uri).toBe(skill.entry.uri);

      const dir = await client.request(
        { method: "resources/directory/read", params: { uri: "skill://context-without-pretext" } } as never,
        z.object({
          resultType: z.literal("complete"),
          resources: z.array(z.object({ uri: z.string(), name: z.string(), mimeType: z.string() })),
          ttlMs: z.number(),
          cacheScope: z.string(),
        }),
      );
      expect(dir.resultType).toBe("complete");
      expect(dir.resources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ uri: "skill://context-without-pretext/SKILL.md", mimeType: "text/markdown" }),
          expect.objectContaining({ uri: "skill://context-without-pretext/references", mimeType: "inode/directory" }),
          expect.objectContaining({ uri: "skill://context-without-pretext/scripts", mimeType: "inode/directory" }),
        ]),
      );

      await expect(
        client.request({ method: "skills/get", params: { uri: "skill://nope/SKILL.md" } } as never, genericResult),
      ).rejects.toMatchObject({ code: -32602 });
      await expect(
        client.request({ method: "resources/directory/read", params: { uri: "skill://nope" } } as never, genericResult),
      ).rejects.toMatchObject({ code: -32602 });
      await expect(client.readResource({ uri: "skill://nope/SKILL.md" })).rejects.toThrow();

      const prompts = (await client.listPrompts()).prompts.map((prompt) => prompt.name).sort();
      expect(prompts).toEqual(["context_brief", "remember_decision"]);
      const brief = await client.getPrompt({ name: "context_brief", arguments: { topic: "hybrid search" } });
      expect(brief.messages[0]).toMatchObject({ role: "user" });
      expect((brief.messages[0]!.content as { text?: string }).text).toContain("hybrid search");
      expect((brief.messages[0]!.content as { text?: string }).text).toContain("context_health");
      const remember = await client.getPrompt({ name: "remember_decision", arguments: { decision: "Use Turso" } });
      expect((remember.messages[0]!.content as { text?: string }).text).toContain("context_remember");
    } finally {
      await client.close();
      await router.close();
    }
  });

  it("filters context://manifest in the public profile and omits private write tools/prompts are still present", async () => {
    const project = await createTestProject();
    const router = await project.open("public");
    const client = await connect(router);
    try {
      const manifest = await client.readResource({ uri: "context://manifest" });
      const manifestText = String((manifest.contents[0] as { text?: string }).text);
      expect(manifestText).not.toContain("kind: memory");
      expect(manifestText).not.toContain("kind: code_graph");
      expect(manifestText).toContain("kind: web");
      expect(manifestText).toContain("visibility: public");

      const health = await client.readResource({ uri: "context://health" });
      const healthJson = JSON.parse(String((health.contents[0] as { text?: string }).text));
      expect(healthJson.profile).toBe("public");
      expect(healthJson.declared.map((source: { id: string }) => source.id)).toEqual(["libs", "web"]);

      const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
      expect(tools).toEqual(["context_docs", "context_health", "context_search", "context_sync"]);
      // Skill resources are public instructions and remain readable in both profiles.
      const skill = await client.readResource({ uri: "skill://context-without-pretext/SKILL.md" });
      expect(String((skill.contents[0] as { text?: string }).text)).toContain("# Context Without Pretext");
    } finally {
      await client.close();
      await router.close();
    }
  });
});
