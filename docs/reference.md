---
type: Reference
title: Reference
description: "MCP tools, CLI, environment variables, manifest fields, source kinds, adapters and client config files."
tags: [reference, cli, mcp, manifest]
generated: { by: "agent:context-without-pretext", at: "2026-12-23T00:00:00Z" }
---

# Reference

Everything you need when the [README](../README.md) is not enough. Architecture and sync behavior live in [Architecture](architecture.md); OKF lifecycle in [OKF lifecycle and trust](okf-lifecycle.md); evaluation and prior art in [Comparisons and evaluation](comparisons.md).

## MCP tools

The MCP server is registered as `context-without-pretext`.

| Tool | Registered for | What it does |
| --- | --- | --- |
| `context_search` | both profiles | Hybrid search: `query`, optional `scope` (`auto`, `memory`, `web`, `code`, `public_code`), `limit` (default 8), `budget_tokens` (default 2000), `include_deprecated`. Returns cited chunks, trust/staleness flags, ranks and optional `rerankScore`. |
| `context_health` | both profiles | Indexed files/chunks by kind, manifest hash and sync state, `manifestSource` (`file` or `starter`), embedding and rerank recipe, pending and stale sources, OKF summary (types, status, trust tiers, stale, invalid `stale_after`, superseded), adapters declared and wired. Filtered by profile. Cheap; safe before searching. |
| `context_sync` | both profiles | Incremental refresh from the manifest. In `public` profile only public sources are read. |
| `context_init` | `private` only, while no manifest file exists | Writes the built-in starter `context.index.yaml` to the project root. Never overwrites. |
| `context_remember` | `private` only | Writes a private OKF concept to `context/notes/` and indexes it (via the normal sync path). |
| `context_docs` | profiles that can see a public/wired `library_docs` adapter | `library`, `topic`, optional `version`, `limit`, `budget_tokens`. Enforces the manifest allow-list; returns sections with source paths. |
| `context_trace` | profiles that can see a wired `code_graph` adapter | `symbol`, optional `direction` (`inbound` = callers, `outbound` = callees, `both`), `depth` 1–15. Proxies `codebase-memory-mcp trace_path`. |

The core surface is always the same: **private = 4 tools** (search, health, sync, remember; plus `context_init` while no manifest file exists) and **public = 3 tools** (health, search, sync). The built-in starter has no adapters, so it registers no adapter tools; the default manifest ships its two demo adapters commented out, so a fresh install also registers only working tools. Declaring a `library_docs` source adds `context_docs` for profiles that can see it; declaring a `code_graph` source adds `context_trace`. Private sources are invisible to the public profile.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `CONTEXT_PROFILE` | `private` | `private` (full access) or `public` (read-only, public sources only). |
| `CONTEXT_MANIFEST` | `context.index.yaml` | Manifest path. If set explicitly, it must exist. |
| `CONTEXT_DB` | `.context/index.db` | Derived index path. |
| `CONTEXT_AUTO_SYNC` | on | `off`/`0` disables the background bootstrap on MCP start. |
| `FIRECRAWL_LOCAL_BIN` | `firecrawl-local` | Binary for `web` sources. |
| `CBM_BIN` | auto | Binary for the `codebase-memory-mcp` adapter. |
| `NEULEDGE_CONTEXT_BIN` | `context` | Binary for the `neuledge/context` adapter. |
| `GITHUB_TOKEN` | unset | Higher rate limits for `public_code` GitHub API calls. |
| `TRANSFORMERS_CACHE_DIR`, `HF_HOME` | library default | Where ONNX models are cached. |
| `HF_HUB_OFFLINE=1` | unset | Never contact Hugging Face; use only cached models. |

## CLI

