# context-router

Local-first context router MCP. One small server, one committed manifest, one derived index, plus query-time adapters for code graphs and library docs.

- **Manifest = intent.** `context.index.yaml` declares sources, visibility, chunking, embedding recipe and fusion weights. Commit it.
- **Index = derived.** `.context/router.db` (Turso Database: Tantivy BM25 + native vectors) is rebuilt from the manifest. Gitignore it.
- **Retrieval = hybrid.** BM25 + cosine similarity fused with Reciprocal Rank Fusion, token budget, citations.
- **Profiles = privacy.** `private` sees everything and can remember notes; `public` only sees `public` sources and has no write tools.
- **Adapters = structure and live docs.** `context_trace` delegates symbol traces to `codebase-memory-mcp`; `context_docs` queries versioned library docs through `neuledge/context`. Web fetching uses Firecrawl Local.
- **Knowledge = OKF.** Memory markdown can be an Open Knowledge Format v0.3 bundle: typed concepts, `index.md` navigation, `log.md` history. The indexer skips reserved files and `context_remember` writes conformant concepts.

## Quick start

Requires Node.js >= 22. Works on Windows, macOS and Linux.

```bash
npm install
npm run sync                              # rebuilds .context/router.db from context.index.yaml
npm run dev -- search "reciprocal rank fusion"
npm run dev -- health
npm run dev -- remember --title "Cache TTL" --content "Web sources expire after 14 days."
npm run dev -- docs zod "coerce string"   # adapter: neuledge/context
npm run dev -- trace rrfFuse --direction inbound --depth 2   # adapter: codebase-memory-mcp
npm run eval                              # hit@k and MRR over 20 EN + ES questions
npm run bakeoff -- --out eval/bakeoff-results.json           # compare embedding models
```

`sync` embeds with the model declared in the manifest (transformers.js downloads it once into its cache) and fetches web sources with `firecrawl-local scrape <url> --markdown` using `FIRECRAWL_CLOUD=off`. If the binary is missing or a fetch fails, that URL is reported as pending and the last good copy stays searchable. Local sources still index.

Adapter prerequisites (once per machine):

```bash
# Code graph: index this repo with CBM using the project name declared in the manifest
codebase-memory-mcp cli index_repository --repo-path . --mode fast --name context-router-demo

# Library docs: install the packages listed in the manifest
context install npm/zod
```

