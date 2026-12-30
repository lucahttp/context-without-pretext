---
type: Reference
title: MCP resources, skills extension and prompts
description: "How context-without-pretext serves its Agent Skill over the MCP Resources primitive (io.modelcontextprotocol/skills), exposes context resources, and registers prompts; includes protocol revision compatibility notes."
tags: [reference, mcp, resources, skills, prompts, extension]
generated: { by: "agent:context-without-pretext", at: "2026-12-30T16:00:00Z" }
---

# MCP resources, skills extension and prompts

The server is still a stdio MCP server, but besides tools it now exposes **resources**, the **MCP Skills extension** and **prompts**.

## Resources

| URI | Source | Notes |
| --- | --- | --- |
| `skill://context-without-pretext/SKILL.md` | `.claude/skills/context-without-pretext/SKILL.md` | Skill entry point (Agent Skills format). |
| `skill://context-without-pretext/references/*.md` | skill `references/` (`tools.md`, `manifest.md`, `cli.md`, `troubleshooting.md`) | Progressive-disclosure level 3; read on demand. |
| `skill://context-without-pretext/scripts/context.mjs` | skill `scripts/` | Portable CLI wrapper with checkout path baked in. |
| `context://manifest` | `context.index.yaml` | Private profile: raw committed YAML. Public profile: sources filtered to `visibility: public`. |
| `context://health` | `context_health` JSON | Same snapshot and profile filtering as the tool. |

All of them are listed by standard `resources/list` and read with `resources/read` (SDK protocol `2025-11-25` compatible).

## MCP Skills extension (`io.modelcontextprotocol/skills`)

The server implements the extension over the Resources primitive, following SEP-2640 / `specification/beta/skills.mdx` (base revision `2026-07-28`):

- `skills/list` → `{ resultType: "complete", skills: [Skill], ttlMs: 300000, cacheScope: "public" }`.
- `skills/get` (`params.uri`) → `{ resultType: "complete", skill, ttlMs, cacheScope }`; unknown URI → `-32602`.
- `resources/directory/read` (`params.uri`) → direct children of a skill directory (`inode/directory` for subdirs); unknown/non-dir → `-32602`.
- Each `Skill` entry carries the verbatim SKILL.md frontmatter, the `skill://...` URI, and a complete `resources` manifest with `sha256:<hex>` digests and byte `size`; limits are well under 512 files / 16 MiB.
- The extension advertises `directoryRead: true` under `capabilities.extensions["io.modelcontextprotocol/skills"]` and, for older SDK consumers, also under `capabilities.experimental`.

### Protocol revision note

`@modelcontextprotocol/sdk` 1.32.3 negotiates up to protocol **`2025-11-25`** and has no native `server/discover` or skills helper. To stay forward-compatible:

- standard `initialize` still answers with the negotiated `2025-11-25` plus `extensions`/`experimental` capability fields;
- a `server/discover` handler answers `protocolVersion: "2026-07-28"` with live capabilities, serverInfo and instructions for clients that probe the newer revision;
- `skills/list`, `skills/get` and `resources/directory/read` are registered as additive JSON-RPC methods.

Hosts on older revisions simply use `resources/list` + `resources/read` on the `skill://` URIs. OpenAI `mcpfs` (prototype) lists `skill://` resources and consumes the extension where available.

## Prompts

| Prompt | Argument | Purpose |
| --- | --- | --- |
| `context_brief` | `topic` | Guide: health → search with modest budget → cited brief with gaps. |
| `remember_decision` | `decision` | Guide: `context_remember` with short title, rationale, 1-5 tags; never secrets. |

## Skill folder (progressive disclosure)

```
.claude/skills/context-without-pretext/
  SKILL.md                  # level 1 metadata + level 2 short rules/index (~2 KB)
  references/               # level 3: tools.md, manifest.md, cli.md, troubleshooting.md
  scripts/context.mjs       # portable wrapper; setup bakes the checkout path
```

`setup` copies the whole folder and rewrites `__CONTEXT_WITHOUT_PRETEXT_ROOT__` / `${CLAUDE_PLUGIN_ROOT}` in every text file. The single-skill guard in `tests/distribution.test.ts` now checks the folder layout and budgets.
