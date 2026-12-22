import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TreeSitterCodeChunker } from "../src/adapters/tree-sitter-code.js";
import { chunkPlainText, isMarkdownPath, languageForPath } from "../src/core/code.js";
import { createTestProject, defaultManifest } from "./helpers.js";

const CFG = { maxTokens: 200, overlapTokens: 20 };

describe("code helpers", () => {
  it("maps extensions to languages", () => {
    expect(languageForPath("src/a.ts")).toBe("typescript");
    expect(languageForPath("App.TSX")).toBe("tsx");
    expect(languageForPath("x.mjs")).toBe("javascript");
    expect(languageForPath("script.py")).toBe("python");
    expect(languageForPath("README.md")).toBeUndefined();
    expect(isMarkdownPath("docs/a.mdx")).toBe(true);
  });

  it("chunkPlainText packs lines within the token ceiling", () => {
    const drafts = chunkPlainText(`line one\nline two\n${"x".repeat(2000)}`, CFG, "file.txt");
    expect(drafts.length).toBeGreaterThan(1);
    for (const draft of drafts) expect(draft.tokens).toBeLessThanOrEqual(CFG.maxTokens);
    expect(drafts.every((draft) => draft.title === "file.txt")).toBe(true);
    expect(chunkPlainText("   ", CFG, "t")).toEqual([]);
  });
});

describe("TreeSitterCodeChunker", () => {
  const chunker = new TreeSitterCodeChunker();

  it("extracts TypeScript top-level symbols (exported declarations, classes, consts)", async () => {
    const source = [
      "import { z } from 'zod';",
      "export interface Foo { a: number }",
      "export type Bar = string;",
      "export class Store {",
      "  save(x: number) { return x; }",
      "}",
      "export function top(a: number) { return a + 1; }",
      "export const arrow = (x: number) => x * 2;",
      "const helper = 42;",
    ].join("\n");
    const drafts = await chunker.chunk({ path: "src/models.ts", language: "typescript", source, cfg: CFG });
    expect(drafts.map((draft) => draft.title)).toEqual(["Foo", "Bar", "Store", "top", "arrow", "helper"]);
    const top = drafts.find((draft) => draft.title === "top")!;
    expect(top.content).toContain("export function top");
    expect(top.content).toContain("return a + 1");
    expect(drafts.find((draft) => draft.title === "Store")!.content).toContain("save(x: number)");
    expect(drafts.every((draft) => draft.seq === drafts.indexOf(draft))).toBe(true);
  });

  it("extracts TSX components and decorated Python definitions", async () => {
    const tsxDrafts = await chunker.chunk({
      path: "App.tsx",
      language: "tsx",
      source: "export function App() { return <div>hi</div>; }\nexport const Btn = () => <button />;\n",
      cfg: CFG,
    });
    expect(tsxDrafts.map((draft) => draft.title)).toEqual(["App", "Btn"]);

    const python = [
      "@decorator",
      "def wrapped():",
      "    return 1",
      "",
      "class Store:",
      "    def save(self, x):",
      "        return x",
      "",
      "def top(a):",
      "    return a + 1",
      "",
    ].join("\n");
    const pyDrafts = await chunker.chunk({ path: "store.py", language: "python", source: python, cfg: CFG });
    expect(pyDrafts.map((draft) => draft.title)).toEqual(["wrapped", "Store", "top"]);
    expect(pyDrafts[0]!.content).toContain("@decorator");
    expect(pyDrafts[1]!.content).toContain("def save");
  });

  it("falls back to plain chunks for unknown grammars, syntax errors and oversized symbols", async () => {
    const unknown = await chunker.chunk({ path: "notes.txt", language: "text", source: "hello\nworld", cfg: CFG });
    expect(unknown.map((draft) => draft.title)).toEqual(["notes.txt"]);

    const broken = await chunker.chunk({ path: "bad.ts", language: "typescript", source: "export function broken( {", cfg: CFG });
    expect(broken.length).toBeGreaterThan(0);
    expect(broken.every((draft) => draft.tokens <= CFG.maxTokens)).toBe(true);

    const big = await chunker.chunk({
      path: "big.ts",
      language: "typescript",
      source: `export function big() {\n${"  const x = 1;\n".repeat(200)}}\n`,
      cfg: CFG,
    });
    expect(big.length).toBeGreaterThan(1);
    expect(big.every((draft) => draft.title === "big" && draft.tokens <= CFG.maxTokens)).toBe(true);
  });
});

describe("code sources in the router", () => {
  it("indexes private code, searches by scope and is invisible to the public profile", async () => {
    const project = await createTestProject({
      files: {
        "src/math.ts": "export function addNumbers(a: number, b: number) { return a + b; }\nexport const MAGIC = 42;\n",
        "docs/guide.md": "# Guide\n\nunrelatedprose about code.\n",
      },
      manifest: defaultManifest({
        sources: [
          { id: "code", kind: "code", visibility: "private", paths: ["src/**/*.ts"] },
          { id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] },
        ],
      }),
    });
    const owner = await project.open("private");
    const report = await owner.sync();
    expect(report.indexedFiles).toBe(2);
    const codeHits = await owner.search({ query: "addNumbers", scope: "code" });
    expect(codeHits.hits[0]).toMatchObject({ kind: "code", path: "src/math.ts", title: "addNumbers" });
    expect(codeHits.hits[0]!.content).toContain("return a + b");
    const anyScope = await owner.search({ query: "MAGIC" });
    expect(anyScope.hits.some((hit) => hit.title === "MAGIC")).toBe(true);

    expect((await owner.sync()).indexedFiles).toBe(0);
    await project.write("src/math.ts", "export function addNumbers(a: number, b: number) { return a + b + 1; }\n");
    const third = await owner.sync();
    expect(third.indexedFiles).toBe(1);
    expect(third.removedFiles).toBe(0);
    await owner.close();

    const publicRouter = await project.open("public");
    expect((await publicRouter.search({ query: "addNumbers", scope: "code" })).hits).toEqual([]);
    const publicSync = await publicRouter.sync();
    expect(publicSync.indexedFiles).toBe(0);
    await publicRouter.close();
  });

  it("never indexes files matched outside the repository root", async () => {
    const project = await createTestProject({
      files: { "docs/inside.md": "# Inside\n\ninsidetoken content.\n" },
    });
    const outsideName = `outside-${Date.now()}`;
    const outsideDir = join(project.dir, "..", outsideName);
    await mkdir(outsideDir, { recursive: true });
    await writeFile(join(outsideDir, "secret.md"), "# Secret\n\noutsidetoken content.\n", "utf8");
    await project.writeManifest(
      defaultManifest({
        sources: [
          { id: "memory", kind: "memory", visibility: "private", paths: [`../${outsideName}/**/*.md`, "docs/**/*.md"] },
        ],
      }),
    );
    const router = await project.open("private");
    await router.sync();
    const health = await router.health();
    expect(health.files.map((file) => file.path)).toEqual(["docs/inside.md"]);
    expect((await router.search({ query: "outsidetoken" })).hits).toEqual([]);
    expect((await router.search({ query: "insidetoken" })).hits.length).toBeGreaterThan(0);
    await router.close();
  });
});
