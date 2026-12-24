---
type: Architecture Decision
title: ADR 0001 - Local-first context router
description: The context router owns only glue; a committed manifest declares sources and recipe, and the index is derived and disposable.
status: stable
tags: [architecture, retrieval, privacy]
generated: { by: "agent:context-without-pretext", at: "2026-12-22T00:00:00Z" }
---

# ADR 0001: Local-first context router

## Context

Coding agents need three kinds of context: the code in the repository, the documentation of the libraries they use, and whatever is on the web. Re-indexing everything into a new platform would duplicate tools that already exist and add a second source of truth. A pile of MCP servers without rules also makes the agent choose tools by guesswork.

## Decision

Keep one small MCP server, the context router, that owns only the glue:

- A committed manifest (`context.index.yaml`) declares every source, the embedding recipe and the retrieval settings.
- The index is derived and disposable: one local Turso database file under `.context/` that is never committed.
- Retrieval is hybrid: Tantivy BM25 over chunk titles and bodies, plus cosine similarity over local embeddings, fused with Reciprocal Rank Fusion (k = 60, weights 0.4 lexical and 0.6 vector). Vector hits below 0.2 cosine similarity are dropped.
- Structure stays in adapters: code graph queries are delegated to codebase-memory-mcp, library documentation to neuledge/context, web snapshots to Firecrawl Local.
- Two server profiles: `private` sees every source and may write notes; `public` only sees sources tagged `public` and has no write tools.

## Consequences

- Cloning the repository and starting the MCP server is enough to rebuild the index from the manifest. Nothing binary is committed.
- Changing the embedding model or dimensions invalidates the derived index and forces a rebuild from scratch.
- The core is plain TypeScript with injected ports, so storage, embeddings and transport can be replaced without touching retrieval logic.
