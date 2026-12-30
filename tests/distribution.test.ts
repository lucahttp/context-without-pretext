import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { HashEmbedder } from "../src/adapters/embedders.js";
import { openContextRouter } from "../src/compose.js";
import { loadManifest, manifestHash, parseManifest } from "../src/core/manifest.js";
import type { ContextRouter } from "../src/core/router.js";
import { STARTER_MANIFEST_YAML, starterManifest, starterManifestHash, writeStarterManifest } from "../src/core/starter.js";
import { createMcpServer } from "../src/mcp/app.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "context-without-pretext-dist-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

async function readJson(relPath: string): Promise<any> {
  return JSON.parse(await readFile(join(repoRoot, relPath), "utf8"));
}

async function connect(router: ContextRouter): Promise<Client> {
  const server = createMcpServer(router);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function payload(result: unknown): any {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  return JSON.parse(content.find((item) => item.type === "text")?.text ?? "null");
}

async function openStarter(cwd: string, profile: "private" | "public" = "private"): Promise<ContextRouter> {
  const previous = process.cwd();
  process.chdir(cwd);
  try {
    return await openContextRouter({
      dbPath: join(cwd, ".context", "index.db"),
      profile,
      embedder: new HashEmbedder("hash-test", 384),
      webFetcher: null,
    });
  } finally {
    process.chdir(previous);
  }
}

describe("starter manifest", () => {
  it("parses, is deterministic and matches the YAML written by init", async () => {
    const manifest = starterManifest();
    expect(manifest.project).toBe("my-project");
    expect(manifest.sources.map((source) => `${source.kind}:${source.visibility}`)).toEqual(["code:private", "memory:private"]);
    expect(manifestHash(parseManifest(parse(STARTER_MANIFEST_YAML)))).toBe(starterManifestHash());
    expect(starterManifestHash()).toBe(starterManifestHash());

    const dir = await tempDir();
    const target = join(dir, "nested", "context.index.yaml");
    expect(await writeStarterManifest(target)).toEqual({ written: true, path: target });
    expect(await readFile(target, "utf8")).toBe(STARTER_MANIFEST_YAML);

    await writeFile(target, "# custom\n", "utf8");
    expect(await writeStarterManifest(target)).toEqual({ written: false, path: target });
    expect(await readFile(target, "utf8")).toBe("# custom\n");
    expect(await writeStarterManifest(target, { force: true })).toEqual({ written: true, path: target });
    expect(await readFile(target, "utf8")).toBe(STARTER_MANIFEST_YAML);
  });

  it("uses the starter in memory when the default manifest is missing, inits it and indexes the starter sources", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "src"), { recursive: true });
    await mkdir(join(dir, "docs"), { recursive: true });
    await writeFile(join(dir, "README.md"), "# Demo\n\nWe chose local-first indexing with a committed manifest.\n", "utf8");
    await writeFile(join(dir, "notes.md"), "# Loose notes\n\nTurkish test fixture.\n", "utf8");
    await writeFile(join(dir, "src", "greet.ts"), "export function greet(name: string): string {\n  return `hello ${name}`;\n}\n", "utf8");
    await writeFile(join(dir, "docs", "decision.md"), "# Decision\n\nNotes live in markdown and are indexed as private memory.\n", "utf8");

    const router = await openStarter(dir);
    const client = await connect(router);
    try {
      const health = payload(await client.callTool({ name: "context_health", arguments: {} }));
      expect(health.manifestSource).toBe("starter");
      expect(health.manifestSynced).toBe(false);
      expect(health.project).toBe("my-project");
      expect(health.declared.map((source: { kind: string }) => source.kind)).toEqual(["code", "memory"]);

      const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
      expect(tools).toEqual(["context_health", "context_init", "context_remember", "context_search", "context_sync"]);

      const sync = payload(await client.callTool({ name: "context_sync", arguments: {} }));
      expect(sync.indexedFiles).toBe(4); // README.md, notes.md, docs/decision.md, src/greet.ts
      const search = payload(
        await client.callTool({ name: "context_search", arguments: { query: "local-first indexing", scope: "memory" } }),
      );
      expect(search.hits.length).toBeGreaterThan(0);
      expect(search.hits[0].path).toBe("README.md");
      const code = payload(
        await client.callTool({ name: "context_search", arguments: { query: "greet function returns hello name", scope: "code" } }),
      );
      expect(code.hits.some((hit: { path: string; title: string }) => hit.path === "src/greet.ts" && hit.title === "greet")).toBe(true);

      const init = payload(await client.callTool({ name: "context_init", arguments: {} }));
      expect(init).toEqual({ written: true, path: join(dir, "context.index.yaml"), manifestSource: "file" });
      expect(existsSync(join(dir, "context.index.yaml"))).toBe(true);
      expect(payload(await client.callTool({ name: "context_health", arguments: {} })).manifestSource).toBe("file");
      // Second init call is a no-op and never overwrites.
      expect(payload(await client.callTool({ name: "context_init", arguments: {} })).written).toBe(false);
    } finally {
      await client.close();
      await router.close();
    }
  });

  it("keeps the public starter surface read-only and rejects explicit missing manifests", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "README.md"), "# Public starter\n", "utf8");
    const router = await openStarter(dir, "public");
    const client = await connect(router);
    try {
      const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
      expect(tools).toEqual(["context_health", "context_search", "context_sync"]);
      const health = payload(await client.callTool({ name: "context_health", arguments: {} }));
      expect(health.manifestSource).toBe("starter");
      expect(health.declared).toEqual([]);
    } finally {
      await client.close();
      await router.close();
    }

    const previous = process.cwd();
    process.chdir(dir);
    try {
      await expect(
        openContextRouter({
          manifestPath: "does-not-exist.yaml",
          dbPath: join(dir, ".context", "index.db"),
          embedder: new HashEmbedder("hash-test", 384),
          webFetcher: null,
        }),
      ).rejects.toThrow(/Cannot read manifest/);
    } finally {
      process.chdir(previous);
    }
  });
});

