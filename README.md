# context-router

Local-first context router MCP. One small server, one committed manifest, one derived index.

- **Manifest = intent.** `context.index.yaml` declares sources, visibility, chunking, embedding recipe and fusion weights. Commit it.
- **Index = derived.** `.context/router.db` (Turso Database: Tantivy BM25 + native vectors) is rebuilt from the manifest. Gitignore it.
- **Retrieval = hybrid.** BM25 + cosine similarity fused with Reciprocal Rank Fusion, token budget, citations.
- **Profiles = privacy.** `private` sees everything and can remember notes; `public` only sees `public` sources and has no write tools.
- **Adapters = structure.** Code graphs, library docs and web fetching stay in their own tools; the manifest declares adapter sources and `sync` reports them as adapters.
- **Knowledge = OKF.** Memory markdown can be an Open Knowledge Format v0.3 bundle: typed concepts, `index.md` navigation, `log.md` history. The indexer skips reserved files and `context_remember` writes conformant concepts.

## Quick start

Requires Node.js >= 22. Works on Windows, macOS and Linux.

```bash
npm install
npm run sync                              # rebuilds .context/router.db from context.index.yaml
npm run dev -- search "reciprocal rank fusion"
npm run dev -- health
npm run dev -- remember --title "Cache TTL" --content "Web sources expire after 14 days."
npm run eval                              # hit@k and MRR over eval/questions.yaml
```

`sync` embeds with the model declared in the manifest (transformers.js downloads it once) and fetches web sources with `firecrawl-local scrape <url> --markdown` using `FIRECRAWL_CLOUD=off`. If the binary is missing or a fetch fails, that URL is reported as pending and the last good copy stays searchable. Everything local still indexes.

Offline demo without downloading a model: copy `context.index.yaml` and set `embedding: { provider: hash, model: hash, dims: 256 }`. Hash embeddings are deterministic feature hashing for tests and offline demos, not semantic search.

```bash
npm run build                             # tsc -> dist/
node dist/cli/index.js search "rrf weights"
```

## MCP server

Build first (`npm run build`) and register `dist/mcp/server.js` as a stdio MCP server:

```json
{
  "mcpServers": {
    "context-router": {
      "command": "node",
      "args": ["dist/mcp/server.js"],
      "env": { "CONTEXT_PROFILE": "private" }
    }
  }
}
```

Use `"CONTEXT_PROFILE": "public"` for subagents or sessions that must only see public sources. In dev, `npx tsx src/mcp/server.ts` works the same.

| Tool | Profile | What it does |
| --- | --- | --- |
| `context_search` | both | Hybrid search with `query`, optional `scope` (`auto`, `memory`, `web`), `limit`, `budget_tokens`. Returns cited chunks and notes. |
| `context_health` | both | What is indexed, from which manifest hash, with which embedding recipe, what is pending or stale. Filtered by profile. |
| `context_sync` | both | Incremental, idempotent refresh from the manifest. In `public` profile only public sources are read. |
| `context_remember` | private only | Writes a private markdown note to `context/notes/` and indexes it. Not registered in the public profile. |

Environment variables: `CONTEXT_PROFILE` (`private` default), `CONTEXT_MANIFEST` (`context.index.yaml`), `CONTEXT_DB` (`.context/router.db`), `FIRECRAWL_LOCAL_BIN`, `TRANSFORMERS_CACHE_DIR` or `HF_HOME`, `HF_HUB_OFFLINE=1`.

## The manifest

One committed YAML file. See [context.index.yaml](context.index.yaml) for a complete example.

| Field | Meaning |
| --- | --- |
| `project` | Name shown in health output. |
| `embedding.provider` | `transformers` (local ONNX model via `@huggingface/transformers`) or `hash` (tests/offline). |
| `embedding.model`, `dims`, `dtype`, `normalize`, `pooling` | Embedding recipe. `dims` must match the model; a mismatch fails loudly. |
| `embedding.queryPrefix`, `passagePrefix` | Optional instruction prefixes for instruction-tuned models. |
| `chunker.maxTokens`, `overlapTokens` | Markdown section size ceiling and overlap when splitting oversized sections. |
| `index.rrfK`, `lexicalWeight`, `vectorWeight`, `minVectorSimilarity` | Fusion settings; vector hits below the similarity floor are dropped. |
| `sources[].kind` | `memory` (markdown globs in the repo), `web` (URLs fetched with TTL), or adapter kinds `library_docs`, `public_code`, `code_graph` (delegated to external tools; not indexed here). |
| `sources[].visibility` | `private` or `public`. Enforced in SQL, in core, and at the MCP tool surface. |

