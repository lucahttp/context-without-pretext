# Troubleshooting, privacy and limits

## First run

- **First connection is slow:** the first run installs dependencies and builds `dist/`; run `node scripts/cli.mjs health` once, then reconnect the MCP client.
- **First embedding/rerank call downloads models:** embeddinggemma-2 (~314 MB q8) and optionally bge-reranker-v2-m3 (~570 MB q8). Set `TRANSFORMERS_CACHE_DIR` or `HF_HOME` to reuse a cache; set `HF_HUB_OFFLINE=1` only when the cache is already populated.
- **`manifestSource: "starter"`:** there is no `context.index.yaml` yet; call `context_init` or run `context-without-pretext init`.
- **Empty or stale results:** call `context_sync`. In the `public` profile starter sources are all private, so nothing is visible until sources are marked `public`.

## Tools and adapters

- **`context_docs` missing:** the manifest has no active `library_docs` source. Install the package (`context install npm/<library>`), declare `libraries` in the manifest and run `context_sync`.
- **`context_docs` errors with "No packages installed":** install packages for the adapter home declared in the manifest (or drop the source).
- **`context_trace` missing or fails:** declare a `code_graph` source with `adapter: codebase-memory-mcp` and a `project`, index it with `codebase-memory-mcp cli index_repository --repo-path . --mode fast --name <project>`, and pass a bare symbol name (`search`, not `context_search`).
- **Web sources stay pending:** fetching needs `firecrawl-local` on PATH; the last good copy stays searchable.
- **Rerank too slow on CPU:** lower `index.rerank.topN` or remove the `index.rerank` block, then `context_sync`.

## Skills, resources and filesystem

- The skill is served as `skill://context-without-pretext/SKILL.md` and advertised through `skills/list` / `skills/get` (MCP Skills extension). `resources/directory/read` lists skill directories.
- On MCP SDK protocol revisions older than `2026-07-28`, clients still see resources via standard `resources/list` and `resources/read`; the extension methods are additive.
- `context-without-pretext fs` writes `.context/fs/` (derived, gitignored). Regenerate after changing the manifest or skill. Tool scripts call the CLI; they are not read-only.

## Security and limits

- Never store secrets, tokens or personal data in notes; `context_remember` writes private markdown.
- Public/private is chosen at server start (`CONTEXT_PROFILE`); use two server entries if a session needs both.
- **No MCP HTTP transport or OAuth** (stdio only). **No FUSE/virtio-fs mount**: `fs` is a userspace directory projection. **No call-graph index inside Turso** (use `context_trace`). **No file watcher**: sync via CLI/MCP/startup bootstrap. Token counts are estimates (~4 chars/token).
- `fs` and `graph` are derived artifacts; never commit `.context/`.
