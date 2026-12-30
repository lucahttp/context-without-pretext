import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { generateFs } from "../src/cli/fs.js";

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "context-without-pretext-fs-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) await rm(tempDirs.pop()!, { recursive: true, force: true });
});

async function makeProject(visibility: "private" | "public" = "private"): Promise<{ dir: string; manifestPath: string }> {
  const dir = await tempDir();
  const files: Record<string, string> = {
    "docs/guide.md": [
      "# Operator guide",
      "",
      "Hybrid ranking combines BM25 lexical scores with vector similarity using reciprocal rank fusion.",
      "The committed manifest declares every source and the derived index is disposable.",
    ].join("\n"),
    "docs/other.md": "# Other\n\nUnrelated notes about cooking and travel.\n",
  };
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, rel)), { recursive: true });
    await writeFile(join(dir, rel), content, "utf8");
  }
  const manifestPath = join(dir, "context.index.yaml");
  await writeFile(
    manifestPath,
    stringify({
      version: 1,
      project: "fs-test-project",
      embedding: { provider: "hash", model: "hash-test", dims: 256 },
      chunker: { maxTokens: 120, overlapTokens: 20 },
      index: { rrfK: 60, lexicalWeight: 0.5, vectorWeight: 0.5, minVectorSimilarity: 0 },
      sources: [{ id: "memory", kind: "memory", visibility, paths: ["docs/**/*.md"] }],
    }),
    "utf8",
  );
  return { dir, manifestPath };
}

