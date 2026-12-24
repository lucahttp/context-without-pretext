import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parse } from "yaml";
import { manifestHash, parseManifest } from "./manifest.js";
import type { Manifest } from "./types.js";

/** Starter manifest written by `context-without-pretext init` and used in memory when no manifest file exists yet. */
export const STARTER_MANIFEST_YAML = `# context.index.yaml - starter manifest written by \`context-without-pretext init\`.
# Commit this file. The index it describes (.context/index.db) is derived and gitignored.
version: 1
project: my-project

embedding:
  provider: transformers
  model: Xenova/paraphrase-multilingual-MiniLM-L12-v2 # 384 dims, ~118 MB q8, multilingual
  dtype: q8
  dims: 384
  normalize: true
  pooling: mean

chunker:
  maxTokens: 384
  overlapTokens: 48

index:
  rrfK: 60
  lexicalWeight: 0.4
  vectorWeight: 0.6
  minVectorSimilarity: 0.2
  # Optional cross-encoder rerank (better MRR, slower on CPU). Uncomment to enable:
  # rerank:
  #   model: onnx-community/bge-reranker-v2-m3-ONNX
  #   dtype: q8
  #   topN: 20

sources:
  - id: memory
    kind: memory
    visibility: private
    paths:
      - "*.md"
      - "docs/**/*.md"
      - "context/notes/**/*.md"

  - id: code
    kind: code
    visibility: private
    paths:
      - "src/**/*.ts"
      - "src/**/*.tsx"
      - "src/**/*.js"
      - "src/**/*.jsx"
      - "src/**/*.py"
      - "packages/*/src/**/*.ts"
      - "packages/*/src/**/*.tsx"
      - "packages/*/src/**/*.js"
      - "packages/*/src/**/*.py"
      - "lib/**/*.ts"
      - "lib/**/*.js"
      - "lib/**/*.py"
      - "app/**/*.ts"
      - "app/**/*.tsx"
      - "app/**/*.py"

  # Web pages fetched with Firecrawl Local and cached with a TTL:
  # - id: web
  #   kind: web
  #   visibility: public
  #   ttlDays: 14
  #   urls:
  #     - https://example.com/docs

  # Pinned public repositories (GitHub raw API, read-only, cited as gh:owner/repo@ref:path):
  # - id: public-code
  #   kind: public_code
  #   visibility: public
  #   adapter: github-raw
  #   repo: owner/name
  #   ref: v1.2.3
  #   paths: ["README.md", "src/**/*.ts"]
  #   ttlDays: 7

  # Query-time adapters (need their CLIs installed and configured):
  # - id: code-graph
  #   kind: code_graph
  #   visibility: private
  #   adapter: codebase-memory-mcp
  #   project: my-project
  # - id: library-docs
  #   kind: library_docs
  #   visibility: public
  #   adapter: neuledge-context
  #   libraries: [zod]
`;

export function starterManifest(): Manifest {
  return parseManifest(parse(STARTER_MANIFEST_YAML));
}

export function starterManifestHash(): string {
  return manifestHash(starterManifest());
}

export async function writeStarterManifest(
  path: string,
  options: { force?: boolean } = {},
): Promise<{ written: boolean; path: string }> {
  if (existsSync(path) && !options.force) return { written: false, path };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, STARTER_MANIFEST_YAML, "utf8");
  return { written: true, path };
}
