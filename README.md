# Context Without Pretext

**Persistent context for your agents. Zero setup, every `git pull` can recreate the context.**

Context Without Pretext is a local-first context router MCP server plus a usage skill, packaged for **Claude Code**, **GitHub Copilot** (VS Code agent mode and Copilot CLI) and **OpenCode V2**. It does not replace your code graph, your library docs tool or your web fetcher: it federates them behind one small tool surface, one committed manifest, one private/public source policy and one token budget.

- **Manifest = intent.** `context.index.yaml` declares sources, visibility, chunking, embedding recipe, fusion, rerank and adapter options. Commit it.
- **Index = derived.** `.context/router.db` (Turso Database: Tantivy BM25 + native vectors) is rebuilt from the manifest. Gitignore it.
- **Retrieval = hybrid.** BM25 + cosine similarity fused with per-kind Reciprocal Rank Fusion, optional cross-encoder rerank, token budget, citations.
- **Profiles = privacy.** `private` sees everything and can write notes; `public` only sees `public` sources and has no write tools. Enforced in SQL, core, MCP tool surface, reranker input and adapters.
- **Four indexed source kinds.** `memory` (markdown docs/notes), `web` (Firecrawl Local with TTL), `code` (tree-sitter symbols), `public_code` (pinned GitHub files via raw API).
- **Adapters = structure and live docs.** `context_trace` delegates symbol traces to `codebase-memory-mcp`; `context_docs` queries versioned library docs through `neuledge/context`.
- **Knowledge = OKF.** Memory markdown can be an Open Knowledge Format v0.3 bundle: typed concepts, `index.md` navigation, `log.md` history, lifecycle (`status`, `stale_after`, `superseded_by`) and trust tiers (`generated`, `verified`).
- **Clone and open.** On MCP start the server checks the manifest hash and rebuilds a missing or stale index in the background (disable with `CONTEXT_AUTO_SYNC=off`).
- **Multi-client safe.** Claude Code, Copilot, OpenCode and the CLI can use the same project database at the same time: reads are concurrent and snapshot-free, writes are short transactions with retries, and syncs queue behind a cross-process lock.

