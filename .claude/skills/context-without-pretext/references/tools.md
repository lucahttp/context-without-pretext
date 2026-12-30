# Tools, resources and prompts

## MCP tools

The MCP server is registered as `context-without-pretext`. Core surface: **private = 4 tools** (`context_search`, `context_health`, `context_sync`, `context_remember`, plus `context_init` while no manifest file exists) and **public = 3 tools** (`context_search`, `context_health`, `context_sync`). Declaring a `library_docs` source adds `context_docs` where visible; declaring a `code_graph` source adds `context_trace`.

| Tool | Arguments | Returns |
| --- | --- | --- |
| `context_search` | `query` (required); `scope` = `auto` \| `memory` \| `web` \| `code` \| `public_code`; `limit` 1–25 (default 8); `budget_tokens` 64–20000 (default 2000); `include_deprecated` boolean | `profile`, `query`, `hits[]` (cited `path`, `title`, `content`, `score`, `matched`, `lexicalRank`, `vectorRank`, `rerankScore?`, OKF flags), `tokensUsed`, `notes[]`. |
| `context_health` | none | project, profile, manifest hash/source/sync state, counts by kind, pending/stale sources, embedding/rerank recipe, OKF summary, wired adapters. |
| `context_sync` | none | incremental sync report (`indexedFiles`, `indexedChunks`, `skippedFiles`, `removedFiles`, `pending[]`). |
| `context_remember` | `title` (≤160), `content`, `description` (≤300 optional), `tags` (≤12 optional) | Writes private OKF markdown to `context/notes/` and indexes it. |
| `context_init` | none | Writes starter `context.index.yaml` only when no manifest exists. Private only. |
| `context_docs` | `library`, `topic`; optional `version`, `limit` 1–10 (default 3), `budget_tokens` 64–20000 | Adapter `neuledge/context`; enforces manifest allow-list. |
| `context_trace` | `symbol` (bare code symbol), optional `direction` inbound/outbound/both, `depth` 1–15 | Adapter `codebase-memory-mcp` trace result. |

## Choosing a scope

- Omit `scope` (`auto`) for mixed questions: every indexed kind is fused so code does not drown prose.
- `memory`: docs, ADRs, notes, glossary, OKF concepts.
- `code`: where a symbol is defined or implemented (tree-sitter symbol chunks).
- `web`: cached web pages declared in the manifest.
- `public_code`: pinned public repositories declared in the manifest.
- Pass `include_deprecated: true` only when the user asks about deprecated or historical concepts.

## MCP resources

| URI | Content |
| --- | --- |
| `skill://context-without-pretext/SKILL.md` | This skill (Agent Skills format; advertised via `skills/list`). |
| `skill://context-without-pretext/references/*.md` | Supporting references (`tools.md`, `manifest.md`, `cli.md`, `troubleshooting.md`). |
| `skill://context-without-pretext/scripts/context.mjs` | Portable CLI wrapper. |
| `context://manifest` | Manifest as YAML (private sources filtered out in the public profile). |
| `context://health` | Same JSON as `context_health`, for the active profile. |

The server implements the **MCP Skills extension** (`io.modelcontextprotocol/skills`) over the Resources primitive: `skills/list`, `skills/get` and `resources/directory/read` (with `directoryRead: true`), plus a `server/discover` compatibility response for base protocol `2026-07-28`. Each skill file's entry carries `sha256:` digest and byte `size`, and reads are served through standard `resources/read`. The MCP SDK currently negotiates up to protocol `2025-11-25`; these handlers are additive and forward-compatible.

## MCP prompts

- `context_brief` (`topic`): asks the agent to build a cited context pack for a topic (health → search → cite → gaps).
- `remember_decision` (`decision`): asks the agent to save a durable decision with `context_remember`.

## Typical asks

- "¿Qué decidimos sobre el storage?" → `context_search` with `scope: "memory"`.
- "Where is `rrfFuse` defined?" → `context_search` with `scope: "code"`; then `context_trace` with `symbol: "rrfFuse"` if wired.
- "How does zod coerce strings in this version?" → `context_docs` if available; otherwise `context_search`.
- "Remember that we chose X" → `context_remember`, one note per decision, never secrets or personal data.
- After editing `context.index.yaml` or adding docs → `context_sync`.