describe("distribution: skill and client packaging", () => {
  it("ships one progressive-disclosure skill folder that Claude plugin, Copilot and OpenCode all discover", async () => {
    const skillDir = join(repoRoot, ".claude/skills/context-without-pretext");
    const canonicalPath = join(skillDir, "SKILL.md");
    const canonical = await readFile(canonicalPath, "utf8");
    // One source of truth: no duplicate copies under skills/ or .github/skills/.
    expect(existsSync(join(repoRoot, "skills"))).toBe(false);
    expect(existsSync(join(repoRoot, ".github/skills"))).toBe(false);

    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(canonical);
    expect(match, "SKILL.md starts with YAML frontmatter").not.toBeNull();
    const frontmatter = parse(match![1]!);
    expect(frontmatter.name).toBe("context-without-pretext");
    expect(frontmatter.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(frontmatter.name.length).toBeLessThanOrEqual(64);
    expect(typeof frontmatter.description).toBe("string");
    expect(frontmatter.description.length).toBeGreaterThan(40);
    expect(frontmatter.description.length).toBeLessThanOrEqual(1024);
    expect(frontmatter.license).toBe("MIT");
    expect(canonical).not.toContain("context-router");
    // Level 1/2 stays lean; level 3 lives in references/ and scripts/.
    expect(canonical.length).toBeLessThan(6000);
    const references = ["tools.md", "manifest.md", "cli.md", "troubleshooting.md"];
    for (const ref of references) {
      const refPath = join(skillDir, "references", ref);
      expect(existsSync(refPath), ref).toBe(true);
      expect(canonical).toContain(`references/${ref}`);
    }
    expect(existsSync(join(skillDir, "scripts", "context.mjs"))).toBe(true);
    const allSkillText = [canonical, ...(await Promise.all(references.map((ref) => readFile(join(skillDir, "references", ref), "utf8"))))].join("\n");
    expect(allSkillText).not.toContain("context-router");
    // The skill documents every MCP tool that exists, including the starter-only init tool.
    for (const tool of ["context_search", "context_health", "context_sync", "context_init", "context_remember", "context_docs", "context_trace"]) {
      expect(canonical).toContain(tool);
    }
    // Resources/skills-extension methods and prompts are documented too.
    for (const surface of ["skills/list", "skills/get", "resources/directory/read", "context_brief", "remember_decision"]) {
      expect(allSkillText).toContain(surface);
    }
  });

  it("ships a valid Claude Code plugin and marketplace", async () => {
    const plugin = await readJson(".claude-plugin/plugin.json");
    const marketplace = await readJson(".claude-plugin/marketplace.json");
    const pkg = await readJson("package.json");

    expect(plugin.name).toBe("context-without-pretext");
    expect(plugin.displayName).toBe("Context Without Pretext");
    expect(plugin.version).toBe(pkg.version);
    expect(plugin.license).toBe("MIT");
    expect(plugin.repository).toBe("https://github.com/lucahttp/context-without-pretext");
    expect(plugin.mcpServers["context-without-pretext"]).toEqual({
      command: "node",
      args: ["${CLAUDE_PLUGIN_ROOT}/scripts/mcp-server.mjs"],
    });
    expect(existsSync(join(repoRoot, "scripts", "mcp-server.mjs"))).toBe(true);
    expect(plugin.skills).toEqual(["./.claude/skills"]);
    expect(existsSync(join(repoRoot, ".claude", "skills", "context-without-pretext", "SKILL.md"))).toBe(true);

    expect(marketplace.name).toBe("context-without-pretext");
    expect(marketplace.owner).toEqual({ name: "lucahttp" });
    expect(marketplace.metadata.version).toBe(pkg.version);
    expect(marketplace.plugins).toEqual([
      expect.objectContaining({
        name: "context-without-pretext",
        source: "./",
        category: "development",
      }),
    ]);
  });

  it("ships Copilot, VS Code and OpenCode client configs that point at the wrapper", async () => {
    const vscode = await readJson(".vscode/mcp.json");
    const server = vscode.servers["context-without-pretext"];
    expect(server.type).toBe("stdio");
    expect(server.command).toBe("node");
    expect(server.args).toEqual(["${workspaceFolder}/scripts/mcp-server.mjs"]);
    expect(server.env.CONTEXT_PROFILE).toBe("private");

    const copilot = await readJson(".github/mcp.json");
    expect(copilot.mcpServers["context-without-pretext"]).toEqual({
      type: "local",
      command: "node",
      args: ["scripts/mcp-server.mjs"],
      tools: ["*"],
    });

    const opencode = await readJson("opencode.json");
    expect(opencode.$schema).toBe("https://opencode.ai/config.json");
    expect(Object.keys(opencode.mcp.servers)).toEqual(["context-without-pretext"]);
    expect(opencode.mcp.servers["context-without-pretext"].type).toBe("local");
    expect(opencode.mcp.servers["context-without-pretext"].command).toEqual(["node", "scripts/mcp-server.mjs"]);
    expect(opencode.skills).toBeUndefined();
  });

  it("ships a default manifest with only always-working sources (adapters are opt-in)", async () => {
    const loaded = await loadManifest(join(repoRoot, "context.index.yaml"));
    expect(loaded.manifest.sources.map((source) => source.kind)).toEqual(["code", "memory", "web"]);
    expect(loaded.manifest.sources.some((source) => source.kind === "code_graph" || source.kind === "library_docs")).toBe(false);
    const yaml = await readFile(join(repoRoot, "context.index.yaml"), "utf8");
    expect(yaml).toContain("# - id: code-graph");
    expect(yaml).toContain("# - id: library-docs");
  });

  it("keeps the README short and links the deep-dive docs", async () => {
    const readme = await readFile(join(repoRoot, "README.md"), "utf8");
    expect(readme).toContain("# Context Without Pretext");
    expect(readme.split(/\r?\n/).length).toBeLessThanOrEqual(180);
    for (const doc of [
      "docs/architecture.md",
      "docs/reference.md",
      "docs/comparisons.md",
      "docs/okf-lifecycle.md",
      "docs/idea-graph.md",
      "docs/mcp-skills.md",
      "docs/filesystem.md",
      "docs/code-mode.md",
      "AGENTS.md",
      "LICENSE",
    ]) {
      expect(readme, `README links ${doc}`).toContain(`(${doc})`);
      expect(existsSync(join(repoRoot, doc)), doc).toBe(true);
    }
    expect(readme).toContain("/plugin install context-without-pretext --marketplace lucahttp/context-without-pretext");
    expect(readme).toContain("npm link");
    expect(readme).toContain("context-without-pretext setup vscode");
    expect(readme).toContain("context-without-pretext setup copilot");
    expect(readme).toContain("context-without-pretext setup opencode");
    expect(readme).toContain("node scripts/cli.mjs");
    expect(readme).toContain("copilot mcp add context-without-pretext");
    expect(readme).not.toContain("context-router");
    expect(readme).not.toContain("router.db");
    for (const heading of ["## Quick start", "## Install", "## Tools", "## How it works", "## Comparisons and evaluation"]) {
      expect(readme).toContain(heading);
    }
  });

  it("ships the wrapper scripts, MIT license and package/release metadata", async () => {
    const pkg = await readJson("package.json");
    expect(pkg.name).toBe("context-without-pretext");
    expect(pkg.license).toBe("MIT");
    expect(pkg.repository.url).toBe("git+https://github.com/lucahttp/context-without-pretext.git");
    expect(pkg.bin).toEqual({ "context-without-pretext": "scripts/cli.mjs" });
    expect(pkg.private).toBeUndefined();
    expect(pkg.mcpName).toBe("io.github.lucahttp/context-without-pretext");
    expect(pkg.files).toEqual(expect.arrayContaining(["dist", "scripts", ".claude", "docs"]));
    expect(pkg.scripts.prepack).toBe("npm run build");
    expect(pkg.scripts["eval:offline"]).toContain("eval.offline.index.yaml");
    const server = await readJson("server.json");
    expect(server.name).toBe(pkg.mcpName);
    expect(server.version).toBe(pkg.version);
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.packages).toEqual([
      expect.objectContaining({
        registryType: "npm",
        identifier: "context-without-pretext",
        version: pkg.version,
        transport: { type: "stdio" },
      }),
    ]);
    expect(server.repository).toEqual({
      url: "https://github.com/lucahttp/context-without-pretext",
      source: "github",
    });
    const ci = await readFile(join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toContain("npm run eval:offline");
    expect(existsSync(join(repoRoot, ".github", "workflows", "release.yml"))).toBe(true);

    for (const script of ["scripts/ensure-build.mjs", "scripts/mcp-server.mjs", "scripts/cli.mjs"]) {
      expect(existsSync(join(repoRoot, script)), script).toBe(true);
    }
    const mcpWrapper = await readFile(join(repoRoot, "scripts", "mcp-server.mjs"), "utf8");
    expect(mcpWrapper).toContain("../dist/mcp/server.js");
    expect(mcpWrapper).not.toContain("../src/");
    const cliWrapper = await readFile(join(repoRoot, "scripts", "cli.mjs"), "utf8");
    expect(cliWrapper).toContain("../dist/cli/index.js");
    expect(cliWrapper).not.toContain("../src/");

    const license = await readFile(join(repoRoot, "LICENSE"), "utf8");
    expect(license).toMatch(/^MIT License\r?\n/);
    expect(license).toContain("Copyright (c) 2026 lucahttp");
  });
});
