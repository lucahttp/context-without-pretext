import { existsSync, readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ErrorCode, McpError, type ServerCapabilities } from "@modelcontextprotocol/sdk/types.js";
import { stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import { openContextRouter, type OpenRouterOptions } from "../compose.js";
import type { ContextRouter } from "../core/router.js";
import { errorMessage, type Profile } from "../core/types.js";
import {
  getSkillResult,
  listSkillsResult,
  loadSkill,
  readSkillDirectory,
  SKILL_EXTENSION,
  skillResourceMeta,
  type LoadedSkill,
} from "./skills.js";

export interface StartMcpOptions extends OpenRouterOptions {
  profile?: Profile;
}

function textResult(payload: unknown, isError = false) {
  return {
    ...(isError ? { isError: true } : {}),
    content: [{ type: "text" as const, text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2) }],
  };
}

const SERVER_INSTRUCTIONS =
  "Local-first context router. Call context_health first. Prefer context_search before reading many files and cite hits by path and title. Call context_sync when results say the index is stale or empty. In the private profile, context_remember saves durable decisions as OKF notes; the public profile is read-only and only sees public sources. Use context_docs and context_trace when they are registered. The bundled skill is served as skill://context-without-pretext/SKILL.md (skills/list, skills/get, resources/read); context://manifest and context://health are resources, and the prompts context_brief and remember_decision are available.";

const SERVER_NAME = "context-without-pretext";
const SERVER_VERSION = "0.1.0";

const DiscoverRequestSchema = z.object({
  method: z.literal("server/discover"),
  params: z.record(z.string(), z.unknown()).optional(),
});
const SkillsListRequestSchema = z.object({
  method: z.literal("skills/list"),
  params: z.record(z.string(), z.unknown()).optional(),
});
const SkillsGetRequestSchema = z.object({
  method: z.literal("skills/get"),
  params: z.record(z.string(), z.unknown()).optional(),
});
const ReadResourceDirectoryRequestSchema = z.object({
  method: z.literal("resources/directory/read"),
  params: z.record(z.string(), z.unknown()).optional(),
});

function manifestResourceText(router: ContextRouter): string {
  if (router.profile === "private" && existsSync(router.manifestPath)) {
    return readFileSync(router.manifestPath, "utf8");
  }
  const manifest =
    router.profile === "public"
      ? { ...router.manifest, sources: router.manifest.sources.filter((source) => source.visibility === "public") }
      : router.manifest;
  return stringifyYaml(manifest);
}