The idea started with a simple question: can one router with BM25, Turso and local embeddings give an agent the right context from notes, docs, code, library APIs and the web without duplicating existing tools? The research (see [How it compares](#how-it-compares)) said: combine, don't rebuild; keep the router thin and own the federation, privacy and evaluation.

## Install

Requires Node.js >= 22 (with npm). Works on Windows, macOS and Linux. Optional extras — Firecrawl Local, `codebase-memory-mcp`, the `neuledge/context` CLI — are only needed for the sources/adapters that use them.

The MCP and CLI wrappers (`scripts/mcp-server.mjs`, `scripts/cli.mjs`) run `scripts/ensure-build.mjs` on first use: if dependencies are missing it runs `npm install`, and if `dist/` is missing or older than `src/` it runs `npm run build`. Progress goes to stderr, never stdout. On a cold checkout this can take a minute; to prepare the build before connecting a client, run once from the checkout:

```bash
node scripts/cli.mjs health
```

### Claude Code (plugin + marketplace)

This repository is both a Claude Code plugin and its own marketplace (`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`). It loads the skill `context-without-pretext` and an MCP server named `plugin:context-without-pretext:context-router` (tools appear as `mcp__plugin_context-without-pretext_context-router__context_*`).

```text
/plugin install context-without-pretext --marketplace lucahttp/context-without-pretext
```

Or add the marketplace and install the plugin separately:

```text
/plugin marketplace add lucahttp/context-without-pretext
/plugin install context-without-pretext@context-without-pretext
```

To try a local checkout without installing: `claude --plugin-dir .` from this repository. After changing plugin files: `/reload-plugins`. Validate the packaging with `claude plugin validate .`.

### GitHub Copilot

**VS Code agent mode** reads `.vscode/mcp.json` (the `servers` shape, `stdio`). This repo ships one for working inside this repository:

```json
{
  "servers": {
    "context-router": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/scripts/mcp-server.mjs"],
      "env": { "CONTEXT_PROFILE": "private" }
    }
  }
}
```

For another project, copy that block into its `.vscode/mcp.json` and replace `${workspaceFolder}` with the absolute path of your checkout of this repo (for example `"C:/tools/context-without-pretext/scripts/mcp-server.mjs"`).

**Copilot CLI** does not read `.vscode/mcp.json`; it uses `type: "local"` config. Register the server from anywhere:

```bash
copilot mcp add context-router -- node "/abs/path/to/context-without-pretext/scripts/mcp-server.mjs"
```

That writes `~/.copilot/mcp-config.json`. For a per-repository setup, commit `.github/mcp.json` (this repo ships one that runs `node scripts/mcp-server.mjs` with `tools: ["*"]`). Project MCP servers load after you confirm folder trust. Check with `copilot mcp get context-router --json`.

**Skills for Copilot** live in `.github/skills/<name>/SKILL.md` (also `.claude/skills` and `.agents/skills` for projects, `~/.copilot/skills` or `~/.agents/skills` for your machine). This repo ships `.github/skills/context-without-pretext/SKILL.md`; copy that folder into your own project or personal skills directory to use the skill there.

### OpenCode V2

OpenCode V2 reads native `mcp.servers` in `opencode.json(c)` and skills from `.opencode/skills`, `.claude/skills`, `.agents/skills` or explicit `skills` entries. This repo ships `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "context-router": {
        "type": "local",
        "command": ["node", "scripts/mcp-server.mjs"],
        "timeout": { "startup": 180000, "catalog": 60000 }
      }
    }
  },
  "skills": ["./skills"]
}
```

For another project, either run `opencode mcp add context-router -- node "/abs/path/to/context-without-pretext/scripts/mcp-server.mjs"` or add the `mcp.servers.context-router` entry above with the absolute path. The higher `startup` timeout only matters on the very first cold build. OpenCode reloads config live; restarting is not required. Tools are exposed as `context_router_context_search` (or grouped under `context-router` in Code Mode).

### Any other MCP client (or plain CLI)

Build once with `npm install && npm run build` (or just run the wrapper), then use the wrapper as a stdio MCP server:

```json
{
  "mcpServers": {
    "context-router": {
      "command": "node",
      "args": ["/abs/path/to/context-without-pretext/scripts/mcp-server.mjs"],
      "env": { "CONTEXT_PROFILE": "private" }
    }
  }
}
```

Use `"CONTEXT_PROFILE": "public"` for subagents or sessions that must only see public sources. The CLI exposes the same operations:

```bash
node scripts/cli.mjs init                     # write the starter manifest to ./context.index.yaml
node scripts/cli.mjs health
node scripts/cli.mjs sync
node scripts/cli.mjs search "reciprocal rank fusion"
node scripts/cli.mjs search "rrfFuse" --scope code
node scripts/cli.mjs remember --title "Cache TTL" --content "Web sources expire after 14 days."
node scripts/cli.mjs docs zod "coerce string"                 # adapter: neuledge/context
node scripts/cli.mjs trace rrfFuse --direction inbound --depth 2   # adapter: codebase-memory-mcp
node scripts/cli.mjs serve                    # same as scripts/mcp-server.mjs
```

During development in this repo you can also use `npm run dev -- <command>` (tsx, no build needed).

### The skill

One skill, three mirrors, byte-identical (a test enforces it):

- `skills/context-without-pretext/SKILL.md` — Claude Code plugin skill (and canonical source).
- `.github/skills/context-without-pretext/SKILL.md` — GitHub Copilot project skill.
- `.claude/skills/context-without-pretext/SKILL.md` — Claude Code and OpenCode project skill (OpenCode auto-discovers `.claude/skills`).

The skill tells the agent when to call each tool, to search before guessing, to cite hits by `path > title`, to report OKF flags (stale, deprecated, superseded, trust), to respect the active profile, to choose a `scope`, and how to handle first run: call `context_health`, and if `manifestSource` is `"starter"` call `context_init` then `context_sync` (or ask the user to run the init command in the public profile). It also documents CLI equivalents and troubleshooting.

## First run in a project

If the project has no `context.index.yaml`, the MCP server does not fail: it uses a built-in starter manifest in memory (`health.manifestSource` is `"starter"`). The starter indexes markdown at the project root, `docs/**/*.md`, `context/notes/**/*.md`, and common code globs under `src/`, `packages/*/src/`, `lib/` and `app/` for TypeScript/TSX/JS/JSX/Python; it uses the lighter multilingual embedding model (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, 384 dims, ~118 MB) and no reranker, web or adapters.

- In `private`, the agent can call `context_init` to write the starter `context.index.yaml` to the project root (it never overwrites; the running router keeps the same manifest hash), then edit it and call `context_sync`.
- From a terminal, `context-router init [--force]` (or `node scripts/cli.mjs init`) does the same.
- An explicit manifest path (`--manifest FILE` or `CONTEXT_MANIFEST`) is always read from disk; a typo still fails loudly instead of silently using the starter.
- After you edit the manifest to add sources (docs globs, web URLs, `public_code` repos, adapters) run `context_sync` (or `sync`). Commit `context.index.yaml`; never commit `.context/`.
- Every starter source is `private`; a server started with `CONTEXT_PROFILE=public` sees nothing until the manifest marks sources `public` or adds public `web` / `public_code` sources.

## MCP tools

| Tool | Registered for | What it does |
| --- | --- | --- |
| `context_search` | both profiles | Hybrid search: `query`, optional `scope` (`auto`, `memory`, `web`, `code`, `public_code`), `limit` (default 8), `budget_tokens` (default 2000), `include_deprecated`. Returns cited chunks, trust/staleness flags, ranks and optional `rerankScore`. |
| `context_health` | both profiles | Indexed files/chunks by kind, manifest hash and sync state, `manifestSource` (`file` or `starter`), embedding and rerank recipe, pending and stale sources, OKF summary (types, status, trust tiers, stale, invalid `stale_after`, superseded), adapters declared and wired. Filtered by profile. Cheap; safe before searching. |
| `context_sync` | both profiles | Incremental refresh from the manifest. In `public` profile only public sources are read. |
| `context_init` | `private` only, while no manifest file exists | Writes the built-in starter `context.index.yaml` to the project root. Never overwrites. |
| `context_remember` | `private` only | Writes a private OKF concept to `context/notes/` and indexes it (via the normal sync path). |
| `context_docs` | profiles that can see a public/wired `library_docs` adapter | `library`, `topic`, optional `version`, `limit`, `budget_tokens`. Enforces the manifest allow-list; returns sections with source paths. |
| `context_trace` | profiles that can see a wired `code_graph` adapter | `symbol`, optional `direction` (`inbound` = callers, `outbound` = callees, `both`), `depth` 1–15. Proxies `codebase-memory-mcp trace_path`. |

With the repository's full default manifest: **private = 6 tools** (search, health, sync, remember, docs, trace), **public = 4 tools** (docs, health, search, sync). With the built-in starter (no adapters declared): **private = 5** (adds `context_init`, has no docs/trace), **public = 3** (health, search, sync). Private sources are invisible to the public profile.

Environment variables: `CONTEXT_PROFILE` (`private` default), `CONTEXT_MANIFEST` (`context.index.yaml`), `CONTEXT_DB` (`.context/router.db`), `CONTEXT_AUTO_SYNC` (`off`/`0` disables background bootstrap), `FIRECRAWL_LOCAL_BIN`, `CBM_BIN`, `NEULEDGE_CONTEXT_BIN`, `GITHUB_TOKEN`, `TRANSFORMERS_CACHE_DIR` or `HF_HOME`, `HF_HUB_OFFLINE=1`.

## The manifest

One committed YAML file. See [context.index.yaml](context.index.yaml) for a complete example and the starter in `src/core/starter.ts` for the minimal one.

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

- **`memory`**: markdown files inside the repo (docs, ADRs, notes, OKF bundles). Reserved OKF `index.md`/`log.md` inside a bundle are skipped. Frontmatter feeds OKF metadata (below).
- **`code`**: source files chunked by top-level symbol with `web-tree-sitter` + `@repomix/tree-sitter-wasms` (TypeScript/TSX/JavaScript, Python, Go, Rust, Ruby, Java, C/C++, C#, PHP, Kotlin, Lua, Swift, Elixir, Dart, CSS, Vue, Solidity). Exported declarations, classes, interfaces, type aliases, enums, variable declarators and decorated definitions become chunks named after the symbol. Missing grammars, parse errors (`rootNode.hasError`) and symbol-less files fall back to line chunks. Trees and parsers are deleted after each file.
- **`web`**: pages fetched with Firecrawl Local (`firecrawl-local scrape <url> --markdown`, `FIRECRAWL_CLOUD=off`) and cached with `ttlDays` (default 14). Remote sources that fail are reported as pending; the last good copy stays searchable. Local sources still index.
- **`public_code`**: pinned public repository files fetched read-only from GitHub (tree listing via the REST API, contents from `raw.githubusercontent.com`). Markdown is chunked as concepts, code with the tree-sitter chunker, and every file is cited as `gh:<owner>/<repo>@<ref>:<path>`. Set `GITHUB_TOKEN` for higher API rate limits. Truncated GitHub trees fail loudly instead of silently indexing a subset. No clone, no checkout, no code execution.

All local globs are resolved with `realpath` and must stay inside the repository root: `../` patterns and symlinks escaping the repo are skipped.

Adapter prerequisites (once per machine):

```bash
# Code graph: index this repo with CBM using the project name declared in the manifest
codebase-memory-mcp cli index_repository --repo-path . --mode fast --name context-router-demo

# Library docs: install the packages listed in the manifest
context install npm/zod
```

The manifest's `library-docs` source sets `home: .cache/context-home` so this repo's demo does not touch your global `~/.context`. Drop `home` to use your own packages and adjust `libraries` (allow-list).

Offline demo without downloading a model: copy `context.index.yaml` and set `embedding: { provider: hash, model: hash, dims: 256 }`, and remove `index.rerank`. Hash embeddings are deterministic feature hashing for tests and offline demos, not semantic search.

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

## How it compares

Two kinds of comparison: **prior art** (desk research over public sources, December 2026 — not a head-to-head benchmark) and **measured bake-offs** run in this repository.

### Prior art: who solves the same problem

| Project | What it indexes | Engine / approach | MCP | Gap vs this design |
| --- | --- | --- | --- | --- |
| **xerj** (Apache-2.0) | code, docs, logs, JSONL/CSV, PDF | single Rust binary; BM25 + vector + hybrid; Elasticsearch wire-compatible | yes | no notes/memory or public/private source profiles; closed query layer (unverified) |
| **Graphify** (Apache-2.0) | code, docs, SQL, configs, PDFs | knowledge graph, ~13 tools | optional | no declared hybrid BM25+vector; no web cache or notes |
| **Cognee** | documents + agent memory | graph + vectors | yes | no code graph or cached web; agent-memory oriented |
| **Mem0 / OpenMemory** | conversation facts and memories | vector + graph | yes via OpenMemory | no project docs/code ingestion; no token budget |
| **Basic Memory** | markdown notes as source of truth | SQLite full-text/SQL | yes | no code graph, dense vectors or web |
| **Letta** | agent memory blocks | vectors + agent state | MCP client, not a corpus router | agent framework, not a source federator |
| **Khoj** (AGPL-3.0) | notes, docs, PDFs, GitHub, web | semantic search on Postgres/pgvector | partial | no code graph or public/private profiles per source |
| **Onyx** (MIT community) | enterprise documents, 40+ connectors | OpenSearch BM25 + vector + rerank | MCP as client | document RAG platform; not notes or code graph |
| **RAGFlow** (Apache-2.0) | PDFs, tables, documents | Elasticsearch hybrid + rerank | partial | no code graph or personal memory |
| **MCP Memory Service** | memories, code, docs, commits | sqlite-vec + local ONNX; other backends | yes | semantic memory without native BM25 or code graph |
| **Context+** | codebase | tree-sitter AST + RAG + spectral clustering | yes | own code only; no docs, notes, web or public code |

**Reading.** Nobody combines all five source kinds the way this router does. xerj covers code+docs+PDF with hybrid search and an MCP server; Graphify adds a graph; Basic Memory owns notes; Khoj/Onyx add connectors and web. The differential is not the index engine — it is **federation with privacy profiles, citations and a token budget** behind one small tool surface. Gateways such as MetaMCP, Docker MCP Gateway or IBM ContextForge filter by server or tool, not by chunk visibility; here `visibility` is a property of every source and chunk, enforced before ranking and again in the MCP surface.

**What we took from the research.**

- *Combine, don't rebuild.* The heavy parts stay in tools that already do them: `codebase-memory-mcp` for the code graph and traces, `neuledge/context` for versioned library docs, Firecrawl Local for web snapshots, GitHub raw API for pinned public code, tree-sitter WASM for symbol chunks, Turso Database for one-file BM25 + vectors.
- *Web is a cache, not a source of truth.* TTL, pending failures, last good copy kept, citation required.
- *Rerank and freshness from day one.* The full manifest enables cross-encoder rerank; OKF `status`, `stale_after`, `superseded_by` and trust tiers are surfaced on hits and in `health`.
- *Reproducible evaluation.* A committed 32-question set with gold paths/titles, a 24-question memory-only bake-off set, and the results JSON in the repo.
- *Thin router in TypeScript.* Fewer connectors than Khoj/Onyx, no UI, no server: one stdio MCP server and one CLI. That is the deliberate trade-off.

**Deviations from the initial state-of-the-art recommendation.**

- The research suggested BGE-M3 or Qwen3-Embedding-0.6B by MTEB rank; our own bilingual bake-off put `embeddinggemma-2` first on hit@5 and MRR, so it is the full-manifest default, and the light multilingual MiniLM is the starter default.
- The research warned that a binary public/private profile is weaker than per-query ACLs. That is still true: visibility is per source and per chunk, but the profile is chosen when the server starts (`CONTEXT_PROFILE`), not per query. A public server literally has no private rows to read and no write tools; use two server entries if you need both surfaces in one session.
- Instead of inventing a new knowledge format, memory markdown follows OKF v0.3 so humans and other tools can read the same files.

### Embedding bake-off (measured)

`npm run bakeoff` indexes `docs/` + `context/notes/` once per candidate with the same chunker, RRF settings and 24 memory questions (10 English, 14 Spanish: 12 from the SubQ intern plus 4 OKF lifecycle questions), then reports hit@5 and MRR. Results live in [eval/bakeoff-results.json](eval/bakeoff-results.json); configure candidates in [eval/bakeoff.yaml](eval/bakeoff.yaml). Timings are warm-cache, ~24 questions, excluding download.

| Candidate | Model | Dims | q8 size | License | hit@5 | MRR | EN | ES | s |
| :--- | :--- | ---: | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| minilm-l6-en | Xenova/all-MiniLM-L6-v2 | 384 | ~23 MB | Apache-2.0 | 75.0% | 0.569 | 10/10 | 8/14 | 0.7 |
| multilingual-minilm | Xenova/paraphrase-multilingual-MiniLM-L12-v2 | 384 | ~118 MB | Apache-2.0 | 100.0% | 0.729 | 10/10 | 14/14 | 1.0 |
| bge-m3 | Xenova/bge-m3 | 1024 | ~568 MB | MIT | 100.0% | 0.750 | 10/10 | 14/14 | 2.5 |
| **embeddinggemma-2** | onnx-community/embeddinggemma-2-ONNX | 768 | ~314 MB (text) | Apache-2.0 | **100.0%** | **0.802** | 10/10 | 14/14 | 7.7 |
| qwen3-embedding-0.6b | onnx-community/Qwen3-Embedding-0.6B-ONNX | 1024 | ~614 MB | Apache-2.0 | 100.0% | 0.783 | 10/10 | 14/14 | 3.3 |
| f2llm-v2-0.6b | onnx-community/F2LLM-v2-0.6B-ONNX | 1024 | ~598 MB | Apache-2.0 | 100.0% | 0.703 | 10/10 | 14/14 | 4.2 |

Reading: the English-only MiniLM baseline misses 6 of 14 Spanish questions; every multilingual candidate solves the set. `embeddinggemma-2` has the best MRR and is the default in `context.index.yaml` (768 dims, prefixes `task: search result | query: ` and `title: none | text: `). The lighter choice is `paraphrase-multilingual-MiniLM-L12-v2` (~118 MB), which is what the starter manifest uses. These are 24 questions: re-run the bake-off with your own set before switching. License and size notes come from the model repos in December 2026.

### Reranker candidates (researched)

Reranking was added after the embedding bake-off. The candidates below were compared from public model repos (December 2026); only `bge-reranker-v2-m3` was then measured end-to-end in the full-index eval.

| Model | q8 size | Languages | License | Verdict |
| :--- | ---: | :--- | :--- | :--- |
| **onnx-community/bge-reranker-v2-m3-ONNX** | ~571 MB (568M params) | 100+ (incl. Spanish) | Apache-2.0 | **Default.** Best multilingual quality under ~600 MB on CPU. |
| Xenova/bge-reranker-base | ~279 MB (278M) | ZH + EN | MIT | Lighter, but no robust Spanish. |
| Xenova/bge-reranker-large | ~536–562 MB | ZH + EN | MIT | No size win over v2-m3, no Spanish. |
| Xenova/ms-marco-MiniLM-L-6-v2 | ~23–90 MB (22.7M) | EN | Apache-2.0 | Tiny English fallback. |
| jinaai/jina-reranker-v1-tiny-en | ~33 MB | EN | Apache-2.0 | Long inputs up to 8192 tokens, English only. |
| jinaai/jina-reranker-v2-base-multilingual | ~280 MB | multilingual + code | CC-BY-NC-4.0 | Avoid: non-commercial license and a config workaround needed. |
| mixedbread-ai/mxbai-rerank-xsmall-v1 | ~87 MB (70.8M) | EN | Apache-2.0 | Small English option. |
| mxbai-rerank-base-v2 (ONNX fp16) | ~947 MB | 100+ | Apache-2.0 | Avoid on CPU: causal-LM scoring with `"0"/"1"` labels; only fp16 export usable. |

Implementation notes: `pipeline("text-classification")` is not used; single-logit pair scoring is done with `AutoTokenizer` + `AutoModelForSequenceClassification` and raw `logits` (configurable `dtype`, default `q8`, `topN` default 20). Unverified in public sources: max tokens for `bge-reranker-v2-m3` (512 vs 8192), exact parameter count for Jina v2, and CPU tokens/sec for all candidates. Those numbers were not measured here.

### Full-index eval (measured, docs + cached web + code + rerank)

`npm run eval` runs 32 questions (14 English, 18 Spanish; 20 `auto`, 8 scoped to `code`, 4 scoped to `memory` for OKF lifecycle; includes 12 code/OKF queries `c-01`..`c-12`) against the default index (`embeddinggemma-2`, tree-sitter code source included, cached web pages):

| Configuration | hit@5 | MRR | EN | ES |
| :--- | ---: | ---: | ---: | ---: |
| RRF only (rerank block removed) | 28/32 (87.5%) | 0.771 | 13/14 | 15/18 |
| + `bge-reranker-v2-m3` q8, topN 20 (default) | **32/32 (100.0%)** | **0.851** | 14/14 (MRR 0.871) | 18/18 (MRR 0.835) |
| + `bge-reranker-v2-m3` q8, topN 10 | 31/32 (96.9%) | 0.844 | 14/14 | 17/18 |

Reranking is CPU-bound: on the development machine a 32-question eval takes ~198 s with topN 20 (~6 s/query including one model load) versus ~88 s with topN 10 (~2.7 s/query); RRF-only is instant. Lower `topN` or delete `index.rerank` when latency matters. At the time of writing the repository's own index holds 45 files / 338 chunks (code 236, memory 71, web 31).

What is **not** measured here: pass@k on generated answers, nDCG@10, p95 latency, cross-project generalisation, or a head-to-head benchmark against the prior-art projects above. Privacy is checked with canary tests ([tests/privacy.test.ts](tests/privacy.test.ts) verifies that private markers never appear in SQL results, core search, MCP public surface, reranker input or public adapters), not as a measured leak rate.

### Composition: what this router uses and what it delegates to

| Need | Who provides it | How this router uses it |
| :--- | :--- | :--- |
| One-file index (BM25 + vectors) | Turso Database (`@tursodatabase/database`) | Derived `.context/router.db`; rebuilt from the manifest; never committed. |
| Local embeddings and rerank | transformers.js (`@huggingface/transformers`) + ONNX models | Lazy-loaded, cached on disk; no API calls, no data sent to model providers. |
| Symbol chunks | web-tree-sitter + `@repomix/tree-sitter-wasms` | Top-level symbols for 20 languages, plain fallback. |
| Code graph and traces | `codebase-memory-mcp` | Query-time adapter (`context_trace`); graph stays owned by CBM. |
| Versioned library docs | `neuledge/context` | Query-time adapter (`context_docs`); allow-list from the manifest. |
| Web pages | Firecrawl Local | TTL cache of markdown snapshots with pending-failure handling. |
| Pinned public code | GitHub REST tree API + `raw.githubusercontent.com` | Read-only fetch at a pinned tag or SHA; no clone, no execution. |
| Knowledge format | OKF v0.3 | Concepts, reserved `index.md`/`log.md`, status, staleness, trust tiers. |

## How sync works

1. Acquires a cross-process lock (`<db>.lock`, waits up to 2 minutes for a live holder, reclaims locks whose process is gone or older than 10 minutes) and serializes in-process calls.
2. `memory`: globs are contained to the repo root via `realpath`; blocks come from SHA-256 hashes; changed files are re-chunked and re-embedded; deleted files lose their chunks; reserved OKF files are skipped.
3. `code`: same incremental flow, tree-sitter symbol chunks, plain fallback.
4. `web`: skips URLs within `ttlDays`; re-fetches otherwise; unchanged content only refreshes `fetched_at`; failures become pending and keep the last good copy.
5. `public_code`: lists matched files for `repo@ref`; skips files within TTL (fetch count stays flat); re-fetches expired ones; unchanged content only refreshes `fetched_at`; files removed upstream are pruned; per-file failures become pending; a listing failure protects every previously indexed file of that source.
6. Each file is replaced in one transaction (files row + chunks + FTS rows). No partial file state is visible.
7. Changing the embedding model, `dims` or chunker signature drops the derived tables and forces a rebuild; a schema version bump does the same.

**Multiple clients on one database.** Turso holds an exclusive OS lock for the lifetime of a read-write connection, so the store keeps no connection open between calls: reads open short-lived read-only connections, writes open short-lived read-write connections and retry for up to 15 seconds if another process is writing. An idle MCP server therefore blocks nobody, the CLI works while clients are connected, and every call sees the latest committed data (including notes written by another client). `tests/router.test.ts` covers two live routers sharing one database; `scripts/ensure-build.mjs` uses its own lock for first-run builds.

## Privacy model

- Every source declares `visibility: private` or `public`. The `public` profile filters at SQL level, hides private sources from health output, drops private chunks before reranking and never registers write tools (`context_remember`, `context_init`).
- In `public`, `context_sync` only reads public sources: private files are never opened or embedded.
- Adapters are only registered when the active profile can see the source.
- Nothing leaves the machine except: the one-time model download from Hugging Face for the model named in the manifest, fetches for `web` and `public_code` sources you declare, and the local adapter CLIs you wire up. Notes, manifests and the index stay local. `context_remember` writes private notes; never store secrets or personal data in them.

## Packaging and repository layout

```
.claude-plugin/        plugin.json (metadata + inline MCP server) and marketplace.json
skills/                canonical skill: context-without-pretext/SKILL.md
.github/skills/        mirror for GitHub Copilot
.claude/skills/        mirror for Claude Code / OpenCode project discovery
.github/mcp.json       Copilot CLI project config (type local, tools ["*"])
.vscode/mcp.json       VS Code agent mode config (servers, stdio, ${workspaceFolder})
opencode.json          OpenCode V2 config (mcp.servers, skills)
scripts/               ensure-build.mjs, mcp-server.mjs, cli.mjs (first-run build + wrappers)
src/core/              pure domain: manifest, starter, chunking, code helpers, okf, ranking, router, lock, ports
src/adapters/          TursoStore, Transformers/Hash embedder, Firecrawl Local fetcher, GitHub raw fetcher,
                       tree-sitter code chunker, transformers reranker, CBM + neuledge CLI adapters, runCli
src/mcp/               MCP server (6 tools private / 4 public with the full manifest; 5 / 3 with the starter),
                       background bootstrap on start
src/cli/               init, sync, search, docs, trace, health, remember, serve, eval
src/compose.ts         composition root (wires store, embedder, fetchers, chunker, reranker and adapters)
src/eval/              retrieval eval runner + embedding bake-off runner
tests/                 unit + integration tests (14 files, 70 tests: store concurrency, starter fallback,
                       packaging/skill mirrors, adapters with CLI fixtures, privacy canaries, MCP transport,
                       OKF conformance/lifecycle, tree-sitter chunking, rerank, public_code, bootstrap, paths)
docs/, context/        OKF bundles indexed by the default manifest
eval/                  questions.yaml (32), bakeoff.yaml + bakeoff.questions.yaml (24), bakeoff-results.json
```

Client config matrix:

| Client | MCP config | Skill location | Notes |
| --- | --- | --- | --- |
| Claude Code (plugin) | `.claude-plugin/plugin.json` → inline `mcpServers.context-router` with `${CLAUDE_PLUGIN_ROOT}/scripts/mcp-server.mjs` | `skills/context-without-pretext/` | Marketplace install or `claude --plugin-dir .`; server shows as `plugin:context-without-pretext:context-router`. |
| GitHub Copilot, VS Code agent mode | `.vscode/mcp.json` (`servers`, `type: "stdio"`, `${workspaceFolder}`) | `.github/skills/` (or `.claude/skills`, `.agents/skills`) | Also used for this repo's dogfooding. |
| GitHub Copilot CLI | `.github/mcp.json` (`mcpServers`, `type: "local"`, relative args, `tools: ["*"]`), or `copilot mcp add` → `~/.copilot/mcp-config.json` | `.github/skills/` (project), `~/.copilot/skills` (personal) | CLI does not read `.vscode/mcp.json`. |
| OpenCode V2 | `opencode.json` (`mcp.servers`, `type: "local"`, command array, `timeout`) | `.claude/skills/` auto-discovery + `skills: ["./skills"]` | Tool names `<server>_<tool>`; config reloads live. |
| Other MCP clients | Generic `mcpServers` JSON with `node <checkout>/scripts/mcp-server.mjs` | Copy the skill folder to the client's skills directory | `CONTEXT_PROFILE=public` for read-only sessions. |

There is no root `.mcp.json`: Claude Code's plugin manifest declares the MCP server inline with `${CLAUDE_PLUGIN_ROOT}`, while Copilot CLI expects a `local` entry with a path relative to the repository (or an absolute path). Keeping them in each client's native file avoids one format breaking the other.

## What V0 does not do

- No MCP HTTP transport; stdio only. No file watcher: sync happens via `context_sync`, CLI or the MCP start bootstrap.
- `public_code` fetches files through GitHub's API and raw host at a pinned ref; it does not clone repositories, resolve movable branch tips to a SHA, or run their code. Pin a tag or commit for reproducibility.
- No cross-encoder GPU batching; rerank runs on CPU in-process.
- Code chunking splits long symbols into same-titled parts (capped at 2 per `path#title` in results); no call-graph analysis in this index (use `context_trace` / CBM).
- Token counts are estimated (~4 chars per token), not tokenizer-exact.
- OKF attested computations and link-graph extraction are not implemented; trust tiers and `stale_after` are surfaced, not used for ranking.
- Public/private is a server-start profile, not per-query ACL; use two server entries if one session needs both surfaces.
- Bake-off covers memory sources only; cached web pages and code are excluded from the model comparison. Public model sizes/token limits are from model repos (December 2026) and not all re-verified.
- Single-writer sync lock waits up to 2 minutes; a live holder longer than that makes the second sync fail with the lock path in the message.

## Development

```bash
npm test            # 70 tests (14 files)
npm run typecheck
npm run build
npm run eval        # hit@k and MRR over 32 EN + ES questions (docs + cached web + code + rerank)
npm run bakeoff -- --out eval/bakeoff-results.json   # compare embedding models (24 memory questions)
claude plugin validate .                             # Claude Code plugin/marketplace check
copilot mcp get context-router --json                # Copilot CLI sees .github/mcp.json
```

Working rules for agents and humans are in [AGENTS.md](AGENTS.md). License: [MIT](LICENSE).
