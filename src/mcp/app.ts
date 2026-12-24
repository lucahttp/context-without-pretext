import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { openContextRouter, type OpenRouterOptions } from "../compose.js";
import type { ContextRouter } from "../core/router.js";
import { errorMessage, type Profile } from "../core/types.js";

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
  "Local-first context router. Call context_health first. Prefer context_search before reading many files and cite hits by path and title. Call context_sync when results say the index is stale or empty. In the private profile, context_remember saves durable decisions as OKF notes; the public profile is read-only and only sees public sources. Use context_docs and context_trace when they are registered.";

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
