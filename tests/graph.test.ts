import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { generateGraph, loadGraphConcepts } from "../src/cli/graph.js";
import { buildGraph, extractUrls, type GraphConceptInput } from "../src/core/graph.js";
import { parseManifest } from "../src/core/manifest.js";
import { renderGraphHtml } from "../src/graph/html.js";

const tempDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "context-without-pretext-graph-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function manifest(overrides: Record<string, unknown> = {}) {
  return parseManifest({
    version: 1,
    project: "videosia-knowledge",
    embedding: { provider: "hash", model: "hash-test", dims: 256 },
    sources: [
      { id: "ideas", kind: "memory", visibility: "private", paths: ["docs/ideas/**/*.md", "context/notes/**/*.md"] },
      { id: "fuentes", kind: "memory", visibility: "public", paths: ["docs/fuentes/**/*.md"] },
      { id: "fuentes-privadas", kind: "memory", visibility: "private", paths: ["docs/privado/**/*.md"] },
      {
        id: "web",
        kind: "web",
        visibility: "public",
        ttlDays: 14,
        urls: ["https://example.test/reel", "https://example.test/tool"],
      },
      {
        id: "public-code",
        kind: "public_code",
        visibility: "public",
        adapter: "github-raw",
        repo: "lucahttp/spatial-workspace",
        ref: "423aa780c6151de630904185c37f03315c0abac5",
        paths: ["src/components/IdeaGraph.tsx"],
      },
      { id: "code-graph", kind: "code_graph", visibility: "private", adapter: "codebase-memory-mcp", project: "demo" },
    ],
    ...overrides,
  });
}

const concepts: GraphConceptInput[] = [
  {
    path: "docs/ideas/hook.md",
    sourceId: "ideas",
    visibility: "private",
    content: [
      "---",
      "type: Idea",
      "title: Gancho en los primeros 3 segundos",
      "description: La acción física arranca en el frame 0.",
      "tags: [ritmo, gancho]",
      "sources: [reels-instagram, https://example.test/tool, missing-source]",
      "---",
      "",
      "# Gancho",
      "",
      "Medido con rea-video: las referencias mueven algo en 0,03 s. Ver https://example.test/reel y https://example.test/otro.",
    ].join("\n"),
  },
  {
    path: "docs/fuentes/reels-instagram.md",
    sourceId: "fuentes",
    visibility: "public",
    content: [
      "---",
      "type: Source",
      "title: Reels de Instagram",
      "description: Catálogo de referencias visuales.",
      "tags: [referencias]",
      "---",
      "",
      "https://www.instagram.com/reel/DgNncIuxUZg/",
    ].join("\n"),
  },
  {
    path: "docs/privado/interna.md",
    sourceId: "fuentes-privadas",
    visibility: "private",
    content: "---\ntype: Reference\ntitle: Fuente interna\ndescription: Solo privada.\n---\n\nContenido privado.",
  },
  {
    path: "context/notes/decision.md",
    sourceId: "ideas",
    visibility: "private",
    content: "---\ntype: Note\ntitle: Decisión privada\ndescription: No debe verse en público.\n---\n\nNota privada.",
  },
  {
    path: "docs/ideas/oculta.md",
    sourceId: "ideas",
    visibility: "private",
    content: "---\ntype: Idea\ntitle: Oculta\ngraph: false\n---\n\nNo va al diagrama.",
  },
];

describe("extractUrls", () => {
  it("deduplicates URLs and strips trailing punctuation", () => {
    expect(extractUrls("Ver https://a.test/x, y (https://b.test/y). Otra vez https://a.test/x.")).toEqual([
      "https://a.test/x",
      "https://b.test/y",
    ]);
  });
});

