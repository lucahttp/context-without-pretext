# context-router

Local-first context router MCP. One small server, one committed manifest, one derived index, plus query-time adapters for code graphs and library docs.

- **Manifest = intent.** `context.index.yaml` declares sources, visibility, chunking, embedding recipe, fusion, rerank and adapter options. Commit it.
- **Index = derived.** `.context/router.db` (Turso Database: Tantivy BM25 + native vectors) is rebuilt from the manifest. Gitignore it.
- **Retrieval = hybrid.** BM25 + cosine similarity fused with per-kind Reciprocal Rank Fusion, optional cross-encoder rerank, token budget, citations.
- **Profiles = privacy.** `private` sees everything and can remember notes; `public` only sees `public` sources and has no write tools.
- **Four indexed source kinds.** `memory` (markdown docs/notes), `web` (Firecrawl Local with TTL), `code` (tree-sitter symbols), `public_code` (pinned GitHub files via raw API).
- **Adapters = structure and live docs.** `context_trace` delegates symbol traces to `codebase-memory-mcp`; `context_docs` queries versioned library docs through `neuledge/context`.
- **Knowledge = OKF.** Memory markdown can be an Open Knowledge Format v0.3 bundle: typed concepts, `index.md` navigation, `log.md` history, lifecycle (`status`, `stale_after`, `superseded_by`) and trust tiers (`generated`, `verified`).
- **Clone and open.** On MCP start the server checks the manifest hash and rebuilds a missing or stale index in the background (disable with `CONTEXT_AUTO_SYNC=off`).

## Quick start

Requires Node.js >= 22. Works on Windows, macOS and Linux.

```bash
npm install
npm run sync                              # rebuilds .context/router.db from context.index.yaml
npm run dev -- search "reciprocal rank fusion"
npm run dev -- search "rrfFuse" --scope code
npm run dev -- health
npm run dev -- remember --title "Cache TTL" --content "Web sources expire after 14 days."
npm run dev -- docs zod "coerce string"   # adapter: neuledge/context
npm run dev -- trace rrfFuse --direction inbound --depth 2   # adapter: codebase-memory-mcp
npm run eval                              # hit@k and MRR over 32 EN + ES questions (docs + code)
npm run bakeoff -- --out eval/bakeoff-results.json           # compare embedding models (24 memory questions)
```

`sync` embeds with the model declared in the manifest (transformers.js downloads it once), chunks code with tree-sitter WASM, and fetches web sources with `firecrawl-local scrape <url> --markdown` (`FIRECRAWL_CLOUD=off`). Remote sources that fail are reported as pending; the last good copy stays searchable. Local sources still index.

Adapter prerequisites (once per machine):

```bash
# Code graph: index this repo with CBM using the project name declared in the manifest
codebase-memory-mcp cli index_repository --repo-path . --mode fast --name context-router-demo

# Library docs: install the packages listed in the manifest
context install npm/zod
```

The manifest's `library-docs` source sets `home: .cache/context-home` so this repo's demo does not touch your global `~/.context`. Drop `home` to use your own packages and adjust `libraries` (allow-list).

Offline demo without downloading a model: copy `context.index.yaml` and set `embedding: { provider: hash, model: hash, dims: 256 }`, and remove `index.rerank`. Hash embeddings are deterministic feature hashing for tests and offline demos, not semantic search.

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
| `context_search` | both profiles | Hybrid search: `query`, optional `scope` (`auto`, `memory`, `web`, `code`, `public_code`), `limit`, `budget_tokens`, `include_deprecated`. Returns cited chunks, trust/staleness flags, ranks and optional `rerankScore`. |
| `context_health` | both profiles | Indexed files/chunks by kind, manifest hash and sync state, embedding and rerank recipe, pending and stale sources, OKF summary (types, status, trust tiers, stale, invalid `stale_after`, superseded), adapters declared and wired. Filtered by profile. |
| `context_sync` | both profiles | Incremental refresh from the manifest. In `public` profile only public sources are read. |
| `context_remember` | `private` only | Writes a private OKF concept to `context/notes/` and indexes it. |
| `context_docs` | profiles that can see a public/wired `library_docs` adapter | `library`, `topic`, optional `version`, `limit`, `budget_tokens`. Enforces the manifest allow-list; returns sections with source paths. |
| `context_trace` | profiles that can see a wired `code_graph` adapter | `symbol`, optional `direction` (`inbound` = callers, `outbound` = callees, `both`), `depth` 1–15. Proxies `codebase-memory-mcp trace_path`. |

With the default manifest: **private = 6 tools, public = 4 tools** (`context_docs`, `context_health`, `context_search`, `context_sync`). Private sources (memory, code, private code graph) are invisible to the public profile.

