---
type: Reference
title: Glossary
description: "Shared vocabulary for the context router: manifest, derived index, source kinds, visibility profiles, RRF and chunks."
tags: [reference, vocabulary]
generated: { by: "agent:context-without-pretext", at: "2026-12-22T00:00:00Z" }
---

# Glossary

## Manifest

The committed file `context.index.yaml`. It declares sources, visibility, chunking, embedding recipe and fusion weights. It describes intent, not index state.

## Derived index

The local Turso database in `.context/index.db`. It stores chunks, FTS rows and embeddings. It can be deleted at any time and rebuilt with `context-without-pretext sync`.

## Source kinds

- `memory`: markdown files inside the repository (docs, ADRs, notes).
- `web`: pages fetched with Firecrawl Local and cached with a TTL.
- `library_docs`, `public_code`, `code_graph`: adapter sources, delegated to external tools in this version.

## Visibility and profiles

Every source has `visibility: private` or `visibility: public`. The `public` profile filters at SQL level, hides private sources from health output, and never registers write tools.

## Hybrid search and RRF

BM25 lexical scores and vector similarity are computed separately, ranked, and fused with Reciprocal Rank Fusion: score = weight / (k + rank). Defaults are k = 60, 0.4 lexical weight and 0.6 vector weight.

## Chunk

A markdown section, or a slice of an oversized section, with a title, body and token estimate. Chunk keys use the form `sourceId:path#seq` and stay stable across syncs as long as the file path and section order do not change.
