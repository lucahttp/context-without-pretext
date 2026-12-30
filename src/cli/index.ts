#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEFAULT_DB, DEFAULT_MANIFEST, openContextRouter } from "../compose.js";
import { writeStarterManifest } from "../core/starter.js";
import { errorMessage, type IndexedKind, type Profile, type SearchResponse } from "../core/types.js";

const HELP = `context-without-pretext - local-first context router MCP

Usage:
  context-without-pretext setup    <vscode|copilot|opencode|claude> [--dir DIR]
  context-without-pretext init     [--force] [--manifest FILE]
  context-without-pretext sync     [--manifest FILE] [--db FILE] [--offline]
  context-without-pretext search   <query...> [--scope auto|memory|web|code|public_code] [--limit N] [--budget TOKENS] [--include-deprecated] [--json]
  context-without-pretext docs     <library> <topic...> [--library-version V] [--limit N] [--budget TOKENS] [--json]
  context-without-pretext trace    <symbol> [--direction inbound|outbound|both] [--depth N] [--json]
  context-without-pretext health   [--json]
  context-without-pretext graph    [--out FILE] [--json]   (IDEA Y FUENTES interactive diagram)
  context-without-pretext fs       [--out DIR] [--json]    (mcpfs-style tools/resources/skills tree)
  context-without-pretext remember --title T --content C [--description D] [--tag TAG]...
  context-without-pretext mcp      (stdio MCP server; alias: serve)
  context-without-pretext eval     [--questions FILE] [--json]

Options:
  --manifest FILE   Manifest path (default: ${DEFAULT_MANIFEST}; env CONTEXT_MANIFEST)
                    If the default manifest is missing, a built-in starter manifest is used until you run init.
  --db FILE         Derived index path (default: ${DEFAULT_DB}; env CONTEXT_DB)
  --profile NAME    private (default; full access) or public (read-only, public sources only)
  --dir DIR         With setup: target project directory (default: current directory)
  --offline         Disable remote fetching during sync
  --force           With init: overwrite an existing manifest
  --out FILE        With graph/fs: output file or directory (defaults: .context/graph.html, .context/fs)
  --json            Machine-readable output
  --version, -v     Print the version
`;