Environment variables: `CONTEXT_PROFILE` (`private` default), `CONTEXT_MANIFEST` (`context.index.yaml`), `CONTEXT_DB` (`.context/router.db`), `CONTEXT_AUTO_SYNC` (`off`/`0` disables background bootstrap), `FIRECRAWL_LOCAL_BIN`, `CBM_BIN`, `NEULEDGE_CONTEXT_BIN`, `GITHUB_TOKEN`, `TRANSFORMERS_CACHE_DIR` or `HF_HOME`, `HF_HUB_OFFLINE=1`.

## The manifest

One committed YAML file. See [context.index.yaml](context.index.yaml) for a complete example.

| Field | Meaning |
| --- | --- |
| `project` | Name shown in health output. |
| `embedding.provider` | `transformers` (local ONNX model via `@huggingface/transformers`) or `hash` (tests/offline). |
| `embedding.model`, `dims`, `dtype`, `normalize`, `pooling` | Embedding recipe. `dims` must match the model; a mismatch fails loudly. Pooling: `mean`, `cls`, `first_token`, `eos`, `last_token` or `none`. |
| `embedding.queryPrefix`, `passagePrefix` | Optional instruction/label prefixes for asymmetric or instruction-tuned models. |
| `chunker.maxTokens`, `overlapTokens` | Section/symbol size ceiling and overlap. Changing them (or the embedding recipe) drops the derived tables and rebuilds on the next `sync`. |
| `index.rrfK`, `lexicalWeight`, `vectorWeight`, `minVectorSimilarity` | Fusion settings; vector hits below the similarity floor are dropped. |
| `index.rerank` | Optional `{ model, dtype?, topN? }` cross-encoder rerank applied to the top `topN` (default 20) candidates after RRF. Remove the block to go RRF-only. |
| `sources[].kind` | `memory` (markdown globs in the repo), `code` (code globs, chunked by symbol), `web` (URLs fetched with TTL), `public_code` (pinned GitHub files), or adapter kinds `code_graph`, `library_docs` (queried live, not indexed). |
| `sources[].visibility` | `private` or `public`. Enforced in SQL, core, MCP tool surface, reranker input and adapters. |
| `public_code` fields | `repo` (`owner/name`), `ref` (pin a tag or SHA; `main` moves), `paths` (globs), `ttlDays` (default 7). |
| Adapter options | `code_graph`: `project` (CBM project name). `library_docs`: `libraries` (allow-list; omit to allow any installed package), `home` (optional HOME for the child process, resolved from the repo root). |

The manifest hash identifies the recipe. If the manifest changes, `context_health` reports `manifestSynced: false` until the next `sync`; search results carry a staleness note. The MCP server's background bootstrap does that sync for you on start.

## Indexed source kinds

