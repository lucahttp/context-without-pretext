import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { glob } from "tinyglobby";
import { buildGraph, type GraphConceptInput, type GraphData } from "../core/graph.js";
import { loadManifest } from "../core/manifest.js";
import { starterManifest } from "../core/starter.js";
import type { Manifest, Profile } from "../core/types.js";
import { renderGraphHtml } from "../graph/html.js";

const MEMORY_IGNORE = ["**/node_modules/**", "**/.git/**", "**/.context/**", "**/dist/**"];

export interface GenerateGraphOptions {
  /** Manifest path; when omitted, ./context.index.yaml or the built-in starter is used. */
  manifestPath?: string;
  /** Output HTML file. Defaults to .context/graph.html next to the manifest. */
  outPath?: string;
  profile?: Profile;
  now?: Date;
}

export interface GenerateGraphResult {
  data: GraphData;
  html: string;
  outputPath: string;
  manifestPath: string;
  rootDir: string;
}

export async function loadGraphConcepts(
  manifest: Manifest,
  rootDir: string,
  profile: Profile,
): Promise<GraphConceptInput[]> {
  const realRoot = await realpath(rootDir);
  const insideRoot = (realPath: string): boolean => {
    const rel = relative(realRoot, realPath);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  };
  const seen = new Set<string>();
  const concepts: GraphConceptInput[] = [];

  for (const source of manifest.sources) {
    if (source.kind !== "memory") continue;
    if (profile === "public" && source.visibility !== "public") continue;
    const matched = await glob(source.paths, {
      cwd: rootDir,
      onlyFiles: true,
      dot: false,
      ignore: MEMORY_IGNORE,
    });
    const inside: string[] = [];
    for (const rawPath of [...new Set(matched.map((path) => path.replace(/\\/g, "/")))].sort()) {
      const real = await realpath(join(rootDir, rawPath)).catch(() => null);
      if (!real || !insideRoot(real)) continue;
      inside.push(rawPath);
    }
    for (const relPath of inside) {
      if (seen.has(relPath)) continue;
      // OKF reserves index.md (navigation) and log.md (history) inside a bundle.
      const base = basename(relPath);
      if (base === "index.md" || base === "log.md") continue;
      const content = await readFile(join(rootDir, relPath), "utf8");
      seen.add(relPath);
      concepts.push({ path: relPath, content, sourceId: source.id, visibility: source.visibility });
    }
  }
  return concepts;
}

export async function generateGraph(options: GenerateGraphOptions = {}): Promise<GenerateGraphResult> {
  const profile: Profile = options.profile ?? "private";
  const defaultManifest = resolve(options.manifestPath ?? "context.index.yaml");
  let manifest: Manifest;
  let manifestPath: string;
  let rootDir: string;
  if (options.manifestPath === undefined && !existsSync(defaultManifest)) {
    manifest = starterManifest();
    manifestPath = defaultManifest;
    rootDir = dirname(defaultManifest);
  } else {
    const loaded = await loadManifest(defaultManifest);
    manifest = loaded.manifest;
    manifestPath = loaded.manifestPath;
    rootDir = loaded.rootDir;
  }

  const concepts = await loadGraphConcepts(manifest, rootDir, profile);
  const data = buildGraph(manifest, concepts, { profile, ...(options.now ? { now: options.now } : {}) });
  const html = renderGraphHtml(data);
  const outputPath = resolve(options.outPath ?? join(rootDir, ".context", "graph.html"));
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, html, "utf8");
  return { data, html, outputPath, manifestPath, rootDir };
}
