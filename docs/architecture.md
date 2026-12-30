---
type: Reference
title: Architecture
description: "Retrieval pipeline, sync and multi-client access, privacy model, repository layout and limits."
tags: [reference, architecture, privacy, sync]
generated: { by: "agent:context-without-pretext", at: "2026-12-23T00:00:00Z" }
---

# Architecture

Context Without Pretext owns only the glue between sources that already exist. A committed manifest declares intent; a disposable local index is derived from it; adapters keep structure and live docs in the tools that own them.

## Retrieval pipeline

1. Lexical (Tantivy BM25, title weight 5) and vector (cosine similarity, floor 0.2) lists are fetched **per indexed kind**.
2. In `auto` scope all kind lists enter one weighted RRF (k = 60, 0.4 lexical, 0.6 vector). With a large code corpus this stops code chunks from flooding prose results, and lets code queries win when only code matches. Scoped searches run a single kind.
3. Ties break in kind order `memory`, `web`, `public_code`, `code`; then `rerank` (if configured) scores the visible candidates `title + content` with a cross-encoder and orders by raw logit. If the reranker fails, RRF order is kept and a note is added.
4. At most 2 chunks with the same `path#title` are kept, then hits are trimmed to `budget_tokens` and returned with citations, ranks, `rerankScore` when present, and OKF flags.

## Knowledge layer (OKF)

`docs/` and `context/notes/` are Open Knowledge Format v0.3 bundles: typed concepts, reserved `index.md`/`log.md`, `status`, `stale_after`, `superseded_by` and trust tiers are derived from frontmatter and surfaced on hits and in `health.okf`. `context_remember` writes conformant concepts. Details and examples are in [OKF lifecycle and trust](okf-lifecycle.md); `tests/okf.test.ts` and `tests/okf-meta.test.ts` check conformance and derivation.

## How sync works

1. Acquires a cross-process lock (`<db>.lock`, waits up to 2 minutes for a live holder, reclaims locks whose process is gone or older than 10 minutes) and serializes in-process calls.
2. `memory`: globs are contained to the repo root via `realpath`; blocks come from SHA-256 hashes; changed files are re-chunked and re-embedded; deleted files lose their chunks; reserved OKF files are skipped.
3. `code`: same incremental flow, tree-sitter symbol chunks, plain fallback.
4. `web`: skips URLs within `ttlDays`; re-fetches otherwise; unchanged content only refreshes `fetched_at`; failures become pending and keep the last good copy.
5. `public_code`: lists matched files for `repo@ref`; skips files within TTL (fetch count stays flat); re-fetches expired ones; unchanged content only refreshes `fetched_at`; files removed upstream are pruned; per-file failures become pending; a listing failure protects every previously indexed file of that source.
6. Each file is replaced in one transaction (files row + chunks + FTS rows). No partial file state is visible.
7. Changing the embedding model, `dims` or chunker signature drops the derived tables and forces a rebuild; a schema version bump does the same.

### Multiple clients on one database

Turso holds an exclusive OS lock for the lifetime of a read-write connection, so the store keeps no connection open between calls: reads open short-lived read-only connections, writes open short-lived read-write connections and retry for up to 15 seconds if another process is writing. An idle MCP server therefore blocks nobody, the CLI works while clients are connected, and every call sees the latest committed data (including notes written by another client). `tests/router.test.ts` covers two live routers sharing one database; `scripts/ensure-build.mjs` uses its own lock for first-run builds.

## Privacy model

- Every source declares `visibility: private` or `public`. The `public` profile filters at SQL level, hides private sources from health output, drops private chunks before reranking and never registers write tools (`context_remember`, `context_init`).
- In `public`, `context_sync` only reads public sources: private files are never opened or embedded.
- Adapters are only registered when the active profile can see the source.
- Nothing leaves the machine except: the one-time model download from Hugging Face for the model named in the manifest, fetches for `web` and `public_code` sources you declare, and the local adapter CLIs you wire up. Notes, manifests and the index stay local. `context_remember` writes private notes; never store secrets or personal data in them.
- The public/private profile is chosen when the server starts (`CONTEXT_PROFILE`), not per query. Use two server entries if one session needs both surfaces.

