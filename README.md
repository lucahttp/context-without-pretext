<img src="docs/assets/logo.svg" width="84" align="right" alt="Context Without Pretext">

# Context Without Pretext

**Persistent context for your agents. Zero setup: every `git pull` can recreate the context.**

[![CI](https://github.com/lucahttp/context-without-pretext/actions/workflows/ci.yml/badge.svg)](https://github.com/lucahttp/context-without-pretext/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
![Node >= 22](https://img.shields.io/badge/node-%3E%3D22-3c873a.svg)

A local-first **MCP server + skill** for Claude Code, GitHub Copilot and OpenCode. Ask your agent about the project's docs, decisions, notes, code symbols, cached web pages or pinned public code: it searches one committed manifest and one disposable local index (BM25 + vectors, citations, token budget) instead of guessing or reading half the repo.

## Why

- **Simple to run.** One stdio MCP server, one CLI, one skill. Clone once; the wrappers install and build on first use.
- **Simple to trust.** A committed `context.index.yaml` declares every source; `.context/index.db` is derived and gitignored. `private` sees everything and can save notes; `public` sees only public sources and has no write tools.
- **Cited, not dumped.** Hybrid BM25 + vector search per kind, reciprocal rank fusion, optional cross-encoder rerank, token budget, OKF status/trust/staleness flags.
- **Compose, don't duplicate.** Code graph from `codebase-memory-mcp`, library docs from `neuledge/context`, web snapshots from Firecrawl Local, code symbols from tree-sitter, notes in OKF v0.3.
- **Small surface, latest patterns.** 4 core MCP tools (~600 tokens of schemas), MCP Resources + the MCP Skills extension (`skill://`, `skills/list`, `skills/get`, `resources/directory/read`), prompts, an Agent Skill in 3 progressive-disclosure levels, and `fs`: an mcpfs-inspired cross-platform `tools/` + `resources/` + `skills/` projection.
- **Zero setup in a new project.** No manifest yet? The server uses a built-in starter; the skill (or `context_init`) writes `context.index.yaml`, syncs and answers.

## Quick start

Requires **Node.js >= 22**. The first run installs dependencies and builds automatically (~10–30 s on a warm npm cache).

```bash
git clone https://github.com/lucahttp/context-without-pretext
cd context-without-pretext
npm link                      # adds `context-without-pretext` to your PATH (npm's global bin)
context-without-pretext health         # first run: install + build, then starter health
```

`npm link` is a one-time step per checkout. Without it, replace `context-without-pretext` with `node scripts/cli.mjs` in every command; to remove the command later, run `npm unlink -g context-without-pretext`. `context-without-pretext --version` prints the version. Package metadata (`mcpName`, `files`, `server.json`, release workflow on `v*` tags) is ready for npm and the MCP Registry; `npm publish` needs an npm login/`NPM_TOKEN`.

Wire it into any project with one command — writes the client config and installs the skill:

```bash
context-without-pretext setup vscode    # VS Code + GitHub Copilot
context-without-pretext setup copilot   # GitHub Copilot CLI
context-without-pretext setup opencode  # OpenCode V2
```

Then ask your agent: *"¿Qué decidimos sobre X?"*, *"Where is `rrfFuse` defined and who calls it?"*, *"Remember that we chose Y."*

## Install

### Claude Code (plugin + marketplace)

The repo is a Claude Code plugin and its own marketplace; the skill and MCP server install together.

```text
/plugin install context-without-pretext --marketplace lucahttp/context-without-pretext
```

Or add the marketplace and install by name: `/plugin marketplace add lucahttp/context-without-pretext`, then `/plugin install context-without-pretext@context-without-pretext`. Local development: `claude --plugin-dir .` from the checkout (`context-without-pretext setup claude` prints these commands too). The MCP server appears as `plugin:context-without-pretext:context-without-pretext`.

### GitHub Copilot

- **VS Code agent mode**: `context-without-pretext setup vscode` writes `.vscode/mcp.json` and `.claude/skills/context-without-pretext/SKILL.md`.
- **Copilot CLI**: `context-without-pretext setup copilot` writes `.github/mcp.json` and the same skill. Or register it once for every project: `copilot mcp add context-without-pretext -- node "<checkout>/scripts/mcp-server.mjs"`.
- Copilot CLI does not read `.vscode/mcp.json`. Copilot discovers project skills in `.claude/skills`, `.github/skills` and `.agents/skills`; `copilot skill list` shows the installed ones.

### OpenCode V2

`context-without-pretext setup opencode` merges the MCP server into `opencode.json` (`mcp.servers.context-without-pretext`, `type: "local"`, command array, startup timeout for the first build) and installs the skill in `.claude/skills/`, which OpenCode auto-discovers. Config reloads live; no restart needed.

### Any MCP client or the CLI

```json
{
  "mcpServers": {
    "context-without-pretext": {
      "command": "node",
      "args": ["/path/to/context-without-pretext/scripts/mcp-server.mjs"],
      "env": { "CONTEXT_PROFILE": "private" }
    }
  }
}
```

Use `"public"` for read-only, public-only sessions. The CLI exposes the same operations (after `npm link`, or prefix each with `node scripts/cli.mjs`):

```bash
context-without-pretext init                 # write starter context.index.yaml
context-without-pretext sync                 # build / refresh .context/index.db
context-without-pretext search "reciprocal rank fusion"
context-without-pretext search "rrfFuse" --scope code
context-without-pretext remember --title "Cache TTL" --content "Web sources expire after 14 days."
context-without-pretext graph                          # write .context/graph.html (IDEA Y FUENTES)
context-without-pretext fs                             # write .context/fs (mcpfs-inspired tree)
context-without-pretext mcp                                       # stdio MCP server
```

This repository dogfoods itself: `.claude-plugin/`, `.vscode/mcp.json`, `.github/mcp.json`, `opencode.json` and the single skill at `.claude/skills/context-without-pretext/SKILL.md`.

## Tools

**Search and read**
- `context_search` — hybrid search over `memory`, `web`, `code`, `public_code` (or `auto`). Args: `query`; optional `scope`, `limit`, `budget_tokens`, `include_deprecated`.
- `context_health` — what is indexed, recipe, pending/stale sources, wired adapters and `manifestSource` (`file` or `starter`). Cheap; call it first.

**Write (private profile only)**
- `context_remember` — save a private OKF note in `context/notes/` and index it.
- `context_sync` — incremental refresh from the manifest (also runs in the background on MCP start).
- `context_init` — write the starter `context.index.yaml` when the project has none.

**Optional adapters** (commented in `context.index.yaml`; declared only when their CLI is ready)
- `context_docs` — versioned library docs via `neuledge/context` (`context install npm/<library>` first).
- `context_trace` — callers/callees via `codebase-memory-mcp`; pass the bare symbol name (for example `search`, not `context_search`).

Default manifest (memory, code, cached web): **4 tools in private** (search, health, sync, remember; plus `context_init` while no manifest exists) and **3 in public** (health, search, sync). Declaring `library_docs` adds `context_docs` where the source is visible; declaring `code_graph` adds `context_trace`. Public never gets write tools.

**Resources, skills extension and prompts.** Standard MCP resources: `skill://context-without-pretext/SKILL.md` plus `references/*.md` and `scripts/context.mjs`, `context://manifest` (private sources filtered in public) and `context://health`. The server also implements the MCP Skills extension (`io.modelcontextprotocol/skills`: `skills/list`, `skills/get`, `resources/directory/read`, `directoryRead: true`) with a `server/discover` response for base revision `2026-07-28` (the SDK still negotiates `2025-11-25`; handlers are additive). Prompts: `context_brief` and `remember_decision`. See [MCP resources, skills extension and prompts](docs/mcp-skills.md).

**Filesystem projection (`fs`).** Writes a cross-platform, mcpfs-inspired tree to `.context/fs/`: `tools/<name>.mjs` (+ sh/cmd) with `--help` and JSON input, `resources/context/{manifest.yaml,health.json}`, `skills/context-without-pretext/`, and a local `search` catalog — no FUSE or admin needed. See [Filesystem projection](docs/filesystem.md) and [Code mode and context patterns](docs/code-mode.md).

## How it works

```mermaid
flowchart LR
  M[context.index.yaml<br/>committed manifest] --> R[Context Router MCP]
  R -->|sync| I[(.context/index.db<br/>BM25 + vectors)]
  R -. query time .-> C[codebase-memory-mcp]
  R -. query time .-> D[neuledge/context]
  W[Firecrawl Local<br/>GitHub raw] -->|sync| I
  A[Skill] --> R
```

1. `context.index.yaml` declares sources, visibility, chunking, embedding recipe, fusion, rerank and adapters. Commit it.
2. `sync` chunks markdown by section, code by tree-sitter symbol, caches web pages and pinned public files, embeds locally with transformers.js, and writes one Turso Database file (Tantivy BM25 + native vectors). Any recipe change rebuilds the index from scratch.
3. Search fetches lexical and vector lists per kind, fuses them with weighted RRF, optionally reranks the top candidates with a cross-encoder, and returns cited chunks within `budget_tokens`.
4. The skill tells the agent when to search, how to cite (`path > title`), which `scope` to use, how to read OKF flags, and when to remember a decision.

Deep dives: [Architecture](docs/architecture.md) (pipeline, sync, multi-client access, privacy, limits), [Reference](docs/reference.md) (manifest fields, source kinds, adapters, environment variables, client files), [OKF lifecycle](docs/okf-lifecycle.md), [IDEA Y FUENTES graph](docs/idea-graph.md), [MCP skills/resources](docs/mcp-skills.md), [Filesystem projection](docs/filesystem.md) and [Code mode](docs/code-mode.md).

## Comparisons and evaluation

- **Prior art** (public research, Dec 2026): xerj, Graphify, Cognee, Mem0/OpenMemory, Basic Memory, Khoj, Onyx, RAGFlow and others each cover part of the problem. This router's bet is federation: one tool surface, one manifest, privacy profiles and a token budget. Table and takeaways in [docs/comparisons.md](docs/comparisons.md).
- **Embedding bake-off** (24 EN/ES memory questions): `embeddinggemma-2` wins (hit@5 100%, MRR 0.802), ahead of Qwen3-Embedding-0.6B (0.783), BGE-M3 (0.750) and multilingual MiniLM (0.729, the lighter starter default; the English-only MiniLM misses 6/14 Spanish questions).
- **Full-index eval** (32 EN/ES questions, docs + web + code): RRF only 28/32 (MRR 0.771); with `bge-reranker-v2-m3` topN 20 **32/32 (MRR 0.851)**. Reranker candidates and trade-offs: [docs/comparisons.md](docs/comparisons.md).

## Troubleshooting

- **First connection is slow**: the wrapper builds `dist/` on first use. Run `node scripts/cli.mjs health` once; if an MCP client still times out, reconnect.
- **`context_docs` / `context_trace` missing**: declare the adapter in `context.index.yaml` and prepare its CLI (`context install npm/<library>`; `codebase-memory-mcp cli index_repository --repo-path . --name <project>`).
- **Rerank too slow on CPU**: lower `index.rerank.topN` or remove the `index.rerank` block; RRF-only is instant.
- **Stale or empty results**: call `context_sync`. Starter sources are all `private`; a `public` server sees nothing until sources are marked public.
- **`manifestSource: "starter"`**: no `context.index.yaml` yet; call `context_init` or run `node scripts/cli.mjs init`.

## Development

```bash
npm test               # 91 tests, 18 files
npm run typecheck
npm run build
npm run eval:offline   # deterministic hash-embedding eval used in CI
npm run eval           # hit@k and MRR over 32 EN + ES questions (needs sync + models)
npm run bakeoff -- --out eval/bakeoff-results.json
claude plugin validate .
```

Working rules for contributors live in [AGENTS.md](AGENTS.md). [MIT](LICENSE) license.
