# Manifest, source kinds and OKF

`context.index.yaml` is committed intent; `.context/index.db` is derived and gitignored. The manifest hash identifies the recipe: if it changes, `context_health` reports `manifestSynced: false` until the next sync. Any recipe change (embedding model, dims, chunker) rebuilds the index from scratch.

## Top-level fields

| Field | Meaning |
| --- | --- |
| `project` | Name shown in health output. |
| `embedding.provider` | `transformers` (local ONNX via `@huggingface/transformers`) or `hash` (tests/offline demos). |
| `embedding.model`, `dims`, `dtype`, `normalize`, `pooling` | Embedding recipe; `dims` must match the model. Pooling: `mean`, `cls`, `first_token`, `eos`, `last_token`, `none`. |
| `embedding.queryPrefix`, `passagePrefix` | Optional instruction/label prefixes for asymmetric models (for example embeddinggemma-2). |
| `chunker.maxTokens`, `overlapTokens` | Section/symbol size ceiling and overlap. |
| `index.rrfK`, `lexicalWeight`, `vectorWeight`, `minVectorSimilarity` | Weighted RRF fusion settings; vector hits below the floor are dropped. |
| `index.rerank` | Optional `{ model, dtype?, topN? }` cross-encoder applied after RRF (default topN 20). Remove it for RRF-only. |

## Source kinds

| `kind` | Fields | Behaviour |
| --- | --- | --- |
| `memory` | `paths` (markdown globs) | Docs, ADRs, notes and OKF bundles. Frontmatter feeds OKF metadata. Reserved `index.md`/`log.md` inside OKF bundles are skipped. |
| `code` | `paths` | Chunked by top-level symbol with tree-sitter WASM; falls back to line chunks when parsing fails or no grammar exists. |
| `web` | `urls`, `ttlDays` (default 14) | Fetched as markdown with Firecrawl Local (`firecrawl-local scrape <url> --markdown`, `FIRECRAWL_CLOUD=off`), cached by TTL. Failures become pending; last good copy stays searchable. |
| `public_code` | `adapter: github-raw`, `repo` (`owner/name`), `ref` (pin tag or SHA), `paths`, `ttlDays` (default 7) | Pinned public files from GitHub API/raw; cited as `gh:<owner>/<repo>@<ref>:<path>`. No clone, no execution. |
| `library_docs` | `adapter: neuledge-context`, `libraries` (allow-list), optional `home` | Query-time adapter (`context_docs`), not indexed. |
| `code_graph` | `adapter: codebase-memory-mcp`, `project` | Query-time adapter (`context_trace`), not indexed. |

Every source declares `visibility: private` or `public`. Local globs are resolved with `realpath` and must stay inside the repository root. Adapters are opt-in and only registered when declared and wired.

## OKF v0.3 lifecycle

- Concepts are markdown files with frontmatter `type` (non-empty). Reserved files: `index.md` (bundle navigation, may declare `okf_version: "0.3"`) and `log.md`.
- `status`: `draft`, `stable` (default) or `deprecated`; unknown values are excluded like deprecated unless `include_deprecated: true`.
- `superseded_by`: replacement path shown in health.
- `stale_after`: absolute instant; when reached, hits carry `stale: true` (still searchable; check again).
- `generated.at` + `verified[]` (`by`, `at`) derive trust: `unverified`, `machine-confirmed` (only `agent:`/`process:`) or `human-reviewed` (any current `human:` actor). Advisory only.

## Privacy

`public` filters at SQL level, drops private chunks before reranking, hides private sources from health, never reads private memory files and never registers write tools. Public/private is a server-start profile (`CONTEXT_PROFILE`), not per-query ACL.