describe("buildGraph", () => {
  it("builds IDEAS and FUENTES with manifest sources, concepts and resolved links", () => {
    const graph = buildGraph(manifest(), concepts, { profile: "private", now: new Date("2026-12-30T12:00:00Z") });

    expect(graph.project).toBe("videosia-knowledge");
    expect(graph.generatedAt).toBe("2026-12-30T12:00:00.000Z");
    expect(graph.ideas.map((node) => node.title)).toEqual(["Decisión privada", "Gancho en los primeros 3 segundos"]);
    const idea = graph.ideas.find((node) => node.title.startsWith("Gancho"))!;
    expect(idea.family).toBe("idea");
    expect(idea.tags).toEqual(["ritmo", "gancho"]);
    expect(idea.path).toBe("docs/ideas/hook.md");
    expect(idea.excerpt).toContain("rea-video");

    const sourceTitles = graph.sources.map((node) => node.title);
    expect(sourceTitles).toContain("Reels de Instagram");
    expect(sourceTitles).toContain("Fuente interna");
    expect(sourceTitles).toContain("example.test/reel");
    expect(sourceTitles).toContain("example.test/tool");
    expect(sourceTitles).toContain("lucahttp/spatial-workspace@423aa780c6");
    expect(sourceTitles).toContain("code-graph");
    expect(sourceTitles).not.toContain("Oculta");

    const reels = graph.sources.find((node) => node.title === "Reels de Instagram")!;
    const webTool = graph.sources.find((node) => node.url === "https://example.test/tool")!;
    expect(idea.links).toEqual([reels.id, webTool.id]);
    expect(reels.links).toContain(idea.id);
    expect(webTool.links).toContain(idea.id);
    expect(graph.links).toEqual([
      { from: idea.id, to: reels.id },
      { from: idea.id, to: webTool.id },
    ]);
    expect(graph.stats).toEqual({ ideas: 2, sources: 6, links: 2 });
  });

  it("respects the public profile: no private ideas, notes, sources or manifest declarations", () => {
    const graph = buildGraph(manifest(), concepts, { profile: "public" });
    expect(graph.ideas).toEqual([]);
    const titles = graph.sources.map((node) => node.title);
    expect(titles).toEqual(expect.arrayContaining(["Reels de Instagram", "example.test/reel", "example.test/tool"]));
    expect(titles).not.toContain("Fuente interna");
    expect(titles).not.toContain("code-graph");
    expect(graph.links).toEqual([]);
    expect(graph.ideas.every((node) => node.visibility === "public")).toBe(true);
    expect(graph.sources.every((node) => node.visibility === "public")).toBe(true);
  });

  it("keeps duplicate basenames distinct and tolerates plain markdown", () => {
    const graph = buildGraph(
      manifest({ sources: [{ id: "notes", kind: "memory", visibility: "private", paths: ["**/*.md"] }] }),
      [
        { path: "a/nota.md", sourceId: "notes", visibility: "private", content: "---\ntype: Idea\ntitle: Nota A\n---\n\nCuerpo A." },
        { path: "b/nota.md", sourceId: "notes", visibility: "private", content: "---\ntype: Idea\ntitle: Nota B\n---\n\nCuerpo B." },
        { path: "c/plana.md", sourceId: "notes", visibility: "private", content: "# Nota plana\n\nTexto de la nota plana." },
      ],
    );
    expect(graph.ideas.map((node) => node.id).sort()).toEqual(["idea:nota", "idea:nota-2", "idea:plana"]);
    const plain = graph.ideas.find((node) => node.id === "idea:plana")!;
    expect(plain.title).toBe("Nota plana");
    expect(plain.badge).toBe("NOTE");
    expect(plain.description).toContain("Texto de la nota plana");
  });
});