/** Build the MCP server around an already-open router. Tool surface is intentionally small. */
export function createMcpServer(router: ContextRouter): McpServer {
  const server = new McpServer(
    { name: "context-without-pretext", version: "0.1.0" },
    { instructions: SERVER_INSTRUCTIONS },
  );

  server.registerTool(
    "context_search",
    {
      title: "Search local context",
      description:
        "Hybrid BM25 + vector search over the local context index (notes, cached web docs). Returns cited chunks within a token budget. The active profile (public or private) is enforced by the server.",
      inputSchema: {
        query: z.string().describe("What to look for"),
        scope: z
          .enum(["auto", "memory", "web", "code", "public_code"])
          .optional()
          .describe("Restrict to one indexed source kind; default auto (all indexed kinds)"),
        limit: z.number().int().min(1).max(25).optional().describe("Maximum number of hits (default 8)"),
        budget_tokens: z
          .number()
          .int()
          .min(64)
          .max(20000)
          .optional()
          .describe("Token budget for returned chunk text (default 2000)"),
        include_deprecated: z
          .boolean()
          .optional()
          .describe("Include OKF concepts whose status is deprecated or unknown (default false)"),
      },
    },
    async (args) => {
      try {
        const result = await router.search({
          query: args.query,
          ...(args.scope ? { scope: args.scope } : {}),
          ...(args.limit ? { limit: args.limit } : {}),
          ...(args.budget_tokens ? { budgetTokens: args.budget_tokens } : {}),
          ...(args.include_deprecated ? { includeDeprecated: true } : {}),
        });
        return textResult(result);
      } catch (err) {
        return textResult(`context_search failed: ${errorMessage(err)}`, true);
      }
    },
  );

  server.registerTool(
    "context_health",
    {
      title: "Context index health",
      description:
        "Report what is indexed, from which manifest, with which embedding recipe, and what is pending or stale. Cheap; safe to call before searching.",
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(await router.health());
      } catch (err) {
        return textResult(`context_health failed: ${errorMessage(err)}`, true);
      }
    },
  );

  server.registerTool(
    "context_sync",
    {
      title: "Sync context index",
      description:
        "Rebuild or refresh the derived local index from the committed manifest (incremental, idempotent). Remote sources that fail are reported as pending, not fatal.",
      inputSchema: {},
    },
    async () => {
      try {
        return textResult(await router.sync());
      } catch (err) {
        return textResult(`context_sync failed: ${errorMessage(err)}`, true);
      }
    },
  );

  if (router.hasAdapter("code_graph")) {
    server.registerTool(
      "context_trace",
      {
        title: "Trace code paths",
        description:
          "Callers, callees or both for a code symbol via the configured code graph adapter (codebase-memory-mcp). Read-only; the graph is built by the adapter, not by this index. Pass the exact code symbol name (for example `search`), not an MCP tool name like `context_search`; search code first if unsure.",
        inputSchema: {
          symbol: z
            .string()
            .min(1)
            .describe("Exact function, method or symbol name as indexed by the code graph (for example `search`), not an MCP tool name"),
          direction: z
            .enum(["inbound", "outbound", "both"])
            .optional()
            .describe("inbound = callers, outbound = callees, both (default)"),
          depth: z.number().int().min(1).max(15).optional().describe("Traversal depth (default 3)"),
        },
      },
      async (args) => {
        try {
          return textResult(
            await router.trace({
              symbol: args.symbol,
              ...(args.direction ? { direction: args.direction } : {}),
              ...(args.depth ? { depth: args.depth } : {}),
            }),
          );
        } catch (err) {
          return textResult(`context_trace failed: ${errorMessage(err)}`, true);
        }
      },
    );
  }

  if (router.hasAdapter("library_docs")) {
    server.registerTool(
      "context_docs",
      {
        title: "Library documentation",
        description:
          "Query versioned library documentation through the configured library docs adapter (neuledge/context). Only libraries declared in the manifest allow-list are allowed, and their docs must be installed first with `context install npm/<library>`. Returns sections with source paths and a token budget.",
        inputSchema: {
          library: z.string().min(1).describe("Library name, e.g. zod"),
          topic: z.string().min(1).describe("Topic or keywords, e.g. coerce string"),
          version: z.string().min(1).optional().describe("Optional exact installed version"),
          limit: z.number().int().min(1).max(10).optional().describe("Maximum sections (default 3)"),
          budget_tokens: z.number().int().min(64).max(20000).optional().describe("Token budget (default 2000)"),
        },
      },
      async (args) => {
        try {
          return textResult(
            await router.docs({
              library: args.library,
              topic: args.topic,
              ...(args.version ? { version: args.version } : {}),
              ...(args.limit ? { limit: args.limit } : {}),
              ...(args.budget_tokens ? { budgetTokens: args.budget_tokens } : {}),
            }),
          );
        } catch (err) {
          return textResult(`context_docs failed: ${errorMessage(err)}`, true);
        }
      },
    );
  }

  // Write tools do not exist in the public profile.
  if (router.profile === "private") {
    if (router.manifestSource === "starter") {
      server.registerTool(
        "context_init",
        {
          title: "Write starter manifest",
          description:
            "Write the built-in starter context.index.yaml to the project root so the user can customize and commit it. Only registered while no manifest file exists. Does not overwrite anything.",
          inputSchema: {},
        },
        async () => {
          try {
            return textResult(await router.initManifest());
          } catch (err) {
            return textResult(`context_init failed: ${errorMessage(err)}`, true);
          }
        },
      );
    }
    server.registerTool(
      "context_remember",
      {
        title: "Remember a private note",
        description:
          "Write a private markdown note to context/notes/ and index it. Use for decisions, glossary terms and lessons worth keeping.",
        inputSchema: {
          title: z.string().min(1).max(160),
          content: z.string().min(1),
          description: z.string().max(300).optional().describe("One-line OKF summary; derived from content when omitted"),
          tags: z.array(z.string().min(1)).max(12).optional(),
        },
      },
      async (args) => {
        try {
          return textResult(
            await router.remember({
              title: args.title,
              content: args.content,
              ...(args.description ? { description: args.description } : {}),
              ...(args.tags ? { tags: args.tags } : {}),
            }),
          );
        } catch (err) {
          return textResult(`context_remember failed: ${errorMessage(err)}`, true);
        }
      },
    );
  }

  const skill: LoadedSkill = loadSkill();

  // Agent Skills, served over the MCP Resources primitive (MCP Skills extension).
  for (const file of skill.files) {
    const meta = skillResourceMeta(skill, file);
    server.registerResource(
      meta.name,
      file.uri,
      { description: meta.description, mimeType: meta.mimeType },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: file.mimeType, text: file.content }],
      }),
    );
  }

  // Context resources: manifest intent and live health snapshot, filtered by profile.
  server.registerResource(
    "context://manifest",
    "context://manifest",
    {
      title: "Context manifest",
      description: "Committed context.index.yaml intent (private sources filtered out in the public profile).",
      mimeType: "application/yaml",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/yaml", text: manifestResourceText(router) }],
    }),
  );
  server.registerResource(
    "context://health",
    "context://health",
    {
      title: "Context health",
      description: "Same JSON snapshot as the context_health tool for the active profile.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(await router.health(), null, 2) }],
    }),
  );

  // MCP Skills extension methods + forward-compatible server/discover (base protocol 2026-07-28).
  // The SDK negotiates up to 2025-11-25; these handlers are additive and use the Resources primitive.
  const skills: LoadedSkill[] = [skill];
  const rawServer = server.server as unknown as {
    getCapabilities(): Record<string, unknown>;
    setRequestHandler(schema: unknown, handler: (request: { params?: { uri?: unknown } }) => Promise<unknown>): void;
  };
  rawServer.setRequestHandler(DiscoverRequestSchema, async () => ({
    protocolVersion: "2026-07-28",
    capabilities: rawServer.getCapabilities(),
    serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
    instructions: SERVER_INSTRUCTIONS,
  }));
  rawServer.setRequestHandler(SkillsListRequestSchema, async () => listSkillsResult(skills));
  rawServer.setRequestHandler(SkillsGetRequestSchema, async (request) => {
    const uri = typeof request?.params?.uri === "string" ? request.params.uri : "";
    const result = getSkillResult(skills, uri);
    if (!result) throw new McpError(ErrorCode.InvalidParams, `No skill is served at ${uri || "(missing uri)"}`);
    return result;
  });
  rawServer.setRequestHandler(ReadResourceDirectoryRequestSchema, async (request) => {
    const uri = typeof request?.params?.uri === "string" ? request.params.uri : "";
    const result = readSkillDirectory(skills, uri);
    if (!result) throw new McpError(ErrorCode.InvalidParams, `${uri || "(missing uri)"} is not a directory resource`);
    return result;
  });

  // Prompts: small workflow starters that point at the tools and resources.
  server.registerPrompt(
    "context_brief",
    {
      title: "Build a cited context brief",
      description: "Ground a topic in this project's docs, notes and sources with a short, cited brief.",
      argsSchema: { topic: z.string().min(1).describe("Topic or question to brief") },
    },
    async ({ topic }) => ({
      description: `Cited context brief about: ${topic}`,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Build a cited context brief about: ${topic}\n\n` +
              "1. Call context_health first and note the profile, indexed sources and any stale or pending ones.\n" +
              "2. Search with context_search (choose scope when useful) using a modest budget_tokens; search again with a different query if needed.\n" +
              "3. Answer with facts cited as `path > title`, list decisions and gaps, and never invent citations.",
          },
        },
      ],
    }),
  );
  server.registerPrompt(
    "remember_decision",
    {
      title: "Remember a decision",
      description: "Save a durable decision, definition or lesson as a private OKF note.",
      argsSchema: { decision: z.string().min(1).describe("Decision or lesson to remember") },
    },
    async ({ decision }) => ({
      description: "Record a durable decision in private memory",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              `Record this durable decision in private memory with context_remember: ${decision}\n\n` +
              "Use a short title, the rationale and alternatives in content, and 1-5 tags. One note per decision. Never store secrets or personal data. If the tool is unavailable, say the profile is public/read-only.",
          },
        },
      ],
    }),
  );

  // Advertise the skills extension in initialize capabilities (and experimental, readable by older SDKs).
  server.server.registerCapabilities({
    experimental: { [SKILL_EXTENSION]: { directoryRead: true } },
    extensions: { [SKILL_EXTENSION]: { directoryRead: true } },
  } as unknown as ServerCapabilities);

  return server;
}

/**
 * First-run bootstrap for the "clone and open the MCP" flow: if the derived index is missing or
 * stale relative to the manifest, rebuild it. Returns the sync report, or null when already fresh.
 */
export async function ensureIndexSynced(router: ContextRouter): Promise<Awaited<ReturnType<ContextRouter["sync"]>> | null> {
  const health = await router.health();
  if (health.manifestSynced && health.counts.files > 0) return null;
  return await router.sync();
}

/** Open the router from env/config and serve MCP over stdio. Logs go to stderr only. */
export async function startMcpServer(options: StartMcpOptions = {}): Promise<void> {
  const profile: Profile =
    options.profile ?? (process.env.CONTEXT_PROFILE === "public" ? "public" : "private");
  const router = await openContextRouter({
    ...(options.manifestPath ?? process.env.CONTEXT_MANIFEST
      ? { manifestPath: options.manifestPath ?? process.env.CONTEXT_MANIFEST }
      : {}),
    ...(options.dbPath ?? process.env.CONTEXT_DB ? { dbPath: options.dbPath ?? process.env.CONTEXT_DB } : {}),
    profile,
    ...(options.webFetcher !== undefined ? { webFetcher: options.webFetcher } : {}),
    ...(options.embedder ? { embedder: options.embedder } : {}),
  });
  const server = createMcpServer(router);
  await server.connect(new StdioServerTransport());
  console.error(`[context-without-pretext] MCP ready (profile=${router.profile}, db=${router.dbPath})`);
  const autoSync = process.env.CONTEXT_AUTO_SYNC !== "off" && process.env.CONTEXT_AUTO_SYNC !== "0";
  if (autoSync) {
    // Detached: initialize and early tool calls are never blocked by a rebuild.
    void ensureIndexSynced(router)
      .then((report) => {
        if (report) {
          console.error(
            `[context-without-pretext] background sync done: files=+${report.indexedFiles} chunks=+${report.indexedChunks} pending=${report.pending.length}`,
          );
        }
      })
      .catch((err) => console.error(`[context-without-pretext] background sync failed: ${errorMessage(err)}`));
  }
}