function packageVersion(): string {
  try {
    const parsed = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
      version?: unknown;
    };
    return typeof parsed.version === "string" ? parsed.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function parseProfile(value: string | undefined): Profile {
  const profile = value ?? process.env.CONTEXT_PROFILE ?? "private";
  if (profile !== "private" && profile !== "public") {
    throw new Error(`Invalid profile "${profile}": expected private or public`);
  }
  return profile;
}

function shortHash(hash: string): string {
  return hash.slice(0, 12);
}

function renderSearch(response: SearchResponse): string {
  const lines: string[] = [];
  lines.push(
    `profile=${response.profile} hits=${response.hits.length} tokens=${response.tokensUsed}` +
      (response.notes.length ? ` notes=${JSON.stringify(response.notes)}` : ""),
  );
  response.hits.forEach((hit, index) => {
    lines.push(
      `[${index + 1}] score=${hit.score} matched=${hit.matched} kind=${hit.kind} path=${hit.path} > ${hit.title}` +
        (hit.rerankScore !== undefined ? ` (rerank=${hit.rerankScore})` : "") +
        (hit.stale ? " [stale]" : "") +
        (hit.trust ? ` [${hit.trust}]` : ""),
    );
    const snippet = hit.content.replace(/\s+/g, " ").slice(0, 280);
    lines.push(`    ${snippet}${hit.content.length > 280 ? "..." : ""}`);
  });
  return lines.join("\n");
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      manifest: { type: "string" },
      db: { type: "string" },
      profile: { type: "string" },
      json: { type: "boolean", default: false },
      offline: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
      scope: { type: "string" },
      "include-deprecated": { type: "boolean", default: false },
      limit: { type: "string" },
      budget: { type: "string" },
      direction: { type: "string" },
      depth: { type: "string" },
      "library-version": { type: "string" },
      title: { type: "string" },
      content: { type: "string" },
      description: { type: "string" },
      tag: { type: "string", multiple: true },
      questions: { type: "string" },
      "min-hit": { type: "string" },
      k: { type: "string" },
      dir: { type: "string" },
      out: { type: "string" },
    },
  });

  if (values.version) {
    console.log(packageVersion());
    return;
  }
  const command = positionals[0];
  if (values.help || !command) {
    console.log(HELP);
    return;
  }
  if (command === "setup") {
    const { parseSetupClient, setupProject } = await import("./setup.js");
    const client = parseSetupClient(positionals[1]);
    const result = await setupProject({ client, ...(values.dir ? { dir: values.dir } : {}) });
    if (values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      for (const line of result.messages) console.log(line);
    }
    return;
  }
  const profile = parseProfile(values.profile);
  const manifestPath = values.manifest ?? process.env.CONTEXT_MANIFEST;
  const manifestOption = manifestPath ? { manifestPath } : {};
  const dbPath = values.db ?? process.env.CONTEXT_DB ?? DEFAULT_DB;

  if (command === "init") {
    const target = resolve(manifestPath ?? DEFAULT_MANIFEST);
    const result = await writeStarterManifest(target, { force: values.force });
    if (values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.written) {
      console.log(`wrote starter manifest to ${result.path}`);
      console.log("Edit sources and embedding to fit this repo, then run `context-without-pretext sync` (or call context_sync).");
    } else {
      console.log(`manifest already exists at ${result.path} (use --force to overwrite)`);
    }
    return;
  }

  if (command === "sync") {
    const router = await openContextRouter({ ...manifestOption, dbPath, profile, webFetcher: values.offline ? null : undefined });
    if (router.manifestSource === "starter") {
      console.error("using the built-in starter manifest; run `context-without-pretext init` to write context.index.yaml");
    }
    try {
      const report = await router.sync();
      if (values.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `synced manifest=${shortHash(report.manifestHash)} files=+${report.indexedFiles} chunks=+${report.indexedChunks} ` +
            `skipped=${report.skippedFiles} removed=${report.removedFiles} pending=${report.pending.length}`,
        );
        for (const item of report.pending) console.error(`pending ${item.sourceId}: ${item.target} (${item.error})`);
      }
    } finally {
      await router.close();
    }
    return;
  }

  if (command === "search") {
    const query = positionals.slice(1).join(" ").trim();
    if (!query) throw new Error("search requires a query");
    const scopeRaw = values.scope ?? "auto";
    if (scopeRaw !== "auto" && scopeRaw !== "memory" && scopeRaw !== "web" && scopeRaw !== "code" && scopeRaw !== "public_code") {
      throw new Error(`Invalid scope "${scopeRaw}": expected auto, memory, web, code or public_code`);
    }
    const scope = scopeRaw as "auto" | IndexedKind;
    const limit = values.limit ? Number(values.limit) : undefined;
    const budgetTokens = values.budget ? Number(values.budget) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new Error("--limit must be a positive integer");
    if (budgetTokens !== undefined && !Number.isInteger(budgetTokens)) throw new Error("--budget must be an integer");
    const router = await openContextRouter({ ...manifestOption, dbPath, profile });
    try {
      const response = await router.search({
        query,
        scope,
        ...(limit !== undefined ? { limit } : {}),
        ...(budgetTokens !== undefined ? { budgetTokens } : {}),
        ...(values["include-deprecated"] ? { includeDeprecated: true } : {}),
      });
      console.log(values.json ? JSON.stringify(response, null, 2) : renderSearch(response));
    } finally {
      await router.close();
    }
    return;
  }

  if (command === "docs") {
    const library = positionals[1];
    const topic = positionals.slice(2).join(" ").trim();
    if (!library || !topic) throw new Error("docs requires <library> and <topic>");
    const limit = values.limit ? Number(values.limit) : undefined;
    const budgetTokens = values.budget ? Number(values.budget) : undefined;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new Error("--limit must be a positive integer");
    if (budgetTokens !== undefined && !Number.isInteger(budgetTokens)) throw new Error("--budget must be an integer");
    const router = await openContextRouter({ ...manifestOption, dbPath, profile });
    try {
      const response = await router.docs({
        library,
        topic,
        ...(values["library-version"] ? { version: values["library-version"] } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(budgetTokens !== undefined ? { budgetTokens } : {}),
      });
      if (values.json) {
        console.log(JSON.stringify(response, null, 2));
      } else {
        const label =
          response.version && !response.library.endsWith(`@${response.version}`)
            ? `${response.library}@${response.version}`
            : response.library;
        console.log(
          `docs via=${response.adapter} library=${label} results=${response.results.length} tokens=${response.tokensUsed}` +
            (response.notes.length ? ` notes=${JSON.stringify(response.notes)}` : ""),
        );
        response.results.forEach((hit, index) => {
          const snippet = hit.content.replace(/\s+/g, " ").slice(0, 260);
          console.log(`[${index + 1}] ${hit.title}${hit.source ? ` (source: ${hit.source})` : ""}`);
          console.log(`    ${snippet}${hit.content.length > 260 ? "..." : ""}`);
        });
      }
    } finally {
      await router.close();
    }
    return;
  }

  if (command === "trace") {
    const symbol = positionals.slice(1).join(" ").trim();
    if (!symbol) throw new Error("trace requires a symbol name");
    const directionRaw = values.direction ?? "both";
    if (directionRaw !== "inbound" && directionRaw !== "outbound" && directionRaw !== "both") {
      throw new Error(`Invalid direction "${directionRaw}": expected inbound, outbound or both`);
    }
    const depth = values.depth ? Number(values.depth) : undefined;
    const router = await openContextRouter({ ...manifestOption, dbPath, profile });
    try {
      const response = await router.trace({
        symbol,
        direction: directionRaw,
        ...(depth !== undefined ? { depth } : {}),
      });
      if (values.json) {
        console.log(JSON.stringify(response, null, 2));
      } else {
        console.log(
          `trace via=${response.adapter} project=${response.project} symbol=${response.symbol} direction=${response.direction} depth=${response.depth}`,
        );
        console.log(JSON.stringify(response.result, null, 2));
      }
    } finally {
      await router.close();
    }
    return;
  }

  if (command === "health") {
    const router = await openContextRouter({ ...manifestOption, dbPath, profile });
    try {
      const report = await router.health();
      if (values.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          `project=${report.project} profile=${report.profile} synced=${report.manifestSynced} manifestSource=${report.manifestSource} ` +
            `files=${report.counts.files} chunks=${report.counts.chunks} pending=${report.pending.length} stale=${report.stale.length}`,
        );
        if (report.manifestSource === "starter") {
          console.log(
            `no manifest file at ${router.manifestPath}; using the built-in starter manifest. ` +
              "Run `context-without-pretext init` to write it, then edit sources/embedding and run `context-without-pretext sync`.",
          );
        }
        console.log(
          `embedding=${report.embedding.provider}:${report.embedding.model}@${report.embedding.dims} ` +
            `manifest=${shortHash(report.manifestHash)} lastSync=${report.lastSyncAt ?? "never"}`,
        );
        for (const source of report.declared) {
          console.log(
            `source ${source.id} kind=${source.kind} visibility=${source.visibility} mode=${source.mode}` +
              (source.adapter ? ` adapter=${source.adapter}` : "") +
              (source.wired !== undefined ? ` wired=${source.wired}` : ""),
          );
        }
      }
    } finally {
      await router.close();
    }
    return;
  }

  if (command === "graph") {
    const { generateGraph } = await import("./graph.js");
    const result = await generateGraph({
      ...(manifestPath ? { manifestPath } : {}),
      ...(values.out ? { outPath: values.out } : {}),
      profile,
    });
    if (values.json) {
      console.log(JSON.stringify(result.data, null, 2));
    } else {
      const { stats } = result.data;
      console.log(
        `project=${result.data.project} profile=${result.data.profile} ideas=${stats.ideas} sources=${stats.sources} links=${stats.links} out=${result.outputPath}`,
      );
    }
    return;
  }

  if (command === "fs") {
    const { generateFs } = await import("./fs.js");
    const result = await generateFs({
      ...(manifestPath ? { manifestPath } : {}),
      ...(values.out ? { outPath: values.out } : {}),
      profile,
    });
    if (values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        `fs profile=${result.profile} tools=${result.tools.length} resources=${result.resources.length} skills=${result.skills.length} out=${result.outDir}`,
      );
    }
    return;
  }

  if (command === "remember") {
    if (!values.title || !values.content) throw new Error("remember requires --title and --content");
    const router = await openContextRouter({ ...manifestOption, dbPath, profile });
    try {
      const result = await router.remember({
        title: values.title,
        content: values.content,
        ...(values.description ? { description: values.description } : {}),
        ...(values.tag?.length ? { tags: values.tag } : {}),
      });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await router.close();
    }
    return;
  }

  if (command === "serve" || command === "mcp") {
    if (values.manifest) process.env.CONTEXT_MANIFEST = values.manifest;
    if (values.db) process.env.CONTEXT_DB = values.db;
    process.env.CONTEXT_PROFILE = profile;
    const { startMcpServer } = await import("../mcp/app.js");
    await startMcpServer();
    return;
  }

  if (command === "eval") {
    const { runEvalFromCli } = await import("../eval/run-eval.js");
    const exitCode = await runEvalFromCli({
      questionsPath: values.questions,
      ...(manifestPath ? { manifestPath } : {}),
      dbPath,
      profile,
      json: Boolean(values.json),
      ...(values["min-hit"] ? { minHitRate: Number(values["min-hit"]) } : {}),
      ...(values.k ? { k: Number(values.k) } : {}),
    });
    if (exitCode !== 0) process.exitCode = exitCode;
    return;
  }

  throw new Error(`Unknown command "${command}". Run with --help.`);
}

main().catch((err) => {
  console.error(`error: ${errorMessage(err)}`);
  process.exitCode = 1;
});
