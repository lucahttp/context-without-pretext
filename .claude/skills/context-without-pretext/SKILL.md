---
name: context-without-pretext
description: Ground answers in this project's own docs, decisions, notes, code symbols and cached web pages with the Context Without Pretext MCP server instead of guessing or reading many files. Use when asked about project conventions, architecture decisions, past notes, where a symbol lives, who calls it, a library's versioned API, or when asked to remember a decision. Also use on first run to check index health, write the manifest and sync.
license: MIT
---

# Context Without Pretext

Context Without Pretext is a local-first context router. It keeps a committed manifest (`context.index.yaml`) and a disposable local index (`.context/index.db`) with hybrid BM25 + vector search, optional cross-encoder rerank, citations and per-source visibility.

The MCP server is named `context-without-pretext`; clients may prefix its tools (`context_*`, or `mcp__plugin_context-without-pretext_context-without-pretext__context_*` in Claude Code). Use the `context-without-pretext` server's tools.

## Rules

- Search before guessing. Call `context_search` before broad file reads when a question is about what this project documents, decided, noted or implemented.
- Cite what you use with the hit's `path` and `title`: `docs/adr/0001.md > Storage decision`. Do not invent citations.
- Respect the profile. `private` sees every source and can write; `public` only sees public sources and has no write tools. Never try to bypass it.
- Mention OKF flags when relevant: `stale: true` (past `stale_after`), `status: deprecated` (hidden unless `include_deprecated`), `superseded_by`, and `trust` (`unverified`, `machine-confirmed`, `human-reviewed`, advisory only).
- If `notes` says the index is stale or results look empty, call `context_sync` once and search again.
- Keep `budget_tokens` modest (default 2000) and `limit` small (default 8) unless you need more.

## Tools

| Tool | Use it for | Key arguments |
| --- | --- | --- |
| `context_health` | First call of a session or after unexpected results. Cheap. Shows counts by kind, pending/stale sources, recipe, OKF summary, wired adapters and `manifestSource`. | none |
| `context_search` | Questions about docs, notes, cached web pages, indexable code symbols or pinned public code. Returns cited chunks within a token budget. | `query`; optional `scope` (`auto`, `memory`, `web`, `code`, `public_code`), `limit`, `budget_tokens`, `include_deprecated` |
| `context_sync` | Refresh the index from the manifest (incremental, idempotent). Remote failures become pending, never fatal. | none |
| `context_init` | Private only, present only while no manifest file exists. Writes the starter `context.index.yaml` to the project root. Never overwrites. | none |
| `context_remember` | Private only. Save a durable decision, definition or lesson as an OKF note in `context/notes/` and index it. | `title`, `content`; optional `description`, `tags` |
| `context_docs` | Opt-in adapter: versioned library docs via `neuledge/context`. Only registered when declared in the manifest; packages must be installed first (`context install npm/<library>`). | `library`, `topic`; optional `version`, `limit`, `budget_tokens` |
| `context_trace` | Opt-in adapter: callers/callees of a code symbol via `codebase-memory-mcp`. Only registered when declared in the manifest. Pass the bare code symbol (for example `search`), not an MCP tool name like `context_search`. | `symbol`; optional `direction` (`inbound`, `outbound`, `both`), `depth` 1-15 |

## First run

1. Call `context_health`.
   - `manifestSource: "starter"` means the project has no `context.index.yaml` yet; the server uses a built-in starter manifest (markdown at the root, `docs/`, `context/notes/`, plus common `src/`, `packages/*/src/`, `lib/`, `app/` code globs).
   - `manifestSynced: false` means the index is missing or the manifest changed. The server syncs in the background on start (`CONTEXT_AUTO_SYNC`), so call `context_sync` if it is still stale.
2. In the `private` profile, call `context_init` to write `context.index.yaml`, then call `context_sync`. In the `public` profile there are no write tools: ask the user to run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs" init`.
3. Tell the user a starter manifest was written and that they can edit `context.index.yaml` to add real sources: `web` URLs (Firecrawl Local, TTL), `public_code` repos pinned to a tag or SHA, or `code_graph` / `library_docs` adapters. The manifest is intent and should be committed; `.context/` is derived and gitignored.
4. First embedding or rerank call downloads the model declared in the manifest. Expect a delay on the first search.

## Choosing a scope

- Omit `scope` (`auto`) for mixed questions: every indexed kind is fused so code does not drown out prose.
- `memory`: docs, ADRs, notes, glossary.
- `code`: where a symbol is defined or which file implements something (tree-sitter symbol chunks).
- `web`: cached web pages declared in the manifest.
- `public_code`: pinned public repositories declared in the manifest.
- Pass `include_deprecated: true` only when the user asks about deprecated or historical concepts.

## Typical asks

- "¿Qué decidimos sobre el storage?" -> `context_search` with `scope: "memory"`.
- "Where is `rrfFuse` defined?" -> `context_search` with `scope: "code"`. Then `context_trace` with `symbol: "rrfFuse"`, `direction: "inbound"` to find callers if the adapter is wired.
- "How does zod coerce strings in this version?" -> `context_docs` with `library: "zod"`, `topic: "coerce string"`, if the tool is available; otherwise `context_search`.
- "Remember that we chose X" -> `context_remember` with a short `title`, the context and rationale in `content`, and 1-5 `tags`. One note per decision. Never store secrets, tokens or personal data.
- After editing `context.index.yaml` or adding docs -> `context_sync`.

## CLI equivalents

The same operations exist in the CLI (`sync`, `search`, `docs`, `trace`, `graph`, `health`, `remember`, `init`, `mcp`/`serve`, `eval`). In the commands below, `${CLAUDE_PLUGIN_ROOT}` stands for the Context Without Pretext install directory: Claude Code substitutes it automatically; elsewhere run `context-without-pretext setup` once or replace it with your checkout path.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs" health
node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs" init
node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs" sync
node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs" graph --out .context/graph.html
```

On a cold checkout the wrapper installs dependencies and builds the project on first run; this can take a minute. If an MCP client times out on the very first start, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/cli.mjs" health` once and reconnect.

## Troubleshooting

- `context_docs` is missing: the manifest has no active `library_docs` source (adapters ship commented out in the default manifest). Install the package for the `neuledge/context` CLI (`context install npm/<library>`), declare `libraries` in the manifest and run `context_sync`.
- `context_trace` is missing or fails: the manifest needs an active `code_graph` source with `adapter: codebase-memory-mcp` and a `project` indexed by CBM (`codebase-memory-mcp cli index_repository --repo-path . --mode fast --name <project>`). If it fails on `context_search` or `ContextRouter.search`, pass the bare symbol name (`search`); find it first with `context_search` and `scope: "code"`.
- Web sources stay pending: fetching needs `firecrawl-local` on PATH. The last good copy stays searchable.
- Rerank is slow on CPU: lower `index.rerank.topN` or remove the `index.rerank` block from the manifest, then `context_sync`.
- Results look outdated after pulling changes: `context_sync`.
- Empty index after adding new file types: check the `paths` globs in `context.index.yaml` for the matching source.
