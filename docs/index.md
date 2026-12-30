---
okf_version: "0.3"
title: Context Without Pretext docs
description: Design decisions, reference material, comparisons and vocabulary for the project. Start with the README and come here for depth.
---

# Context Without Pretext docs

This directory is an Open Knowledge Format (OKF) bundle. Start with the [README](../README.md) if you are new here.

# Guide

* [Architecture](architecture.md) - Retrieval pipeline, sync and multi-client access, privacy model, repository layout and limits.
* [Reference](reference.md) - MCP tools, CLI, environment variables, manifest fields, source kinds, adapters and client config files.
* [Comparisons and evaluation](comparisons.md) - Prior art, embedding and reranker bake-offs, full-index eval and composition with other tools.
* [Glossary](glossary.md) - Definitions for manifest, derived index, source kinds, visibility, RRF and chunk keys.
* [IDEA Y FUENTES graph](idea-graph.md) - How `graph` turns the manifest and OKF memory into a self-contained interactive diagram.
* [MCP resources, skills extension and prompts](mcp-skills.md) - Resources, `io.modelcontextprotocol/skills`, `server/discover` shim and prompts.
* [Filesystem projection (mcpfs-inspired)](filesystem.md) - `fs`: cross-platform tools/resources/skills tree and local catalog search.
* [Code mode and context patterns](code-mode.md) - Anthropic code execution/Agent Skills/advanced tool use and OpenAI mcpfs vs this router.

# Decisions

* [ADR 0001: Local-first context router](adr/0001-local-first-context-without-pretext.md) - Why the router owns only glue, keeps a committed manifest and a derived index.

# Reference

* [OKF lifecycle and trust](okf-lifecycle.md) - How status, stale_after, superseded_by and verified drive search filters and health.