describe("generateGraph", () => {
  it("loads memory concepts, skips reserved OKF files and writes a self-contained HTML diagram", async () => {
    const dir = await tempDir();
    const files: Record<string, string> = {
      "context.index.yaml": stringify(manifest()),
      "docs/index.md": '---\nokf_version: "0.3"\ntitle: Index\n---\n\n# Index',
      "docs/ideas/hook.md": concepts[0]!.content,
      "docs/fuentes/reels-instagram.md": concepts[1]!.content,
      "docs/privado/interna.md": concepts[2]!.content,
      "context/notes/decision.md": concepts[3]!.content,
      "context/notes/index.md": "---\nokf_version: \"0.3\"\n---\n\n# Notes",
      "context/notes/welcome.md": "---\ntype: Note\ntitle: Welcome\ndescription: Nota de bienvenida.\n---\n\nHola.",
    };
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, rel)), { recursive: true });
      await writeFile(join(dir, rel), content, "utf8");
    }
    const outPath = join(dir, "diagram", "idea-y-fuentes.html");
    const result = await generateGraph({
      manifestPath: join(dir, "context.index.yaml"),
      outPath,
      profile: "private",
      now: new Date("2026-12-30T12:00:00Z"),
    });

    expect(existsSync(outPath)).toBe(true);
    expect(result.data.ideas.map((node) => node.title)).toEqual([
      "Decisión privada",
      "Gancho en los primeros 3 segundos",
      "Welcome",
    ]);
    const html = await readFile(outPath, "utf8");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("IDEA Y FUENTES");
    expect(html).toContain("window.__IDEA_GRAPH__ = ");
    expect(html).toContain("Gancho en los primeros 3 segundos");
    expect(html).not.toContain("No va al diagrama.");
    expect(html).not.toContain('"path":"docs/index.md"');
    expect(html).not.toContain('"path":"context/notes/index.md"');

    const publicOut = join(dir, "diagram", "public.html");
    await generateGraph({
      manifestPath: join(dir, "context.index.yaml"),
      outPath: publicOut,
      profile: "public",
    });
    const publicHtml = await readFile(publicOut, "utf8");
    expect(publicHtml).not.toContain("Gancho en los primeros 3 segundos");
    expect(publicHtml).not.toContain("Decisión privada");
    expect(publicHtml).not.toContain("Fuente interna");
    expect(publicHtml).toContain("Reels de Instagram");
  });

  it("falls back to the built-in starter when the default manifest is missing", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "docs"), { recursive: true });
    await writeFile(join(dir, "docs", "note.md"), "---\ntype: Idea\ntitle: Nota suelta\ndescription: En starter.\n---\n\nContenido.", "utf8");
    const previous = process.cwd();
    process.chdir(dir);
    try {
      const result = await generateGraph({ outPath: join(dir, "graph.html"), profile: "private" });
      expect(result.data.project).toBe("my-project");
      expect(result.data.ideas.map((node) => node.title)).toContain("Nota suelta");
    } finally {
      process.chdir(previous);
    }
  });

  it("loadGraphConcepts ignores private sources in the public profile", async () => {
    const dir = await tempDir();
    const files = {
      "docs/ideas/privada.md": "---\ntype: Idea\ntitle: Privada\n---\n\nx",
      "docs/fuentes/publica.md": "---\ntype: Source\ntitle: Pública\n---\n\ny",
      "docs/privado/interna.md": "---\ntype: Source\ntitle: Interna\n---\n\nz",
    };
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, rel)), { recursive: true });
      await writeFile(join(dir, rel), content, "utf8");
    }
    const parsed = manifest();
    const privateConcepts = await loadGraphConcepts(parsed, dir, "private");
    expect(privateConcepts.map((concept) => concept.path).sort()).toEqual([
      "docs/fuentes/publica.md",
      "docs/ideas/privada.md",
      "docs/privado/interna.md",
    ]);
    const publicConcepts = await loadGraphConcepts(parsed, dir, "public");
    expect(publicConcepts.map((concept) => concept.path)).toEqual(["docs/fuentes/publica.md"]);
  });
});

describe("renderGraphHtml", () => {
  it("escapes HTML and script-breaking characters in the embedded payload", () => {
    const graph = buildGraph(
      manifest({ project: "Proyecto </script><img src=x>" }),
      [
        {
          path: "docs/ideas/x.md",
          sourceId: "ideas",
          visibility: "private",
          content: "---\ntype: Idea\ntitle: Cierre </script> & <b>\ndescription: Uno < dos & tres > uno.\n---\n\nCuerpo.",
        },
      ],
    );
    const html = renderGraphHtml(graph);
    expect(html).toContain("Proyecto &lt;/script&gt;&lt;img src=x&gt;");
    expect(html).not.toContain("window.__IDEA_GRAPH__ = " + JSON.stringify(graph));
    expect(html).not.toContain("</script> & <b>");
    expect(html).toContain("Cierre \\u003c/script\\u003e");
    expect(html).toContain("IDEA Y FUENTES · Proyecto &lt;/script&gt;");
  });
});