From the checkout, `npm link` puts `context-without-pretext` on your PATH (npm's global bin directory). Without linking, use `node scripts/cli.mjs <command>` or `npm run dev -- <command>` (tsx, no build).

```bash
context-without-pretext setup <vscode|copilot|opencode|claude> [--dir DIR]   # write client config + skill
context-without-pretext init [--force]          # write starter ./context.index.yaml
context-without-pretext health [--json]
context-without-pretext sync [--offline]
context-without-pretext search "<query>" [--scope auto|memory|web|code|public_code] [--limit N] [--budget TOKENS] [--include-deprecated] [--json]
context-without-pretext docs <library> <topic...> [--library-version V] [--limit N] [--budget TOKENS] [--json]
context-without-pretext trace    <symbol> [--direction inbound|outbound|both] [--depth N] [--json]
context-without-pretext graph    [--out FILE] [--profile NAME] [--json]
context-without-pretext fs       [--out DIR] [--profile NAME] [--json]
context-without-pretext remember --title T --content C [--description D] [--tag TAG]...
context-without-pretext mcp [--manifest FILE] [--db FILE] [--profile NAME]   # stdio MCP server (alias: serve)
context-without-pretext eval [--questions FILE] [--json] [--min-hit RATE] [--k N]
```

Global options: `--manifest FILE`, `--db FILE`, `--profile NAME`, `--offline`, `--json`, `--force`, `--out FILE`, `--help`, `--version`.

### MCP resources, skills extension and prompts

Besides tools, the server exposes resources over standard `resources/list` / `resources/read`: `skill://context-without-pretext/SKILL.md`, its `references/*.md` and `scripts/context.mjs`, `context://manifest` (private raw YAML; public filtered to public sources) and `context://health`. It implements the MCP Skills extension (`io.modelcontextprotocol/skills`) with `skills/list`, `skills/get` and `resources/directory/read` (`directoryRead: true`), advertising the extension in `capabilities.extensions` (and `experimental` for older SDKs) plus a `server/discover` handler answering base protocol `2026-07-28`. The installed SDK still negotiates `2025-11-25`; the new methods are additive. Prompts `context_brief` (`topic`) and `remember_decision` (`decision`) are registered. Details: [MCP resources, skills extension and prompts](mcp-skills.md).

### Filesystem projection

`fs` writes `.context/fs/` (or `--out DIR`): `tools/<name>.mjs` + sh/cmd wrappers, `resources/context/{manifest.yaml,health.json}`, `skills/context-without-pretext/` and a local `search` catalog — an mcpfs-inspired cross-platform projection with no FUSE. Tool scripts support `--help`, named options, JSON argument or stdin, and call the CLI with the active profile. Details and differences from OpenAI mcpfs: [Filesystem projection](filesystem.md). Remove the PATH command with `npm unlink -g context-without-pretext`.

`setup` is idempotent: it merges into existing client configs, keeps other servers, and copies the whole skill folder (SKILL.md + `references/` + `scripts/`) into `.claude/skills/context-without-pretext/`, rewriting the checkout-path placeholders. `setup claude` only prints the plugin install commands. Run inside the Context Without Pretext source checkout itself, `setup` changes nothing (the repo already commits its own configs and skill).

### Package and release metadata

`package.json` is publishable (`mcpName: io.github.lucahttp/context-without-pretext`, `files` list, `prepack` build) and `server.json` matches the official MCP Registry schema (`2025-12-11`). `npm publish` requires an npm login or `NPM_TOKEN`; the `Release` workflow runs on `v*` tags, publishes when `NPM_TOKEN` is present and creates a GitHub release. `npm run eval:offline` is the deterministic hash-embedding eval used in CI.

### IDEA Y FUENTES graph

`graph` writes a self-contained interactive HTML diagram (default `.context/graph.html`) from the manifest and its OKF memory files, with no index or network needed. Ideas are memory concepts that are not source-like; sources are `Source`/`Reference` concepts plus manifest `web`, `public_code`, `code` and adapter declarations. An idea links to sources through frontmatter `sources: [slug-or-url, ...]`. `--profile public` drops private sources and concepts before rendering, and `graph: false` in frontmatter hides a concept. Details and the spatial-workspace `IdeaGraph` lineage: [IDEA Y FUENTES graph](idea-graph.md).

## Manifest

One committed YAML file. See [context.index.yaml](../context.index.yaml) for a complete example and `src/core/starter.ts` for the minimal starter.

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

The manifest hash identifies the recipe. If the manifest changes, `context_health` reports `manifestSynced: false` until the next `sync`; search results carry a staleness note. The MCP server's background bootstrap does that sync for you on start. `health.manifestSource` tells you whether the manifest came from disk (`file`) or from the built-in starter (`starter`).

## Indexed source kinds

- **`memory`**: markdown files inside the repo (docs, ADRs, notes, OKF bundles). Reserved OKF `index.md`/`log.md` inside a bundle are skipped. Frontmatter feeds OKF metadata.
- **`code`**: source files chunked by top-level symbol with `web-tree-sitter` + `@repomix/tree-sitter-wasms` (TypeScript/TSX/JavaScript, Python, Go, Rust, Ruby, Java, C/C++, C#, PHP, Kotlin, Lua, Swift, Elixir, Dart, CSS, Vue, Solidity). Exported declarations, classes, interfaces, type aliases, enums, variable declarators and decorated definitions become chunks named after the symbol. Missing grammars, parse errors (`rootNode.hasError`) and symbol-less files fall back to line chunks. Trees and parsers are deleted after each file.
- **`web`**: pages fetched with Firecrawl Local (`firecrawl-local scrape <url> --markdown`, `FIRECRAWL_CLOUD=off`) and cached with `ttlDays` (default 14). Remote sources that fail are reported as pending; the last good copy stays searchable. Local sources still index.
- **`public_code`**: pinned public repository files fetched read-only from GitHub (tree listing via the REST API, contents from `raw.githubusercontent.com`). Markdown is chunked as concepts, code with the tree-sitter chunker, and every file is cited as `gh:<owner>/<repo>@<ref>:<path>`. Set `GITHUB_TOKEN` for higher API rate limits. Truncated GitHub trees fail loudly instead of silently indexing a subset. No clone, no checkout, no code execution.

All local globs are resolved with `realpath` and must stay inside the repository root: `../` patterns and symlinks escaping the repo are skipped.

Adapter prerequisites (once per machine):

```bash
# Code graph: index this repo with CBM using the project name declared in the manifest
codebase-memory-mcp cli index_repository --repo-path . --mode fast --name context-without-pretext-demo

# Library docs: install the packages listed in the manifest
context install npm/zod
```

The manifest's `library-docs` source sets `home: .cache/context-home` so this repo's demo does not touch your global `~/.context`. Drop `home` to use your own packages and adjust `libraries` (allow-list).

Offline demo without downloading a model: copy `context.index.yaml` and set `embedding: { provider: hash, model: hash, dims: 256 }`, and remove `index.rerank`. Hash embeddings are deterministic feature hashing for tests and offline demos, not semantic search.

## Adapters (query-time)

Adapters are not copied into the index. The router validates the request against the manifest and calls a CLI without a shell:

- `codebase-memory-mcp`: runs `cli --quiet trace_path --project <project> --function-name <symbol> --direction <d> --depth <n> --format json` and parses JSON even when log lines surround it. On Windows the adapter resolves the JS entry next to `node.exe`; override with `CBM_BIN`.
- `neuledge/context`: runs `context query <library>[@<version>] <topic>` and normalizes `{ library, version, results[] }`. `HOME`/`USERPROFILE` are overridden only when `home` is set in the manifest. Override the binary with `NEULEDGE_CONTEXT_BIN`.
- Failures surface as MCP tool errors with the CLI's message. Limits: 10 docs sections (default 3), token budget default 2000 (estimated ~4 chars/token).

## Client config files

| Client | MCP config | Skill location | Notes |
| --- | --- | --- | --- |
| Claude Code (plugin) | `.claude-plugin/plugin.json` → inline `mcpServers.context-without-pretext` with `${CLAUDE_PLUGIN_ROOT}/scripts/mcp-server.mjs`, skill via `skills: ["./.claude/skills"]` | `.claude/skills/context-without-pretext/SKILL.md` | Marketplace install or `claude --plugin-dir .`; server shows as `plugin:context-without-pretext:context-without-pretext`. |
| GitHub Copilot, VS Code agent mode | `.vscode/mcp.json` (`servers`, `type: "stdio"`, `${workspaceFolder}`) | `.claude/skills/context-without-pretext/SKILL.md` (Copilot reads `.github/skills`, `.claude/skills`, `.agents/skills`) | `.vscode/mcp.json` is also used for this repo's dogfooding. |
| GitHub Copilot CLI | `.github/mcp.json` (`mcpServers`, `type: "local"`, relative args, `tools: ["*"]`), or `copilot mcp add context-without-pretext` → `~/.copilot/mcp-config.json` | Same `.claude/skills` skill (project); `~/.copilot/skills` (personal) | CLI does not read `.vscode/mcp.json`. |
| OpenCode V2 | `opencode.json` (`mcp.servers.context-without-pretext`, `type: "local"`, command array, `timeout`) | Auto-discovers `.claude/skills` | Tool names `context-without-pretext_<tool>` (grouped under `context-without-pretext` in Code Mode); config reloads live. |
| Other MCP clients | Generic `mcpServers` JSON with `node <checkout>/scripts/mcp-server.mjs` | Copy the skill folder to the client's skills directory | `CONTEXT_PROFILE=public` for read-only sessions. |

The single skill copy in `.claude/skills/context-without-pretext/SKILL.md` is read by all three clients (the Claude plugin points its `skills` field at it, Copilot discovers it as a project skill, OpenCode auto-discovers it). There are no mirror copies to maintain.

There is no root `.mcp.json`: Claude Code's plugin manifest declares the MCP server inline with `${CLAUDE_PLUGIN_ROOT}`, while Copilot CLI expects a `local` entry with a path relative to the repository (or an absolute path). Keeping each client's config in its native file avoids one format breaking another.
