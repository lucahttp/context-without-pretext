---
type: Reference
title: Code mode and the Anthropic/OpenAI context patterns
description: "Where context-without-pretext sits relative to Anthropic's code execution with MCP (Nov 2025), Agent Skills progressive disclosure (Oct 2025), advanced tool use (Nov 2025) and OpenAI mcpfs (Dec 2026), and how its CLI JSON mode covers the code-mode workflow."
tags: [reference, code-mode, anthropic, mcpfs, skills, token-budget]
generated: { by: "agent:context-without-pretext", at: "2026-12-30T16:00:00Z" }
---

# Code mode and the Anthropic/OpenAI context patterns

## The patterns

- **Anthropic — Code execution with MCP** (Nov 4, 2025, `anthropic.com/research/code-execution-with-mcp`): expose MCP servers as source files (`./servers/<server>/<tool>.ts`), let the agent read only the tools it needs (progressive disclosure, or a `search_tools` tool with detail levels) and execute code that filters results before they reach the model. Vendor example: 150,000 → 2,000 tokens (98.7%). Requires a sandbox for generated code.
- **Anthropic — Agent Skills** (Oct 16, 2025; open standard Dec 18, 2025): folders with `SKILL.md` (level 1 `name`+`description`, level 2 body) plus optional `references/`, `scripts/`, assets loaded on demand (level 3).
- **Anthropic — Advanced tool use** (Nov 24, 2025): Tool Search Tool (`defer_loading`, regex/BM25/custom search), Programmatic Tool Calling (`code_execution`, `allowed_callers`) and Tool Use Examples. Best when tool definitions exceed ~10K tokens or 10+ tools exist.
- **MCP Skills extension** (SEP-2640, merged Sep 13, 2026, beta over base revision `2026-07-28`): serves Agent Skills over the Resources primitive (`skills/list`, `skills/get`, `resources/read`, optional `resources/directory/read`). Implemented here — see [MCP resources, skills extension and prompts](mcp-skills.md).
- **OpenAI mcpfs** (repo created Dec 1, 2026, Apache-2.0, developer demo): mounts MCP servers as a read-only Linux filesystem (FUSE or virtio-fs); tools become executable scripts with `--help`, resources/skills become files, `search` queries the local catalog. Not production ready, Linux only. See [Filesystem projection](filesystem.md).

## Where context-without-pretext fits

It does not implement a sandbox or FUSE, and does not need them for its own surface:

1. **Tiny tool surface instead of tool search.** Core MCP surface is 4 tools (`context_search`, `context_health`, `context_sync`, `context_remember`); `tools/list` is ~2.4 KB of JSON (~600 tokens). Anthropic's Tool Search Tool targets 55K–134K tokens of tool definitions; with 4 tools the search step adds latency without meaningful savings. Optional adapters add at most 2 tools.
2. **Server-side result budgeting instead of code execution.** `context_search` chunks and trims results to `budget_tokens` (default 2,000, max 20,000), keeps at most 2 chunks per `path#title`, and returns citations — the data never enters context beyond the budget. This captures much of the intermediate-result filtering benefit without running model-generated code.
3. **CLI JSON parity for scripted workflows.** Every operation is callable as a command with `--json`: an agent with a shell can write loops, filters and aggregations itself (code mode without a bundled sandbox):

```bash
context-without-pretext search "hook 3 seconds" --json --limit 5
context-without-pretext health --json
context-without-pretext graph --json > graph.json
context-without-pretext fs --out .context/fs
node .context/fs/tools/context_search.mjs --query "manifest" --limit 2
```

4. **Progressive disclosure in two layers.** Skill: level 1 metadata (short frontmatter, ~100 tokens) + lean `SKILL.md` index (~2 KB) + `references/` and `scripts/` read only when needed, plus MCP-served `skill://` resources. Project knowledge: `context_search` finds chunks first; docs/notes are never pasted wholesale.
5. **mcpfs-compatible by construction.** It is a standard stdio MCP server, so `mcpfs` can mount it as `tools/context_search` etc.; its skill/resources are exposed over MCP and in the `fs` tree.

## When to add heavier machinery

- More than ~10 tools or multiple federated servers exposed directly to the model → rely on the host's Tool Search Tool / deferred tool loading or a code-mode gateway.
- Remote/shared use → add MCP Streamable HTTP and OAuth (currently stdio only).
- Generated-code execution → use the host's sandbox (Claude code execution, Codex shell, etc.); the JSON CLI is designed to be called there without custom SDKs.
