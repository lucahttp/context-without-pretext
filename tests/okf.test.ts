import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { frontmatterString, isOkfConcept, okfVersion, parseFrontmatter } from "../src/core/chunking.js";

async function markdownFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".md")) out.push(full);
    }
  }
  await walk(dir);
  return out.sort();
}

/** Minimal OKF v0.3 bundle check: reserved files agree with sections 8/9, every other concept has a type. */
async function assertOkfBundle(root: string, repoRoot: string): Promise<{ concepts: number; reserved: number }> {
  const files = await markdownFiles(root);
  let concepts = 0;
  let reserved = 0;
  for (const file of files) {
    const rel = relative(repoRoot, file).replace(/\\/g, "/");
    const name = rel.split("/").pop();
    const text = await readFile(file, "utf8");
    if (name === "log.md") {
      expect(text.startsWith("---"), `${rel}: log.md has no frontmatter`).toBe(false);
      reserved += 1;
      continue;
    }
    if (name === "index.md") {
      const { data } = parseFrontmatter(text);
      expect(typeof data, `${rel}: index.md frontmatter parses as a mapping`).toBe("object");
      reserved += 1;
      continue;
    }
    expect(isOkfConcept(text), `${rel}: concept needs frontmatter with a non-empty type`).toBe(true);
    const { data } = parseFrontmatter(text);
    expect(frontmatterString(data, "title"), `${rel}: title is recommended`).toBeTruthy();
    expect(frontmatterString(data, "description"), `${rel}: description is recommended`).toBeTruthy();
    concepts += 1;
  }
  return { concepts, reserved };
}

describe("repository knowledge bundles conform to OKF v0.3", () => {
  const repoRoot = process.cwd();

  it("docs/ is an OKF bundle with typed concepts", async () => {
    const index = await readFile(join(repoRoot, "docs", "index.md"), "utf8");
    expect(okfVersion(index)).toBe("0.3");
    const counts = await assertOkfBundle(join(repoRoot, "docs"), repoRoot);
    expect(counts.concepts).toBeGreaterThanOrEqual(2);
    expect(counts.reserved).toBe(1);
  });

  it("context/notes/ is an OKF bundle with typed concepts", async () => {
    const index = await readFile(join(repoRoot, "context", "notes", "index.md"), "utf8");
    expect(okfVersion(index)).toBe("0.3");
    const counts = await assertOkfBundle(join(repoRoot, "context", "notes"), repoRoot);
    expect(counts.concepts).toBeGreaterThanOrEqual(1);
    expect(counts.reserved).toBe(1);
  });
});
