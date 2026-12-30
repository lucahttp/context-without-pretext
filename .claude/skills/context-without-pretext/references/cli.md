# CLI, code mode and filesystem projection

## CLI commands

From a checkout, `npm link` puts `context-without-pretext` on the PATH; without it use `node scripts/cli.mjs <command>`. Global options: `--manifest FILE`, `--db FILE`, `--profile private|public`, `--offline`, `--json`, `--force`, `--out FILE`, `--help`, `--version`.

```bash
context-without-pretext setup <vscode|copilot|opencode|claude> [--dir DIR]
context-without-pretext init [--force]
context-without-pretext sync [--offline]
context-without-pretext search "<query>" [--scope auto|memory|web|code|public_code] [--limit N] [--budget TOKENS] [--include-deprecated] [--json]
context-without-pretext docs <library> <topic...> [--library-version V] [--limit N] [--budget TOKENS] [--json]
context-without-pretext trace <symbol> [--direction inbound|outbound|both] [--depth N] [--json]
context-without-pretext graph [--out FILE] [--json]
context-without-pretext fs [--out DIR] [--json]
context-without-pretext remember --title T --content C [--description D] [--tag TAG]...
context-without-pretext health [--json]
context-without-pretext mcp [--manifest FILE] [--db FILE] [--profile NAME]
context-without-pretext eval [--questions FILE] [--manifest FILE] [--db FILE] [--json] [--min-hit RATE] [--k N]
```

## Code mode (Anthropic-style) without a sandbox

Every operation has a `--json` CLI equivalent, so an agent with a shell can script reads, loops, filters and aggregations without loading tool schemas into context:

```bash
context-without-pretext search "hook 3 seconds" --json --limit 5 | jq '.hits[] | {path, title, score}'
context-without-pretext graph --json > graph.json
```

The MCP surface stays tiny (4 core tools, ~600 tokens of schemas), and results are already trimmed server-side by `budget_tokens`, so you do not need FUSE or a code-execution sandbox to keep context small. See `docs/code-mode.md` in the repository for the pattern and trade-offs.

## Filesystem projection (mcpfs-inspired)

`context-without-pretext fs [--out DIR]` writes a read-only-by-convention userspace tree (default `.context/fs/`), cross-platform, inspired by OpenAI's `mcpfs`:

```
.context/fs/
  search.mjs | search | search.cmd
  tools/context_search.mjs | .cmd | (sh)   # one executable per tool, --help, JSON input
  resources/context/manifest.yaml
  resources/context/health.json
  skills/context-without-pretext/{SKILL.md,references/,scripts/}
```

- `node tools/context_search.mjs --help` prints name, description, options and example.
- `node tools/context_search.mjs --query "..." --scope memory` or `node tools/context_search.mjs '{"query":"..."}'` calls the CLI with the active profile.
- `node search.mjs --tools context` searches the local catalog (tools, resources, skills) without calling the MCP server.
- The tree is regenerated from the manifest/skill; it is not a kernel mount. Unlike `mcpfs` (Linux FUSE/virtio-fs demo), it works on Windows without admin or FUSE. Treat tool scripts as live actions: they can run `context_sync` or `context_remember` in the private profile.

## Client configs

`setup vscode|copilot|opencode` writes `.vscode/mcp.json`, `.github/mcp.json` or `opencode.json` and copies the full skill folder (SKILL.md + references + scripts) into `.claude/skills/context-without-pretext/`, baking the checkout path into `scripts/context.mjs`. `setup claude` prints the plugin/marketplace commands. The source checkout never rewrites itself.