## Repository layout

```
.claude-plugin/        plugin.json (metadata, inline MCP server, skills path) and marketplace.json
.claude/skills/        the single skill: context-without-pretext/SKILL.md
.github/mcp.json       Copilot CLI project config (type local, tools ["*"])
.github/workflows/     CI: typecheck, tests, build
.vscode/mcp.json       VS Code agent mode config (servers, stdio, ${workspaceFolder})
opencode.json          OpenCode V2 config (mcp.servers)
scripts/               ensure-build.mjs, mcp-server.mjs, cli.mjs (first-run build + wrappers; bin `context-without-pretext`)
src/core/              pure domain: manifest, starter, chunking, code helpers, okf, ranking, router, lock, graph, ports
src/adapters/          TursoStore, Transformers/Hash embedder, Firecrawl Local fetcher, GitHub raw fetcher,
                       tree-sitter code chunker, transformers reranker, CBM + neuledge CLI adapters, runCli
src/graph/             self-contained IDEA Y FUENTES HTML renderer (canvas, no external assets)
src/mcp/               MCP server (tools private/public, MCP resources + Skills extension shim + prompts,
                       background bootstrap) and skill loader
src/cli/               init, sync, search, docs, trace, graph, fs, health, remember, mcp/serve, eval, setup
src/compose.ts         composition root (wires store, embedder, fetchers, chunker, reranker and adapters)
src/eval/              retrieval eval runner + embedding bake-off runner
tests/                 unit + integration tests (18 files, 91 tests: store concurrency, starter fallback,
                       packaging/skill discovery, setup CLI, adapters with CLI fixtures, privacy canaries,
                       MCP transport, OKF conformance/lifecycle, tree-sitter chunking, rerank, public_code,
                       bootstrap, paths, IDEA Y FUENTES graph privacy/escaping, MCP skills extension/resources/
                       prompts, mcpfs-inspired fs projection)
docs/                  OKF bundle: architecture, reference, comparisons, glossary, OKF lifecycle, ADR 0001, assets
context/               private OKF notes written by context_remember (also indexed by default)
eval/                  questions.yaml (32), bakeoff.yaml + bakeoff.questions.yaml (24), bakeoff-results.json
```

## What V0 does not do

- No MCP HTTP transport or OAuth; stdio only. No file watcher: sync happens via `context_sync`, CLI or the MCP start bootstrap.
- No FUSE/virtio-fs mount: `fs` is a cross-platform userspace directory projection, not a kernel filesystem. Tool scripts in it are live actions (they can sync or remember), not read-only.
- No code-execution sandbox: code-mode workflows use the CLI `--json` commands in the host's shell; tool definitions are small (~600 tokens for 4 tools) so Tool Search Tool is not needed.
- `public_code` fetches files through GitHub's API and raw host at a pinned ref; it does not clone repositories, resolve movable branch tips to a SHA, or run their code. Pin a tag or commit for reproducibility.
- No cross-encoder GPU batching; rerank runs on CPU in-process.
- Code chunking splits long symbols into same-titled parts (capped at 2 per `path#title` in results); no call-graph analysis in this index (use `context_trace` / CBM).
- Token counts are estimated (~4 chars per token), not tokenizer-exact.
- OKF attested computations and link-graph extraction are not implemented; trust tiers and `stale_after` are surfaced, not used for ranking.
- Public/private is a server-start profile, not per-query ACL; use two server entries if one session needs both surfaces.
- Bake-off covers memory sources only; cached web pages and code are excluded from the model comparison. Public model sizes/token limits are from model repos (December 2026) and not all re-verified.
- Single-writer sync lock waits up to 2 minutes; a live holder longer than that makes the second sync fail with the lock path in the message.
