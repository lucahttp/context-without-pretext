import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify as stringifyYaml } from "yaml";
import { openContextRouter } from "../compose.js";
import { loadManifest } from "../core/manifest.js";
import { starterManifest } from "../core/starter.js";
import type { Manifest, Profile } from "../core/types.js";
import { loadSkill } from "../mcp/skills.js";

export interface FsToolArg {
  type: "string" | "integer" | "number" | "boolean" | "array" | "object";
  description: string;
  required?: boolean;
  enum?: string[];
}

export interface FsToolSpec {
  name: string;
  title: string;
  description: string;
  args: Record<string, FsToolArg>;
  example: string;
}

export const FS_TOOL_SPECS: Record<string, FsToolSpec> = {
  context_search: {
    name: "context_search",
    title: "Search local context",
    description:
      "Hybrid BM25 + vector search over the local context index (notes, cached web docs, code, pinned public code). Returns cited chunks within a token budget.",
    args: {
      query: { type: "string", description: "What to look for", required: true },
      scope: { type: "string", description: "Restrict to one source kind", enum: ["auto", "memory", "web", "code", "public_code"] },
      limit: { type: "integer", description: "Maximum number of hits (default 8)" },
      budget_tokens: { type: "integer", description: "Token budget for returned chunk text (default 2000)" },
      include_deprecated: { type: "boolean", description: "Include deprecated or unknown OKF concepts" },
    },
    example: 'context_search --query "hybrid ranking" --scope memory --budget_tokens 800',
  },
  context_health: {
    name: "context_health",
    title: "Context index health",
    description: "Indexed files, chunks, recipe, pending/stale sources, wired adapters and OKF summary for the active profile.",
    args: {},
    example: "context_health",
  },
  context_sync: {
    name: "context_sync",
    title: "Sync context index",
    description: "Rebuild or refresh the derived local index from the committed manifest (incremental, idempotent).",
    args: {},
    example: "context_sync",
  },
  context_remember: {
    name: "context_remember",
    title: "Remember a private note",
    description: "Write a private markdown note to context/notes/ and index it. Private profile only. Never store secrets.",
    args: {
      title: { type: "string", description: "Short note title (max 160 chars)", required: true },
      content: { type: "string", description: "Note body", required: true },
      description: { type: "string", description: "One-line OKF summary" },
      tags: { type: "array", description: 'Tags as JSON array or comma-separated list (for example \'["decision","api"]\')' },
    },
    example: 'context_remember --title "Chose Turso" --content "Single-file hybrid index." --tags \'["decision"]\'',
  },
  context_docs: {
    name: "context_docs",
    title: "Library documentation",
    description: "Query versioned library documentation through the neuledge/context adapter (allow-listed libraries only).",
    args: {
      library: { type: "string", description: "Library name, e.g. zod", required: true },
      topic: { type: "string", description: "Topic or keywords", required: true },
      version: { type: "string", description: "Optional exact installed version" },
      limit: { type: "integer", description: "Maximum sections (default 3)" },
      budget_tokens: { type: "integer", description: "Token budget (default 2000)" },
    },
    example: 'context_docs --library zod --topic "coerce string" --limit 2',
  },
  context_trace: {
    name: "context_trace",
    title: "Trace code paths",
    description: "Callers, callees or both for a code symbol via codebase-memory-mcp. Pass the bare symbol name (search), not context_search.",
    args: {
      symbol: { type: "string", description: "Exact code symbol name", required: true },
      direction: { type: "string", description: "inbound, outbound or both (default both)", enum: ["inbound", "outbound", "both"] },
      depth: { type: "integer", description: "Traversal depth 1-15 (default 3)" },
    },
    example: "context_trace --symbol rrfFuse --direction inbound --depth 2",
  },
  context_init: {
    name: "context_init",
    title: "Write starter manifest",
    description: "Write the built-in starter context.index.yaml when no manifest exists. Never overwrites.",
    args: {},
    example: "context_init",
  },
};

export interface GenerateFsOptions {
  manifestPath?: string;
  outPath?: string;
  profile?: Profile;
  skillDir?: string;
  now?: Date;
}

export interface FsCatalogEntry {
  kind: "tool" | "resource" | "skill";
  path: string;
  name: string;
  description: string;
}

export interface GenerateFsResult {
  outDir: string;
  profile: Profile;
  tools: string[];
  resources: string[];
  skills: string[];
  catalog: FsCatalogEntry[];
}

function repoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function toPosix(path: string): string {
  return path.replace(/\\/g, "/");
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function toolFileContent(spec: FsToolSpec): string {
  const metadata = {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    args: spec.args,
    example: spec.example,
  };
  return `#!/usr/bin/env node
import { runTool } from "../_runtime.mjs";
runTool(${JSON.stringify(metadata, null, 2)});
`;
}

function runtimeContent(config: { root: string; manifestPath: string; dbPath: string; profile: Profile }): string {
  return `// Generated by context-without-pretext fs. Calls the CLI with the active profile.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const CONFIG = ${JSON.stringify(config, null, 2)};
const CLI = join(CONFIG.root, "scripts", "cli.mjs");

function usage(meta) {
  const lines = [];
  lines.push(meta.name + " - " + meta.description);
  lines.push("");
  lines.push("Usage:");
  const argNames = Object.keys(meta.args || {});
  let usageLine = "  " + meta.name;
  for (const key of argNames) {
    const arg = meta.args[key];
    usageLine += arg.required ? " --" + key + " <" + arg.type + ">" : " [--" + key + " <" + arg.type + ">]";
  }
  lines.push(usageLine);
  if (argNames.length > 0) {
    lines.push("");
    lines.push("Options:");
    for (const key of argNames) {
      const arg = meta.args[key];
      let label = "  --" + key + " <" + arg.type + ">";
      if (arg.enum) label += " (" + arg.enum.join(" | ") + ")";
      lines.push(label);
      lines.push("      " + arg.description + (arg.required ? " [required]" : ""));
    }
  }
  lines.push("");
  lines.push("Input:");
  lines.push("  Named options, a single JSON object argument, or '-' to read JSON from stdin.");
  lines.push("");
  lines.push("Example:");
  lines.push("  " + meta.example);
  lines.push("");
  lines.push("Global: --help, --pretty (JSON is already pretty-printed by the CLI).");
  return lines.join("\\n");
}

function parseValue(name, raw, arg, meta) {
  if (arg.type === "integer") {
    const n = Number(raw);
    if (!Number.isInteger(n)) throw new Error("--" + name + " expects an integer, got: " + raw);
    return n;
  }
  if (arg.type === "number") {
    const n = Number(raw);
    if (Number.isNaN(n)) throw new Error("--" + name + " expects a number, got: " + raw);
    return n;
  }
  if (arg.type === "boolean") return raw !== "false" && raw !== "0";
  if (arg.type === "array" || arg.type === "object") {
    try { return JSON.parse(raw); } catch (err) {
      if (arg.type === "array" && typeof raw === "string") return raw.split(",").map((s) => s.trim()).filter(Boolean);
      throw new Error("--" + name + " expects JSON for " + arg.type + ", got: " + raw);
    }
  }
  return raw;
}

function parseArgs(meta, argv) {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true };
  const args = {};
  const tokens = argv.filter((token) => token !== "--pretty" && token !== "--json");
  if (tokens.length === 0) return { args: {} };
  if (tokens.length === 1 && tokens[0] === "-") return { stdin: true, args: {} };
  if (tokens.length === 1 && tokens[0].trim().startsWith("{")) {
    try { return { args: JSON.parse(tokens[0]) }; } catch (err) { throw new Error("Invalid JSON argument: " + err.message); }
  }
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index];
    if (!token.startsWith("--")) throw new Error("Unexpected argument: " + token);
    let key = token.slice(2);
    let raw;
    const eq = key.indexOf("=");
    if (eq !== -1) {
      raw = key.slice(eq + 1);
      key = key.slice(0, eq);
    }
    key = key.replace(/-/g, "_");
    const arg = meta.args[key];
    if (!arg) throw new Error("Unknown option --" + key + " for " + meta.name);
    if (raw === undefined) {
      if (arg.type === "boolean") {
        raw = "true";
      } else {
        index += 1;
        if (index >= tokens.length) throw new Error("Missing value for --" + key);
        raw = tokens[index];
      }
    }
    args[key] = parseValue(key, raw, arg, meta);
    index += 1;
  }
  for (const key of Object.keys(meta.args || {})) {
    if (meta.args[key].required && (args[key] === undefined || args[key] === "")) {
      throw new Error("Missing required option --" + key);
    }
  }
  return { args };
}

function validateArgs(meta, args) {
  for (const key of Object.keys(meta.args || {})) {
    if (meta.args[key].required && (args[key] === undefined || args[key] === "")) {
      throw new Error("Missing required option --" + key);
    }
  }
  for (const key of Object.keys(args || {})) {
    if (!(meta.args || {})[key]) throw new Error("Unknown option --" + key + " for " + meta.name);
  }
}

function cliArgs(meta, args) {
  const name = meta.name;
  const globals = ["--manifest", CONFIG.manifestPath, "--db", CONFIG.dbPath, "--profile", CONFIG.profile];
  if (name === "context_search") {
    const out = ["search", String(args.query), "--json"];
    if (args.scope) out.push("--scope", String(args.scope));
    if (args.limit !== undefined) out.push("--limit", String(args.limit));
    if (args.budget_tokens !== undefined) out.push("--budget", String(args.budget_tokens));
    if (args.include_deprecated) out.push("--include-deprecated");
    return [...out, ...globals];
  }
  if (name === "context_health") return ["health", "--json", ...globals];
  if (name === "context_sync") return ["sync", "--json", ...globals];
  if (name === "context_init") return ["init", "--json", ...globals];
  if (name === "context_remember") {
    const out = ["remember", "--title", String(args.title), "--content", String(args.content)];
    if (args.description) out.push("--description", String(args.description));
    if (Array.isArray(args.tags)) for (const tag of args.tags) out.push("--tag", String(tag));
    return [...out, ...globals];
  }
  if (name === "context_docs") {
    const out = ["docs", String(args.library), String(args.topic), "--json"];
    if (args.version) out.push("--library-version", String(args.version));
    if (args.limit !== undefined) out.push("--limit", String(args.limit));
    if (args.budget_tokens !== undefined) out.push("--budget", String(args.budget_tokens));
    return [...out, ...globals];
  }
  if (name === "context_trace") {
    const out = ["trace", String(args.symbol), "--json"];
    if (args.direction) out.push("--direction", String(args.direction));
    if (args.depth !== undefined) out.push("--depth", String(args.depth));
    return [...out, ...globals];
  }
  throw new Error("Unsupported tool: " + name);
}

export function runTool(meta) {
  let parsed;
  try {
    parsed = parseArgs(meta, process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    console.error("");
    console.error(usage(meta));
    process.exit(1);
  }
  if (parsed.help) {
    console.log(usage(meta));
    return;
  }
  let args = parsed.args || {};
  if (parsed.stdin) {
    try {
      args = JSON.parse(readFileSync(0, "utf8"));
    } catch (err) {
      console.error("Invalid JSON on stdin: " + err.message);
      process.exit(1);
    }
  }
  try {
    validateArgs(meta, args);
  } catch (err) {
    console.error(err.message);
    console.error("");
    console.error(usage(meta));
    process.exit(1);
  }
  const result = spawnSync(process.execPath, [CLI, ...cliArgs(meta, args)], { stdio: "inherit" });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  process.exit(result.status ?? 0);
}
`;
}

// The generated runtime uses ESM: make sure the stdin branch imports readFileSync from node:fs.
function fixRuntimeEsm(source: string): string {
  return source.replace(
    `import { spawnSync } from "node:child_process";\nimport { join } from "node:path";`,
    `import { spawnSync } from "node:child_process";\nimport { readFileSync } from "node:fs";\nimport { join } from "node:path";`,
  );
}

function searchContent(): string {
  return `#!/usr/bin/env node
// Search the local catalog (tools, resources, skills) without calling the MCP server.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(join(root, "_catalog.json"), "utf8"));
const argv = process.argv.slice(2);
let kinds = [];
let queryParts = [];
for (const token of argv) {
  if (token === "--tools") kinds.push("tool");
  else if (token === "--resources") kinds.push("resource");
  else if (token === "--skills") kinds.push("skill");
  else queryParts.push(token);
}
const query = queryParts.join(" ").trim().toLowerCase();
const allowed = kinds.length ? new Set(kinds) : null;
const seen = new Set();
for (const entry of catalog) {
  if (allowed && !allowed.has(entry.kind)) continue;
  const haystack = (entry.name + " " + entry.description + " " + entry.path).toLowerCase();
  if (query && !haystack.includes(query)) continue;
  if (seen.has(entry.path)) continue;
  seen.add(entry.path);
  console.log(entry.path);
}
`;
}

function wrapperSh(target: string): string {
  return `#!/bin/sh\nexec node "$(dirname "$0")/${target}" "$@"\n`;
}

function wrapperCmd(target: string): string {
  return `@echo off\r\nnode "%~dp0${target}" %*\r\n`;
}

async function existsWithMarker(outDir: string): Promise<"absent" | "marker" | "foreign"> {
  if (!existsSync(outDir)) return "absent";
  const entries: string[] = await readdir(outDir).catch(() => [] as string[]);
  if (entries.length === 0) return "absent";
  return entries.includes(".context-without-pretext-fs.json") ? "marker" : "foreign";
}

function selectedToolSpecs(manifest: Manifest, profile: Profile, manifestIsStarter: boolean): FsToolSpec[] {
  const specs = [FS_TOOL_SPECS.context_search!, FS_TOOL_SPECS.context_health!, FS_TOOL_SPECS.context_sync!];
  if (profile === "private") {
    if (manifestIsStarter) specs.push(FS_TOOL_SPECS.context_init!);
    specs.push(FS_TOOL_SPECS.context_remember!);
  }
  if (manifest.sources.some((source) => source.kind === "code_graph" && source.adapter === "codebase-memory-mcp")) {
    specs.push(FS_TOOL_SPECS.context_trace!);
  }
  if (manifest.sources.some((source) => source.kind === "library_docs" && source.adapter === "neuledge-context")) {
    specs.push(FS_TOOL_SPECS.context_docs!);
  }
  return specs;
}

/** Write a cross-platform, mcpfs-inspired read-only-by-convention tree: tools/, resources/, skills/, search. */
export async function generateFs(options: GenerateFsOptions = {}): Promise<GenerateFsResult> {
  const profile: Profile = options.profile ?? "private";
  const root = repoRoot();
  const defaultManifest = resolve(options.manifestPath ?? "context.index.yaml");
  let manifest: Manifest;
  let manifestPath: string;
  let rootDir: string;
  let manifestIsStarter = false;
  if (options.manifestPath === undefined && !existsSync(defaultManifest)) {
    manifest = starterManifest();
    manifestPath = defaultManifest;
    rootDir = dirname(defaultManifest);
    manifestIsStarter = true;
  } else {
    const loaded = await loadManifest(defaultManifest);
    manifest = loaded.manifest;
    manifestPath = loaded.manifestPath;
    rootDir = loaded.rootDir;
  }
  const dbPath = join(rootDir, ".context", "index.db");
  const outDir = resolve(options.outPath ?? join(rootDir, ".context", "fs"));
  const state = await existsWithMarker(outDir);
  if (state === "foreign") {
    throw new Error(`Refusing to overwrite ${outDir}: it is not a generated fs tree (missing .context-without-pretext-fs.json)`);
  }
  if (state === "marker") await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, "tools"), { recursive: true });
  await mkdir(join(outDir, "resources", "context"), { recursive: true });
  await mkdir(join(outDir, "skills"), { recursive: true });

  // Skills: copy the full progressive-disclosure folder with the checkout path baked in.
  const skill = loadSkill(options.skillDir);
  const skillRoot = join(outDir, "skills", skill.name);
  const skillPaths: string[] = [];
  for (const file of skill.files) {
    const content = file.content
      .replaceAll("__CONTEXT_WITHOUT_PRETEXT_ROOT__", toPosix(root))
      .replaceAll("${CLAUDE_PLUGIN_ROOT}", toPosix(root));
    const target = join(skillRoot, file.relPath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
    skillPaths.push(`skills/${skill.name}/${file.relPath}`);
  }

  // Resources: manifest + health snapshot for the active profile.
  let manifestText: string;
  if (manifestIsStarter) {
    manifestText = stringifyYaml(manifest);
  } else if (profile === "private") {
    manifestText = await readFile(manifestPath, "utf8");
  } else {
    manifestText = stringifyYaml({ ...manifest, sources: manifest.sources.filter((source) => source.visibility === "public") });
  }
  await writeFile(join(outDir, "resources", "context", "manifest.yaml"), manifestText, "utf8");
  let healthJson: string;
  if (manifestIsStarter) {
    healthJson = JSON.stringify(
      { project: manifest.project, profile, manifestSource: "starter", note: "Create and customize context.index.yaml, then run context_sync." },
      null,
      2,
    );
  } else {
    const router = await openContextRouter({ manifestPath, dbPath, profile, webFetcher: null });
    try {
      healthJson = JSON.stringify(await router.health(), null, 2);
    } finally {
      await router.close();
    }
  }
  await writeFile(join(outDir, "resources", "context", "health.json"), `${healthJson}\n`, "utf8");

  // Runtime + tools.
  const runtime = fixRuntimeEsm(runtimeContent({ root: toPosix(root), manifestPath: toPosix(manifestPath), dbPath: toPosix(dbPath), profile }));
  await writeFile(join(outDir, "_runtime.mjs"), runtime, "utf8");
  const specs = selectedToolSpecs(manifest, profile, manifestIsStarter);
  const catalog: FsCatalogEntry[] = [];
  const toolPaths: string[] = [];
  for (const spec of specs) {
    const mjs = `${spec.name}.mjs`;
    await writeFile(join(outDir, "tools", mjs), toolFileContent(spec), "utf8");
    await writeFile(join(outDir, "tools", spec.name), wrapperSh(mjs), "utf8");
    await chmod(join(outDir, "tools", spec.name), 0o755).catch(() => {});
    await writeFile(join(outDir, "tools", `${spec.name}.cmd`), wrapperCmd(mjs), "utf8");
    toolPaths.push(`tools/${mjs}`);
    catalog.push({ kind: "tool", path: `tools/${mjs}`, name: spec.name, description: spec.description });
  }

  // Resources + skills catalog entries.
  const resourcePaths = ["resources/context/manifest.yaml", "resources/context/health.json"];
  catalog.push(
    { kind: "resource", path: resourcePaths[0]!, name: "manifest.yaml", description: "Committed context manifest (filtered by profile)." },
    { kind: "resource", path: resourcePaths[1]!, name: "health.json", description: "Index health snapshot for the active profile." },
  );
  for (const file of skill.files) {
    const rel = `skills/${skill.name}/${file.relPath}`;
    catalog.push({
      kind: "skill",
      path: rel,
      name: file.relPath === "SKILL.md" ? skill.name : file.relPath,
      description: file.relPath === "SKILL.md" ? skill.description : `Skill supporting file: ${file.relPath}`,
    });
  }

  // Local catalog search (tools, resources, skills).
  await writeFile(join(outDir, "_catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  await writeFile(join(outDir, "search.mjs"), searchContent(), "utf8");
  await writeFile(join(outDir, "search"), wrapperSh("search.mjs"), "utf8");
  await chmod(join(outDir, "search"), 0o755).catch(() => {});
  await writeFile(join(outDir, "search.cmd"), wrapperCmd("search.mjs"), "utf8");

  // Human guide.
  const readme = `# IDEA + FUENTES filesystem projection (mcpfs-inspired)

Generated by \`context-without-pretext fs\` for profile **${profile}**. This is a derived, read-only-by-convention userspace tree (not a kernel mount and not FUSE); regenerate it after changing the manifest or skill.

## Layout

- \`tools/<name>.mjs\` (+ POSIX sh \`tools/<name>\` and Windows \`tools/<name>.cmd\`): one executable per MCP tool. \`--help\` prints name, description, options and example. Pass named options, a single JSON object, or \`-\` to read JSON from stdin.
- \`resources/context/manifest.yaml\` and \`resources/context/health.json\`: the \`context://manifest\` and \`context://health\` resources.
- \`skills/${skill.name}/\`: the full skill folder (\`SKILL.md\`, references, scripts).
- \`search.mjs\` (+ \`search\`, \`search.cmd\`): local catalog search (\`--tools\`, \`--resources\`, \`--skills\`).

## Try it

\`\`\`bash
node tools/context_search.mjs --help
node search.mjs --tools context
node tools/context_health.mjs
node tools/context_search.mjs --query "hybrid ranking" --scope memory
node tools/context_search.mjs '{"query":"hybrid ranking","limit":3}'
echo '{"query":"hybrid ranking","limit":3}' | node tools/context_search.mjs -
\`\`\`

## Security

The filesystem projection is read-only in spirit, but **tools are live actions**: running \`context_sync\` or \`context_remember\` writes to the index or \`context/notes/\`. In the private profile these scripts inherit access to the project checkout; only run trusted tool scripts, like with any MCP client or mcpfs mount.
`;
  await writeFile(join(outDir, "README.md"), readme, "utf8");
  await writeFile(
    join(outDir, ".context-without-pretext-fs.json"),
    `${JSON.stringify({ generatedAt: (options.now ?? new Date()).toISOString(), project: manifest.project, profile }, null, 2)}\n`,
    "utf8",
  );

  return { outDir, profile, tools: toolPaths, resources: resourcePaths, skills: skillPaths, catalog };
}

export { shellQuote, toPosix };