function run(args: string[], options: { cwd?: string; input?: string } = {}) {
  return spawnSync(process.execPath, args, {
    cwd: options.cwd,
    input: options.input,
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("context-without-pretext fs (mcpfs-inspired projection)", () => {
  it("writes tools/resources/skills/search, regenerates safely and refuses foreign directories", async () => {
    const { dir, manifestPath } = await makeProject();
    const outPath = join(dir, ".context", "fs");
    const result = await generateFs({ manifestPath, outPath, profile: "private", now: new Date("2026-12-30T12:00:00Z") });

    expect(result.profile).toBe("private");
    expect(result.tools).toEqual([
      "tools/context_search.mjs",
      "tools/context_health.mjs",
      "tools/context_sync.mjs",
      "tools/context_remember.mjs",
    ]);
    expect(result.resources).toEqual(["resources/context/manifest.yaml", "resources/context/health.json"]);
    expect(result.skills).toContain("skills/context-without-pretext/SKILL.md");
    expect(result.skills).toContain("skills/context-without-pretext/references/tools.md");
    expect(result.skills).toContain("skills/context-without-pretext/scripts/context.mjs");
    for (const rel of [
      ...result.tools,
      ...result.resources,
      ...result.skills,
      "README.md",
      "search.mjs",
      "search",
      "search.cmd",
      "_runtime.mjs",
      "_catalog.json",
      ".context-without-pretext-fs.json",
      "tools/context_search",
      "tools/context_search.cmd",
    ]) {
      expect(existsSync(join(outPath, rel)), rel).toBe(true);
    }
    const copiedScript = await readFile(join(outPath, "skills/context-without-pretext/scripts/context.mjs"), "utf8");
    expect(copiedScript).not.toContain("__CONTEXT_WITHOUT_PRETEXT_ROOT__");
    expect(copiedScript).toContain("scripts");
    const manifestCopy = await readFile(join(outPath, "resources/context/manifest.yaml"), "utf8");
    expect(manifestCopy).toContain("project: fs-test-project");
    expect(manifestCopy).toContain("kind: memory");
    const health = JSON.parse(await readFile(join(outPath, "resources/context/health.json"), "utf8"));
    expect(health.profile).toBe("private");
    expect(health.project).toBe("fs-test-project");

    // Idempotent regeneration: the marker allows replacing the tree.
    const again = await generateFs({ manifestPath, outPath, profile: "private" });
    expect(again.tools).toEqual(result.tools);

    const foreign = await tempDir();
    await writeFile(join(foreign, "keep.txt"), "precious", "utf8");
    await expect(generateFs({ manifestPath, outPath: foreign, profile: "private" })).rejects.toThrow(/Refusing to overwrite/);
    expect(existsSync(join(foreign, "keep.txt"))).toBe(true);
  });

  it("searches the local catalog and runs generated tool scripts with help, flags, JSON, stdin and writes", async () => {
    const { dir, manifestPath } = await makeProject();
    const outPath = join(dir, ".context", "fs");
    await generateFs({ manifestPath, outPath, profile: "private" });
    const fsDir = outPath;

    const searchTools = run([join(fsDir, "search.mjs"), "--tools", "context"]);
    expect(searchTools.status).toBe(0);
    expect(searchTools.stdout).toContain("tools/context_search.mjs");
    expect(searchTools.stdout).toContain("tools/context_health.mjs");
    expect(searchTools.stdout).not.toContain("skills/");
    const searchSkills = run([join(fsDir, "search.mjs"), "--skills", "SKILL"]);
    expect(searchSkills.status).toBe(0);
    expect(searchSkills.stdout).toContain("skills/context-without-pretext/SKILL.md");
    const searchEmpty = run([join(fsDir, "search.mjs"), "zzz-nothing-matches"]);
    expect(searchEmpty.status).toBe(0);
    expect(searchEmpty.stdout.trim()).toBe("");

    const help = run([join(fsDir, "tools", "context_search.mjs"), "--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("context_search");
    expect(help.stdout).toContain("--query");
    expect(help.stdout).toContain("Example:");

    const missing = run([join(fsDir, "tools", "context_search.mjs")]);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain("Missing required option --query");
    const unknown = run([join(fsDir, "tools", "context_search.mjs"), "--nope", "x"]);
    expect(unknown.status).not.toBe(0);
    expect(unknown.stderr).toContain("Unknown option --nope");

    const sync = run([join(fsDir, "tools", "context_sync.mjs")]);
    expect(sync.status, sync.stderr).toBe(0);
    const syncJson = JSON.parse(sync.stdout);
    expect(syncJson.indexedFiles).toBeGreaterThanOrEqual(2);

    const healthRun = run([join(fsDir, "tools", "context_health.mjs")]);
    expect(healthRun.status, healthRun.stderr).toBe(0);
    expect(JSON.parse(healthRun.stdout).project).toBe("fs-test-project");

    const searchFlags = run([
      join(fsDir, "tools", "context_search.mjs"),
      "--query",
      "hybrid ranking reciprocal fusion",
      "--scope",
      "memory",
      "--limit",
      "2",
    ]);
    expect(searchFlags.status, searchFlags.stderr).toBe(0);
    const hits = JSON.parse(searchFlags.stdout).hits;
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].path).toBe("docs/guide.md");

    const searchJsonArg = run([join(fsDir, "tools", "context_search.mjs"), JSON.stringify({ query: "hybrid ranking", limit: 1 })]);
    expect(searchJsonArg.status, searchJsonArg.stderr).toBe(0);
    expect(JSON.parse(searchJsonArg.stdout).hits[0].path).toBe("docs/guide.md");

    const searchStdin = run([join(fsDir, "tools", "context_search.mjs"), "-"], {
      input: JSON.stringify({ query: "hybrid ranking", limit: 1 }),
    });
    expect(searchStdin.status, searchStdin.stderr).toBe(0);
    expect(JSON.parse(searchStdin.stdout).hits[0].path).toBe("docs/guide.md");

    const remember = run([
      join(fsDir, "tools", "context_remember.mjs"),
      "--title",
      "FS decision",
      "--content",
      "The projection writes one executable per tool.",
      "--tags",
      '["decision","fs"]',
    ]);
    expect(remember.status, remember.stderr).toBe(0);
    expect(JSON.parse(remember.stdout).file).toMatch(/^context\/notes\/.*fs-decision\.md$/);
    expect(existsSync(join(dir, JSON.parse(remember.stdout).file))).toBe(true);
  });

  it("respects the public profile in tools and exported resources", async () => {
    const { dir, manifestPath } = await makeProject("public");
    const outPath = join(dir, ".context", "fs");
    const result = await generateFs({ manifestPath, outPath, profile: "public" });
    expect(result.tools).toEqual(["tools/context_search.mjs", "tools/context_health.mjs", "tools/context_sync.mjs"]);
    expect(existsSync(join(outPath, "tools", "context_remember.mjs"))).toBe(false);
    const manifestCopy = await readFile(join(outPath, "resources/context/manifest.yaml"), "utf8");
    expect(manifestCopy).toContain("visibility: public");
    const health = JSON.parse(await readFile(join(outPath, "resources/context/health.json"), "utf8"));
    expect(health.profile).toBe("public");
    // Public manifest copy must not expose private sources (none exist here, but filtered sources must stay public).
    expect(manifestCopy).not.toContain("visibility: private");
  });
});