The manifest's `library-docs` source sets `home: .cache/context-home` so this repo's demo does not touch your global `~/.context`. Drop `home` to use the packages already installed in your home directory, and adjust `libraries` to the allow-list you want.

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
      "args": ["C:/path/to/context-router/dist/mcp/server.js"],
      "env": { "CONTEXT_PROFILE": "private" }
    }
  }
}
```

Use `"CONTEXT_PROFILE": "public"` for subagents or sessions that must only see public sources. In dev, `npx tsx src/mcp/server.ts` works the same.

| Tool | Registered for | What it does |
| --- | --- | --- |
| `context_search` | both profiles | Hybrid search with `query`, optional `scope` (`auto`, `memory`, `web`), `limit`, `budget_tokens`. Returns cited chunks and notes. |
| `context_health` | both profiles | What is indexed, from which manifest hash, with which embedding recipe, what is pending or stale, which adapters are declared and wired. Filtered by profile. |
| `context_sync` | both profiles | Incremental, idempotent refresh from the manifest. In `public` profile only public sources are read. |
| `context_remember` | `private` only | Writes a private OKF concept to `context/notes/` and indexes it. |
| `context_docs` | profiles that can see a public/wired `library_docs` adapter | `library`, `topic`, optional `version`, `limit`, `budget_tokens`. Enforces the manifest library allow-list; returns sections with source paths. |
| `context_trace` | profiles that can see a wired `code_graph` adapter | `symbol`, optional `direction` (`inbound` = callers, `outbound` = callees, `both`), `depth` 1–15. Proxies `codebase-memory-mcp trace_path`. |

With the default manifest: **private = 6 tools, public = 4 tools** (`context_docs`, `context_health`, `context_search`, `context_sync`). The private code graph is invisible to the public profile.

Environment variables: `CONTEXT_PROFILE` (`private` default), `CONTEXT_MANIFEST` (`context.index.yaml`), `CONTEXT_DB` (`.context/router.db`), `FIRECRAWL_LOCAL_BIN`, `CBM_BIN`, `NEULEDGE_CONTEXT_BIN`, `TRANSFORMERS_CACHE_DIR` or `HF_HOME`, `HF_HUB_OFFLINE=1`.

## The manifest

One committed YAML file. See [context.index.yaml](context.index.yaml) for a complete example.

| Field | Meaning |
| --- | --- |
| `project` | Name shown in health output. |
| `embedding.provider` | `transformers` (local ONNX model via `@huggingface/transformers`) or `hash` (tests/offline). |
| `embedding.model`, `dims`, `dtype`, `normalize`, `pooling` | Embedding recipe. `dims` must match the model; a mismatch fails loudly. Pooling: `mean`, `cls`, `first_token`, `eos`, `last_token` or `none`. |
| `embedding.queryPrefix`, `passagePrefix` | Optional instruction/label prefixes for asymmetric or instruction-tuned models. |
| `chunker.maxTokens`, `overlapTokens` | Markdown section size ceiling and overlap when splitting oversized sections. |
| `index.rrfK`, `lexicalWeight`, `vectorWeight`, `minVectorSimilarity` | Fusion settings; vector hits below the similarity floor are dropped. |
| `sources[].kind` | `memory` (markdown globs in the repo), `web` (URLs fetched with TTL), or adapter kinds `code_graph`, `library_docs`, `public_code` (delegated to external tools; not indexed here). |
| `sources[].visibility` | `private` or `public`. Enforced in SQL, in core, at the MCP tool surface, and for adapters. |
| Adapter options | `code_graph`: `project` (CBM project name). `library_docs`: `libraries` (allow-list; omit to allow any installed package), `home` (optional HOME for the child process, resolved from the repo root). |

The manifest hash identifies the recipe. If the manifest changes, `context_health` reports `manifestSynced: false` until the next `sync`; search results carry a staleness note. Changing the embedding model or `dims` drops the derived tables and rebuilds on the next `sync`.

## Adapters (query-time)

Adapters are not copied into the index. The router validates the request against the manifest and calls a CLI without a shell:

- `codebase-memory-mcp`: runs `cli --quiet trace_path --project <project> --function-name <symbol> --direction <d> --depth <n> --format json` and parses JSON even if log lines surround it. On Windows the adapter resolves the JS entry next to `node.exe`; override with `CBM_BIN`.
- `neuledge/context`: runs `context query <library>[@<version>] <topic>` and normalizes `{ library, version, results[] }`. `HOME`/`USERPROFILE` are overridden only when `home` is set in the manifest. Override the binary with `NEULEDGE_CONTEXT_BIN`.
- Failures surface as MCP tool errors with the CLI's message. Limits: 10 docs sections, default 3, token budget default 2000 (estimated ~4 chars/token).
- `public_code` sources are declared only; no adapter yet.

## Embedding bake-off

`npm run bakeoff` indexes `docs/` + `context/notes/` once per candidate with the same chunker, RRF settings and 20 questions (8 English, 12 Spanish from the SubQ intern), then reports hit@5 and MRR. Results are stored in [eval/bakeoff-results.json](eval/bakeoff-results.json); timings are with a warm model cache and exclude download.

| Candidate | Model | Dims | hit@5 | MRR | EN | ES | avg tokens | s |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| minilm-l6-en | Xenova/all-MiniLM-L6-v2 | 384 | 75.0% | 0.558 | 8/8 | 7/12 | 322 | 0.6 |
| multilingual-minilm | Xenova/paraphrase-multilingual-MiniLM-L12-v2 | 384 | 100.0% | 0.771 | 8/8 | 12/12 | 594 | 0.9 |
| bge-m3 | Xenova/bge-m3 | 1024 | 100.0% | 0.804 | 8/8 | 12/12 | 773 | 2.0 |
| **embeddinggemma-2** | onnx-community/embeddinggemma-2-ONNX | 768 | **100.0%** | **0.829** | 8/8 | 12/12 | 773 | 6.5 |
| qwen3-embedding-0.6b | onnx-community/Qwen3-Embedding-0.6B-ONNX | 1024 | 100.0% | 0.823 | 8/8 | 12/12 | 773 | 3.1 |
| f2llm-v2-0.6b | onnx-community/F2LLM-v2-0.6B-ONNX | 1024 | 100.0% | 0.767 | 8/8 | 12/12 | 744 | 4.1 |

Reading: every multilingual candidate solves the cross-lingual queries; the English-only MiniLM baseline misses 5 of 12 Spanish questions. `embeddinggemma-2` has the best MRR and is the default in `context.index.yaml` (Apache-2.0, 768 dims, ~314 MB q8). The lighter choice is `paraphrase-multilingual-MiniLM-L12-v2` (~118 MB). These numbers come from a 20-question set: re-run the bake-off with your own questions before switching.

`npm run eval` on the full default index (memory + cached web pages, `embeddinggemma-2`): **18/20 hit@5 (90.0%), MRR 0.760** — EN 7/8, ES 11/12. The two misses (`adr-adapters` and `es-10`) are outranked by cached web pages or paraphrase near-matches; the memory-only bake-off has no such competition.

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
2. `memory`: expands globs, hashes files (SHA-256), skips unchanged ones, re-chunks and re-embeds changed ones, deletes chunks of removed files. Reserved OKF files inside a bundle are skipped.
3. `web`: skips URLs fetched within `ttlDays`; re-fetches otherwise; unchanged content only refreshes `fetched_at`; failed fetches are reported as pending and keep the last good copy.
4. Each file is replaced in one transaction (files row + chunks + FTS rows). No partial file state is visible.
5. Changing the embedding model or dimensions drops the derived tables and forces a rebuild.
6. `public` profile only reads public sources and never prunes private files.

## Layout

```
src/core/        pure domain: manifest, chunking, ranking, router, ports (no DB/MCP/adapters imports)
src/adapters/    TursoStore, Transformers/Hash embedder, Firecrawl Local fetcher, CBM + neuledge CLI adapters, runCli
src/mcp/         MCP server (6 tools in private, 4 in public, profile-filtered)
src/cli/         sync, search, docs, trace, health, remember, serve, eval
src/compose.ts   composition root (wires store, embedder, web fetcher and adapters)
src/eval/        retrieval eval runner + embedding bake-off runner
tests/           unit + integration tests (TursoStore, adapters with CLI fixtures, privacy canaries, MCP over in-memory transport, OKF conformance)
docs/, context/  OKF bundles indexed by the default manifest
eval/            questions.yaml (20 EN + ES questions), bakeoff.yaml, bakeoff-results.json
```

## What V0 does not do

- No code chunking inside this index; code structure belongs to `codebase-memory-mcp` via `context_trace`.
- No `public_code` adapter yet (declared only).
- No reranker; fusion is RRF with a similarity floor.
- Token counts are estimated (~4 chars per token), not tokenizer-exact.
- OKF trust fields (`verified`, `stale_after`, `status`), links and attested computations are not indexed or surfaced yet.
- Bake-off covers memory sources only; cached web pages are excluded from the comparison.

## Development

```bash
npm test            # 41 tests, < 2s
npm run typecheck
npm run build
```

Working rules for agents and humans are in [AGENTS.md](AGENTS.md).
