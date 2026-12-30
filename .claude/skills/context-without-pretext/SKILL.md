---
name: context-without-pretext
description: Ground answers in this project's own docs, decisions, notes, code symbols, cached web pages and pinned public code with the Context Without Pretext MCP server instead of guessing or reading many files. Use for project conventions, architecture decisions, past notes, symbol lookups, versioned library APIs, saving a decision, or first-run health/manifest/sync; load the bundled references only when the task needs them.
license: MIT
metadata:
  version: "0.1.0"
---

# Context Without Pretext

Context Without Pretext is a local-first context router. A committed manifest (`context.index.yaml`) declares sources (memory, code, cached web, pinned public code); a disposable index (`.context/index.db`) provides hybrid BM25 + vector search with RRF, optional cross-encoder rerank, citations, token budgets and OKF lifecycle flags.

The MCP server is named `context-without-pretext`; clients may prefix its tools (`context_*`, or `mcp__plugin_context-without-pretext_context-without-pretext__context_*` in Claude Code).

## Rules

- **Search before guessing.** Call `context_health` first when unsure about the index; use `context_search` before broad file reads.
- **Cite what you use:** `path > title`. Never invent citations.
- **Respect the profile.** `private` sees every source and can write; `public` sees only public sources and has no write tools.
- **Mention OKF flags when relevant:** `stale`, `status: deprecated`, `superseded_by`, `trust`.
- **Keep budgets modest:** `budget_tokens` default 2000, `limit` default 8 unless more is needed.
- **If results are stale or empty:** call `context_sync` once and search again.
- **Load details on demand.** This file is the short index; open a reference only when you need it.

## Tools at a glance

| Tool | Use it for |
| --- | --- |
| `context_search` | Hybrid search over memory, web, code, public_code (or auto). Args: `query`, optional `scope`, `limit`, `budget_tokens`, `include_deprecated`. |
| `context_health` | Cheap status: counts, recipe, pending/stale, adapters, `manifestSource`, OKF summary. |
| `context_sync` | Incremental refresh from the manifest; remote failures become pending, never fatal. |
| `context_remember` | Private only: save an OKF note in `context/notes/` and index it. |
| `context_init` | Private only, starter manifest absent: write `context.index.yaml` (never overwrites). |
| `context_docs` | Opt-in adapter: versioned library docs (`neuledge/context`), after `context install npm/<library>`. |
| `context_trace` | Opt-in adapter: callers/callees via `codebase-memory-mcp`; pass the bare symbol name (`search`, not `context_search`). |

Also served over MCP: resources (`skill://context-without-pretext/SKILL.md` + supporting files, `context://manifest`, `context://health`), the skill extension methods `skills/list` / `skills/get`, and prompts `context_brief` and `remember_decision`.

## References (progressive disclosure)

Read only the file needed for the current task:

- [references/tools.md](references/tools.md) — full tool arguments, resources, prompts, scopes and typical asks.
- [references/manifest.md](references/manifest.md) — manifest fields, source kinds, adapters, OKF lifecycle.
- [references/cli.md](references/cli.md) — CLI commands (`graph`, `fs`, `search --json`, setup), client configs, filesystem projection.
- [references/troubleshooting.md](references/troubleshooting.md) — first-run troubleshooting, privacy rules and limits.
- [scripts/context.mjs](scripts/context.mjs) — portable wrapper that runs the CLI from this checkout.

## First run

1. Call `context_health`. `manifestSource: "starter"` means no `context.index.yaml` yet; `manifestSynced: false` means the index needs a sync.
2. Private profile: call `context_init` (when starter) then `context_sync`. Public profile has no write tools: ask the user to run `context-without-pretext init && context-without-pretext sync`.
3. Mention that the manifest is committed intent and `.context/` is derived and gitignored.
4. The first embedding or rerank call downloads the model named in the manifest; expect a delay.