- **`memory`**: markdown files inside the repo (docs, ADRs, notes, OKF bundles). Reserved OKF `index.md`/`log.md` inside a bundle are skipped. Frontmatter feeds OKF metadata (below).
- **`code`**: source files chunked by top-level symbol with `web-tree-sitter` + `@repomix/tree-sitter-wasms` (TypeScript/TSX/JavaScript, Python, Go, Rust, Ruby, Java, C/C++, C#, PHP, Kotlin, Lua, Swift, Elixir, Dart, CSS, Vue, Solidity). Exported declarations, classes, interfaces, type aliases, enums, variable declarators and decorated definitions become chunks named after the symbol. Missing grammars, parse errors (`rootNode.hasError`) and symbol-less files fall back to line chunks. Trees and parsers are deleted after each file.
- **`web`**: pages fetched with Firecrawl Local and cached with `ttlDays`.
- **`public_code`**: pinned public repository files fetched read-only from GitHub (tree listing via the REST API, contents from `raw.githubusercontent.com`). Markdown is chunked as concepts, code with the tree-sitter chunker, and every file is cited as `gh:<owner>/<repo>@<ref>:<path>`. Set `GITHUB_TOKEN` for higher API rate limits. Truncated GitHub trees fail loudly instead of silently indexing a subset. No clone, no checkout, no code execution.

All local globs are resolved with `realpath` and must stay inside the repository root: `../` patterns and symlinks escaping the repo are skipped.

## Retrieval pipeline

1. Lexical (Tantivy BM25, title weight 5) and vector (cosine similarity, floor 0.2) lists are fetched **per indexed kind**.
2. In `auto` scope all kind lists enter one weighted RRF (k = 60, 0.4 lexical, 0.6 vector). With a large code corpus this stops code chunks from flooding prose results, and lets code queries win when only code matches. Scoped searches run a single kind.
3. Ties break in kind order `memory`, `web`, `public_code`, `code`; then `rerank` (if configured) scores the visible candidates `title + content` with a cross-encoder and orders by raw logit. If the reranker fails, RRF order is kept and a note is added.
4. At most 2 chunks with the same `path#title` are kept, then hits are trimmed to `budget_tokens` and returned with citations, ranks, `rerankScore` when present, and OKF flags.

## OKF lifecycle, trust and freshness

OKF is an open, vendor-neutral format from Google Cloud (announced June 2026 as v0.1; the spec now lives at [open-knowledge-format/open-knowledge-format](https://github.com/open-knowledge-format/open-knowledge-format) and is at v0.3). A bundle is a directory of markdown files with YAML frontmatter: every non-reserved `.md` file with a non-empty `type` is a concept; `index.md` (navigation) and `log.md` (history) are reserved; links form a graph. OKF is the content layer; `context.index.yaml` is the retrieval recipe.

- `docs/` and `context/notes/` in this repository are OKF v0.3 bundles. `context_remember` writes an OKF concept (`type: Note`, `title`, `description`, `tags`, `generated: { by, at }`).
- **Status**: `draft`, `stable` (default when absent), `deprecated`, or unknown values treated as not stable. `deprecated` and unknown concepts are excluded from search unless `include_deprecated` / `--include-deprecated` is passed. Each hit carries `status`, `conceptType`, `trust` and `stale` when OKF metadata exists.
- **`superseded_by`**: listed under `health.okf.superseded` (`{ path, supersededBy }`).
- **`stale_after`**: absolute instant; a concept is stale once `now >= stale_after` and stays searchable with `stale: true`. Unparseable values are never fresh and are listed under `health.okf.invalidStaleAfter`.
- **Trust tiers** (OKF v0.3): `verified` events count only when `at >= generated.at` (or when `generated` is absent). No current event = `unverified`; only non-`human:` actors = `machine-confirmed`; any current `human:` actor = `human-reviewed`. Tiers are advisory, never access control.
- `health.okf` summarizes concepts, byType, byStatus, byTrust, stale, invalidStaleAfter and superseded for the active profile.
- `tests/okf.test.ts` checks bundle conformance; `tests/okf-meta.test.ts` checks lifecycle and trust derivation. Trust tiers, `stale_after` and attested computations are still not used for ranking.

## Adapters (query-time)

Adapters are not copied into the index. The router validates the request against the manifest and calls a CLI without a shell:

- `codebase-memory-mcp`: runs `cli --quiet trace_path --project <project> --function-name <symbol> --direction <d> --depth <n> --format json` and parses JSON even when log lines surround it. On Windows the adapter resolves the JS entry next to `node.exe`; override with `CBM_BIN`.
- `neuledge/context`: runs `context query <library>[@<version>] <topic>` and normalizes `{ library, version, results[] }`. `HOME`/`USERPROFILE` are overridden only when `home` is set in the manifest. Override the binary with `NEULEDGE_CONTEXT_BIN`.
- Failures surface as MCP tool errors with the CLI's message. Limits: 10 docs sections (default 3), token budget default 2000 (estimated ~4 chars/token).

## Embedding bake-off

`npm run bakeoff` indexes `docs/` + `context/notes/` once per candidate with the same chunker, RRF settings and 24 memory questions (10 English, 14 Spanish: 12 from the SubQ intern plus 4 OKF lifecycle questions), then reports hit@5 and MRR. Results live in [eval/bakeoff-results.json](eval/bakeoff-results.json); timings are warm-cache and exclude download. Configure candidates in [eval/bakeoff.yaml](eval/bakeoff.yaml).

| Candidate | Model | Dims | hit@5 | MRR | EN | ES | avg tokens | s |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| minilm-l6-en | Xenova/all-MiniLM-L6-v2 | 384 | 75.0% | 0.569 | 10/10 | 8/14 | 443 | 0.7 |
| multilingual-minilm | Xenova/paraphrase-multilingual-MiniLM-L12-v2 | 384 | 100.0% | 0.729 | 10/10 | 14/14 | 744 | 1.0 |
| bge-m3 | Xenova/bge-m3 | 1024 | 100.0% | 0.750 | 10/10 | 14/14 | 829 | 2.5 |
| **embeddinggemma-2** | onnx-community/embeddinggemma-2-ONNX | 768 | **100.0%** | **0.802** | 10/10 | 14/14 | 823 | 7.7 |
| qwen3-embedding-0.6b | onnx-community/Qwen3-Embedding-0.6B-ONNX | 1024 | 100.0% | 0.783 | 10/10 | 14/14 | 814 | 3.3 |
| f2llm-v2-0.6b | onnx-community/F2LLM-v2-0.6B-ONNX | 1024 | 100.0% | 0.703 | 10/10 | 14/14 | 827 | 4.2 |

Reading: the English-only MiniLM baseline misses 6 of 14 Spanish questions; every multilingual candidate solves the set. `embeddinggemma-2` has the best MRR and is the default in `context.index.yaml` (Apache-2.0, 768 dims, ~314 MB q8, prefixes `task: search result | query: ` and `title: none | text: `). The lighter choice is `paraphrase-multilingual-MiniLM-L12-v2` (~118 MB). These are 24 questions: re-run the bake-off with your own set before switching.

### Full-index eval (docs + cached web + code + rerank)

`npm run eval` runs 32 questions (14 English, 18 Spanish, including 8 code-navigation questions) against the default index (tree-sitter code source included, `embeddinggemma-2`):

| Configuration | hit@5 | MRR | EN | ES |
| :--- | ---: | ---: | ---: | ---: |
| RRF only (rerank block removed) | 28/32 (87.5%) | 0.771 | 13/14 | 15/18 |
| + `bge-reranker-v2-m3` q8, topN 20 (default) | **32/32 (100.0%)** | **0.851** | 14/14 (MRR 0.871) | 18/18 (MRR 0.835) |
| + `bge-reranker-v2-m3` q8, topN 10 | 31/32 (96.9%) | 0.844 | 14/14 | 17/18 |

Reranking is CPU-bound: on this machine a 32-question eval takes ~198 s with topN 20 (~6 s/query including one model load) versus ~88 s with topN 10 (~2.7 s/query); RRF-only is instant. Lower `topN` or delete `index.rerank` when latency matters.

## How sync works

1. Acquires a cross-process lock (`<db>.lock`, stale after 10 minutes) and serializes in-process calls.
2. `memory`: globs are contained to the repo root via `realpath`; blocks come from SHA-256 hashes; changed files are re-chunked and re-embedded; deleted files lose their chunks; reserved OKF files are skipped.
3. `code`: same incremental flow, tree-sitter symbol chunks, plain fallback.
4. `web`: skips URLs within `ttlDays`; re-fetches otherwise; unchanged content only refreshes `fetched_at`; failures become pending and keep the last good copy.
5. `public_code`: lists matched files for `repo@ref`; skips files within TTL (fetch count stays flat); re-fetches expired ones; unchanged content only refreshes `fetched_at`; files removed upstream are pruned; per-file failures become pending; a listing failure protects every previously indexed file of that source.
6. Each file is replaced in one transaction (files row + chunks + FTS rows). No partial file state is visible.
7. Changing the embedding model, `dims` or chunker signature drops the derived tables and forces a rebuild; a schema version bump does the same.

## Layout

```
src/core/        pure domain: manifest, chunking, code helpers, okf, ranking, router, ports (no DB/MCP/adapters imports)
src/adapters/    TursoStore, Transformers/Hash embedder, Firecrawl Local fetcher, GitHub raw fetcher,
                 tree-sitter code chunker, transformers reranker, CBM + neuledge CLI adapters, runCli
src/mcp/         MCP server (6 tools private, 4 public), background bootstrap on start
src/cli/         sync, search, docs, trace, health, remember, serve, eval
src/compose.ts   composition root (wires store, embedder, fetchers, chunker, reranker and adapters)
src/eval/        retrieval eval runner + embedding bake-off runner
tests/           unit + integration tests (13 files: TursoStore, adapters with CLI fixtures, privacy canaries,
                 MCP over in-memory transport, OKF conformance/lifecycle, tree-sitter chunking, rerank,
                 public_code, bootstrap, path containment)
docs/, context/  OKF bundles indexed by the default manifest
eval/            questions.yaml (32), bakeoff.yaml + bakeoff.questions.yaml (24), bakeoff-results.json
```

## What V0 does not do

- No MCP HTTP transport; stdio only. No file watcher: sync happens via `context_sync`, CLI or the MCP start bootstrap.
- `public_code` fetches files through GitHub's API and raw host at a pinned ref; it does not clone repositories, resolve movable branch tips to a SHA, or run their code. Pin a tag or commit for reproducibility.
- No cross-encoder GPU batching; rerank runs on CPU in-process.
- Code chunking splits long symbols into same-titled parts (capped at 2 per `path#title` in results); no call-graph analysis in this index (use `context_trace` / CBM).
- Token counts are estimated (~4 chars per token), not tokenizer-exact.
- OKF attested computations and link-graph extraction are not implemented; trust tiers and `stale_after` are surfaced, not used for ranking.
- Bake-off covers memory sources only; cached web pages and code are excluded from the comparison.

## Development

```bash
npm test            # 62 tests (13 files), ~4 s
npm run typecheck
npm run build
```

Working rules for agents and humans are in [AGENTS.md](AGENTS.md).
