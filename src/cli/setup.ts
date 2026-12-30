import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type SetupClient = "vscode" | "copilot" | "opencode" | "claude";

export interface SetupResult {
  client: SetupClient;
  files: string[];
  messages: string[];
}

const SETUP_CLIENTS: SetupClient[] = ["vscode", "copilot", "opencode", "claude"];

export function parseSetupClient(value: string | undefined): SetupClient {
  const client = SETUP_CLIENTS.find((candidate) => candidate === value);
  if (!client) throw new Error(`setup requires a client: ${SETUP_CLIENTS.join(", ")}`);
  return client;
}

function toPosix(path: string): string {
  return path.replace(/\\/g, "/");
}

function defaultRepoRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ensureObject(parent: Record<string, unknown>, key: string): Record<string, unknown> {
  const current = parent[key];
  if (isObject(current)) return current;
  const created: Record<string, unknown> = {};
  parent[key] = created;
  return created;
}

async function readJsonObject(path: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`Cannot parse ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isObject(parsed)) throw new Error(`Cannot parse ${path}: expected a JSON object`);
  return parsed;
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function listFiles(root: string, current = root): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(root, full)));
    else if (entry.isFile()) out.push(relative(root, full).replace(/\\/g, "/"));
  }
  return out.sort();
}

/**
 * Copy the whole skill folder (SKILL.md, references/, scripts/) into the project,
 * baking this checkout's path in place of the placeholders. Progressive disclosure
 * only works if the supporting files travel with SKILL.md.
 */
async function installSkill(dir: string, repoRoot: string): Promise<string[]> {
  const sourceRoot = join(repoRoot, ".claude", "skills", "context-without-pretext");
  const targetRoot = join(dir, ".claude", "skills", "context-without-pretext");
  const root = toPosix(resolve(repoRoot));
  const written: string[] = [];
  for (const rel of await listFiles(sourceRoot)) {
    const source = join(sourceRoot, rel);
    const target = join(targetRoot, rel);
    const content = (await readFile(source, "utf8"))
      .replaceAll("__CONTEXT_WITHOUT_PRETEXT_ROOT__", root)
      .replaceAll("${CLAUDE_PLUGIN_ROOT}", root);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
    written.push(target);
  }
  return written;
}

function clientLabel(client: SetupClient): string {
  if (client === "vscode") return "VS Code (Copilot agent mode)";
  if (client === "copilot") return "GitHub Copilot CLI";
  if (client === "opencode") return "OpenCode";
  return "Claude Code";
}

/** Write the MCP config (and skill, for non-plugin clients) into a project directory. Idempotent. */
export async function setupProject(options: {
  client: SetupClient;
  dir?: string;
  repoRoot?: string;
}): Promise<SetupResult> {
  const dir = resolve(options.dir ?? process.cwd());
  const repoRoot = resolve(options.repoRoot ?? defaultRepoRoot());
  const server = toPosix(join(repoRoot, "scripts", "mcp-server.mjs"));

  const isSourceCheckout =
    process.platform === "win32" ? dir.toLowerCase() === repoRoot.toLowerCase() : dir === repoRoot;
  if (isSourceCheckout) {
    return {
      client: options.client,
      files: [],
      messages: [
        "This is the Context Without Pretext source checkout; its client configs and skill are already committed.",
        "Run setup from the project you want to wire to this checkout instead.",
      ],
    };
  }

  if (options.client === "claude") {
    return {
      client: "claude",
      files: [],
      messages: [
        "Claude Code installs this plugin (skill + MCP server) from the marketplace:",
        "  /plugin install context-without-pretext --marketplace lucahttp/context-without-pretext",
        `Or load this checkout directly: claude --plugin-dir "${toPosix(repoRoot)}"`,
      ],
    };
  }

  let configPath: string;
  if (options.client === "vscode") {
    configPath = join(dir, ".vscode", "mcp.json");
    const config = await readJsonObject(configPath);
    ensureObject(config, "servers")["context-without-pretext"] = {
      type: "stdio",
      command: "node",
      args: [server],
      env: { CONTEXT_PROFILE: "private" },
    };
    await writeJson(configPath, config);
  } else if (options.client === "copilot") {
    configPath = join(dir, ".github", "mcp.json");
    const config = await readJsonObject(configPath);
    ensureObject(config, "mcpServers")["context-without-pretext"] = {
      type: "local",
      command: "node",
      args: [server],
      tools: ["*"],
    };
    await writeJson(configPath, config);
  } else {
    configPath = join(dir, "opencode.json");
    if (existsSync(join(dir, "opencode.jsonc")) && !existsSync(configPath)) {
      throw new Error("opencode.jsonc found; add mcp.servers.context-without-pretext there manually (see docs/reference.md)");
    }
    const config = await readJsonObject(configPath);
    if (!config.$schema) config.$schema = "https://opencode.ai/config.json";
    ensureObject(ensureObject(config, "mcp"), "servers")["context-without-pretext"] = {
      type: "local",
      command: ["node", server],
      timeout: { startup: 180000, catalog: 60000 },
    };
    await writeJson(configPath, config);
  }

  const skillPaths = await installSkill(dir, repoRoot);
  const skillPath = skillPaths.find((path) => path.endsWith("SKILL.md")) ?? skillPaths[0] ?? "";
  const cli = toPosix(join(repoRoot, "scripts", "cli.mjs"));
  return {
    client: options.client,
    files: [configPath, ...skillPaths],
    messages: [
      `wrote ${toPosix(configPath)}`,
      `wrote ${skillPaths.length} skill files under ${toPosix(join(dir, ".claude", "skills", "context-without-pretext"))}`,
      `skill entry: ${toPosix(skillPath)}`,
      `Open this project in ${clientLabel(options.client)} and ask your agent to use context-without-pretext.`,
      "Or prepare an index now: context-without-pretext init && context-without-pretext sync",
      `(without the PATH link: node "${cli}" init && node "${cli}" sync)`,
    ],
  };
}