The manifest hash identifies the recipe. If the manifest changes, `context_health` reports `manifestSynced: false` until the next `sync`; search results carry a staleness note.

## Open Knowledge Format (OKF)

OKF is an open, vendor-neutral format from Google Cloud (announced June 2026 as v0.1; the spec now lives at [open-knowledge-format/open-knowledge-format](https://github.com/open-knowledge-format/open-knowledge-format) and is at v0.3). A bundle is a directory of markdown files with YAML frontmatter: every non-reserved `.md` file with a non-empty `type` is a concept; `index.md` (navigation) and `log.md` (history) are reserved; frontmatter may carry `title`, `description`, `tags`, `generated`, `verified`, `status`, `stale_after`, `superseded_by`; links form a graph.

OKF is the content layer; `context.index.yaml` is the retrieval recipe. They complement each other:

- `docs/` and `context/notes/` in this repository are OKF v0.3 bundles (`index.md` with `okf_version: "0.3"`).
- `sync` parses YAML frontmatter, uses `title` as the document title, and skips `index.md`/`log.md` inside an OKF bundle. Outside a bundle those filenames index normally.
- `context_remember` writes an OKF concept (`type: Note`, `title`, `description`, `tags`, `generated: { by: "agent:context-router", at }`).
- `tests/okf.test.ts` checks both bundles for conformance.
- OKF does not define storage, retrieval, embeddings, token budgets or access control. Visibility stays ours (`visibility` + server profiles). Trust tiers, `stale_after` and attested computations are accepted in frontmatter but not surfaced by the router yet.

## How sync works

1. Acquires a cross-process lock (`<db>.lock`, stale after 10 minutes) and serializes in-process calls.
2. `memory`: expands globs, hashes files (SHA-256), skips unchanged ones, re-chunks and re-embeds changed ones, deletes chunks of removed files.
3. `web`: skips URLs fetched within `ttlDays`; re-fetches otherwise; unchanged content only refreshes `fetched_at`; failed fetches are reported as pending and keep the last good copy.
4. Each file is replaced in one transaction (files row + chunks + FTS rows). No partial file state is visible.
5. Changing the embedding model or dimensions drops the derived tables and forces a rebuild.
6. `public` profile only reads public sources and never prunes private files.

## Layout

```
src/core/        pure domain: manifest, chunking, ranking, router, ports (no DB/MCP imports)
src/adapters/    TursoStore, Transformers/Hash embedder, Firecrawl Local fetcher
src/mcp/         MCP server (4 tools, profile-filtered)
src/cli/         sync, search, health, remember, serve, eval
src/compose.ts   composition root
src/eval/        retrieval eval runner
tests/           unit + integration tests (TursoStore, privacy canaries, MCP over in-memory transport)
docs/, context/  sample memory sources indexed by the default manifest
eval/            questions.yaml for `npm run eval`
```

## What V0 does not do

- No code chunking inside this index; code structure belongs to `codebase-memory-mcp` (declared as an adapter).
- Adapter sources (`code_graph`, `library_docs`, `public_code`) are declared and reported, not queried yet.
- No reranker, no embedding-model bake-off in CI (run your own eval set with each candidate).
- Token counts are estimated (~4 chars per token), not tokenizer-exact.
- The default example model `Xenova/all-MiniLM-L6-v2` is tiny and English-centric; for Spanish notes pick a multilingual ONNX model and set `queryPrefix`/`passagePrefix` if the model card asks for them.
- OKF trust fields (`verified`, `stale_after`, `status`), links and attested computations are not indexed or surfaced yet.

## Development

```bash
npm test            # 32 tests, < 2s
npm run typecheck
npm run build
```

Working rules for agents and humans are in [AGENTS.md](AGENTS.md).
