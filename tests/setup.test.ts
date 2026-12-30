import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseSetupClient, setupProject } from "../src/cli/setup.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const posix = (value: string): string => value.replace(/\\/g, "/");
const mcpServer = posix(resolve(repoRoot, "scripts", "mcp-server.mjs"));
const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "context-without-pretext-setup-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

describe("setupProject (one-command client wiring)", () => {
  it("vscode: merges .vscode/mcp.json, copies the skill with the checkout path baked in, and is idempotent", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, ".vscode"), { recursive: true });
    const existing = {
      inputs: [{ id: "token", type: "promptString" }],
      servers: { other: { type: "stdio", command: "other-mcp" } },
    };
    await writeFile(join(dir, ".vscode", "mcp.json"), JSON.stringify(existing), "utf8");

    const result = await setupProject({ client: "vscode", dir, repoRoot });
    expect(result.client).toBe("vscode");
    const skillRoot = join(dir, ".claude", "skills", "context-without-pretext");
    expect(result.files[0]).toBe(join(dir, ".vscode", "mcp.json"));
    expect(result.files).toEqual(
      expect.arrayContaining([
        join(skillRoot, "SKILL.md"),
        join(skillRoot, "references", "tools.md"),
        join(skillRoot, "references", "manifest.md"),
        join(skillRoot, "references", "cli.md"),
        join(skillRoot, "references", "troubleshooting.md"),
        join(skillRoot, "scripts", "context.mjs"),
      ]),
    );
    expect(result.messages.some((line) => line.includes("VS Code"))).toBe(true);

    const config = JSON.parse(await readFile(join(dir, ".vscode", "mcp.json"), "utf8"));
    expect(config.inputs).toEqual(existing.inputs);
    expect(config.servers.other).toEqual(existing.servers.other);
    expect(config.servers["context-without-pretext"]).toEqual({
      type: "stdio",
      command: "node",
      args: [mcpServer],
      env: { CONTEXT_PROFILE: "private" },
    });

    const skill = await readFile(join(skillRoot, "SKILL.md"), "utf8");
    expect(skill.startsWith("---\nname: context-without-pretext\n")).toBe(true);
    expect(skill).not.toContain("${CLAUDE_PLUGIN_ROOT}");
    expect(skill).not.toContain("__CONTEXT_WITHOUT_PRETEXT_ROOT__");
    expect(skill).toContain("references/tools.md");
    const script = await readFile(join(skillRoot, "scripts", "context.mjs"), "utf8");
    expect(script).not.toContain("__CONTEXT_WITHOUT_PRETEXT_ROOT__");
    expect(script).toContain(`${posix(repoRoot)}`);
    expect(existsSync(join(skillRoot, "references", "cli.md"))).toBe(true);

    await setupProject({ client: "vscode", dir, repoRoot });
    expect(JSON.parse(await readFile(join(dir, ".vscode", "mcp.json"), "utf8"))).toEqual(config);
  });

  it("copilot: writes .github/mcp.json in Copilot CLI local format and keeps other servers", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, ".github"), { recursive: true });
    await writeFile(
      join(dir, ".github", "mcp.json"),
      JSON.stringify({ mcpServers: { other: { type: "local", command: "other" } } }),
      "utf8",
    );
    const result = await setupProject({ client: "copilot", dir, repoRoot });
    expect(result.files[0]).toBe(join(dir, ".github", "mcp.json"));
    const config = JSON.parse(await readFile(join(dir, ".github", "mcp.json"), "utf8"));
    expect(config.mcpServers.other).toEqual({ type: "local", command: "other" });
    expect(config.mcpServers["context-without-pretext"]).toEqual({
      type: "local",
      command: "node",
      args: [mcpServer],
      tools: ["*"],
    });
    const skillRoot = join(dir, ".claude", "skills", "context-without-pretext");
    expect(existsSync(join(skillRoot, "SKILL.md"))).toBe(true);
    expect(existsSync(join(skillRoot, "references", "tools.md"))).toBe(true);
    expect(existsSync(join(skillRoot, "scripts", "context.mjs"))).toBe(true);
    expect(result.messages.some((line) => line.includes("Copilot CLI"))).toBe(true);
  });

  it("opencode: merges mcp.servers into opencode.json and refuses to fight with opencode.jsonc", async () => {
    const dir = await tempDir();
    await writeFile(
      join(dir, "opencode.json"),
      JSON.stringify({ theme: "dark", mcp: { servers: { other: { type: "local", command: ["x"] } } } }),
      "utf8",
    );
    const result = await setupProject({ client: "opencode", dir, repoRoot });
    expect(result.files[0]).toBe(join(dir, "opencode.json"));
    const config = JSON.parse(await readFile(join(dir, "opencode.json"), "utf8"));
    expect(config.$schema).toBe("https://opencode.ai/config.json");
    expect(config.theme).toBe("dark");
    expect(config.mcp.servers.other).toEqual({ type: "local", command: ["x"] });
    expect(config.mcp.servers["context-without-pretext"]).toEqual({
      type: "local",
      command: ["node", mcpServer],
      timeout: { startup: 180000, catalog: 60000 },
    });
    expect(mcpServer).not.toContain("\\");

    const other = await tempDir();
    await writeFile(join(other, "opencode.jsonc"), "{}\n", "utf8");
    await expect(setupProject({ client: "opencode", dir: other, repoRoot })).rejects.toThrow(/opencode\.jsonc/);
  });

  it("never rewrites the source checkout itself", async () => {
    const dir = await tempDir();
    for (const client of ["vscode", "copilot", "opencode"] as const) {
      const result = await setupProject({ client, dir, repoRoot: dir });
      expect(result.files).toEqual([]);
      expect(result.messages.join("\n")).toMatch(/source checkout/);
    }
    expect(existsSync(join(dir, ".vscode"))).toBe(false);
    expect(existsSync(join(dir, ".github"))).toBe(false);
    expect(existsSync(join(dir, "opencode.json"))).toBe(false);
    expect(existsSync(join(dir, ".claude"))).toBe(false);
  });

  it("claude: prints plugin install commands and writes nothing; bad clients and bad JSON fail clearly", async () => {
    const dir = await tempDir();
    const result = await setupProject({ client: "claude", dir, repoRoot });
    expect(result.files).toEqual([]);
    expect(result.messages.join("\n")).toContain(
      "/plugin install context-without-pretext --marketplace lucahttp/context-without-pretext",
    );
    expect(existsSync(join(dir, ".vscode"))).toBe(false);
    expect(existsSync(join(dir, "opencode.json"))).toBe(false);

    expect(parseSetupClient("vscode")).toBe("vscode");
    expect(() => parseSetupClient("cursor")).toThrow(/vscode, copilot, opencode, claude/);

    await mkdir(join(dir, ".vscode"), { recursive: true });
    await writeFile(join(dir, ".vscode", "mcp.json"), "{ not json", "utf8");
    await expect(setupProject({ client: "vscode", dir, repoRoot })).rejects.toThrow(/Cannot parse/);
  });
});
