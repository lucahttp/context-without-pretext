import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseDocument } from "yaml";
import { z } from "zod";
import { sha256Hex } from "./hashing.js";
import type { AdapterSource, Manifest, SourceDecl } from "./types.js";

export class ManifestError extends Error {}

const visibility = z.enum(["private", "public"]);

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export const embeddingSchema = z.object({
  provider: z.enum(["transformers", "hash"]),
  model: z.string().min(1),
  dims: z.number().int().min(1).max(65536),
  dtype: z.string().min(1).optional(),
  normalize: z.boolean().optional(),
  pooling: z.enum(["mean", "cls", "none", "first_token", "eos", "last_token"]).optional(),
  queryPrefix: z.string().optional(),
  passagePrefix: z.string().optional(),
});

const chunkerSchema = z.object({
  maxTokens: z.number().int().min(32).max(8000).optional(),
  overlapTokens: z.number().int().min(0).max(2048).optional(),
});

const indexSchema = z.object({
  rrfK: z.number().int().min(1).max(10000).optional(),
  lexicalWeight: z.number().min(0).max(1).optional(),
  vectorWeight: z.number().min(0).max(1).optional(),
  minVectorSimilarity: z.number().min(0).max(1).optional(),
  rerank: z
    .object({
      model: z.string().min(1),
      dtype: z.string().min(1).optional(),
      topN: z.number().int().min(2).max(100).optional(),
    })
    .optional(),
});

const memorySchema = z.object({
  id: z.string().min(1),
  kind: z.literal("memory"),
  visibility,
  paths: z.array(z.string().min(1)).min(1),
});

const webSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("web"),
  visibility,
  urls: z.array(z.string().refine(isHttpUrl, "must be an http(s) URL")).min(1),
  ttlDays: z.number().int().min(1).max(3650).optional(),
});

const codeSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("code"),
  visibility,
  paths: z.array(z.string().min(1)).min(1),
});

const repoSlug = z.string().regex(/^[\w.-]+\/[\w.-]+$/, "must be owner/name");

const publicCodeSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("public_code"),
  visibility,
  adapter: z.literal("github-raw").optional(),
  repo: repoSlug,
  ref: z.string().min(1),
  paths: z.array(z.string().min(1)).min(1),
  ttlDays: z.number().int().min(1).max(3650).optional(),
});

const adapterSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["library_docs", "code_graph"]),
    visibility,
    adapter: z.string().min(1),
  })
  .catchall(z.unknown());

const sourceSchema = z.discriminatedUnion("kind", [
  memorySchema,
  webSchema,
  codeSchema,
  publicCodeSchema,
  adapterSchema,
]);

const inputSchema = z.object({
  version: z.literal(1),
  project: z.string().min(1),
  embedding: embeddingSchema,
  chunker: chunkerSchema.optional(),
  index: indexSchema.optional(),
  sources: z.array(sourceSchema).min(1),
  resolved: z.record(z.string(), z.unknown()).optional(),
});

export function parseManifest(raw: unknown): Manifest {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new ManifestError(`Invalid manifest: ${issues}`);
  }
  const data = parsed.data;
  const seen = new Set<string>();
  const sources: SourceDecl[] = data.sources
    .map((source): SourceDecl => {
      if (seen.has(source.id)) throw new ManifestError(`Duplicate source id: ${source.id}`);
      seen.add(source.id);
      if (source.kind === "memory") {
        return { id: source.id, kind: "memory", visibility: source.visibility, paths: source.paths };
      }
      if (source.kind === "web") {
        return {
          id: source.id,
          kind: "web",
          visibility: source.visibility,
          urls: source.urls,
          ttlDays: source.ttlDays ?? 14,
        };
      }
      if (source.kind === "code") {
        return { id: source.id, kind: "code", visibility: source.visibility, paths: source.paths };
      }
      if (source.kind === "public_code") {
        return {
          id: source.id,
          kind: "public_code",
          adapter: "github-raw",
          visibility: source.visibility,
          repo: source.repo,
          ref: source.ref,
          paths: source.paths,
          ttlDays: source.ttlDays ?? 7,
        };
      }
      const { id, kind, visibility: vis, adapter, ...rest } = source;
      const options = Object.keys(rest).length > 0 ? (rest as Record<string, unknown>) : undefined;
      return { id, kind, visibility: vis, adapter, ...(options ? { options } : {}) } as AdapterSource;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const chunker = {
    maxTokens: data.chunker?.maxTokens ?? 384,
    overlapTokens: data.chunker?.overlapTokens ?? 48,
  };
  if (chunker.overlapTokens >= chunker.maxTokens) {
    throw new ManifestError("chunker.overlapTokens must be smaller than chunker.maxTokens");
  }

  const index = {
    rrfK: data.index?.rrfK ?? 60,
    lexicalWeight: data.index?.lexicalWeight ?? 0.4,
    vectorWeight: data.index?.vectorWeight ?? 0.6,
    minVectorSimilarity: data.index?.minVectorSimilarity ?? 0.2,
    ...(data.index?.rerank
      ? {
          rerank: {
            model: data.index.rerank.model,
            ...(data.index.rerank.dtype ? { dtype: data.index.rerank.dtype } : {}),
            topN: data.index.rerank.topN ?? 20,
          },
        }
      : {}),
  };
  if (index.lexicalWeight + index.vectorWeight <= 0) {
    throw new ManifestError("index.lexicalWeight and index.vectorWeight cannot both be zero");
  }

  return {
    version: 1,
    project: data.project,
    embedding: {
      provider: data.embedding.provider,
      model: data.embedding.model,
      dims: data.embedding.dims,
      ...(data.embedding.dtype ? { dtype: data.embedding.dtype } : {}),
      ...(data.embedding.normalize !== undefined ? { normalize: data.embedding.normalize } : {}),
      ...(data.embedding.pooling ? { pooling: data.embedding.pooling } : {}),
      ...(data.embedding.queryPrefix !== undefined ? { queryPrefix: data.embedding.queryPrefix } : {}),
      ...(data.embedding.passagePrefix !== undefined ? { passagePrefix: data.embedding.passagePrefix } : {}),
    },
    chunker,
    index,
    sources,
  };
}

export function manifestHash(manifest: Manifest): string {
  return sha256Hex(JSON.stringify(manifest));
}

export interface LoadedManifest {
  manifest: Manifest;
  manifestPath: string;
  rootDir: string;
  hash: string;
}

export async function loadManifest(manifestPath: string): Promise<LoadedManifest> {
  const abs = resolve(manifestPath);
  let text: string;
  try {
    text = await readFile(abs, "utf8");
  } catch (err) {
    throw new ManifestError(`Cannot read manifest ${abs}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const doc = parseDocument(text, { prettyErrors: true });
  if (doc.errors.length > 0) {
    throw new ManifestError(`YAML error in ${abs}: ${doc.errors[0]?.message ?? "unknown error"}`);
  }
  const manifest = parseManifest(doc.toJS());
  return { manifest, manifestPath: abs, rootDir: dirname(abs), hash: manifestHash(manifest) };
}
