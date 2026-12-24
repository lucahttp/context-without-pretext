---
type: Reference
title: Comparisons and evaluation
description: "Prior-art comparison, embedding and reranker bake-offs, full-index eval and composition with other tools."
tags: [reference, evaluation, comparisons]
generated: { by: "agent:context-without-pretext", at: "2026-12-23T00:00:00Z" }
---

# Comparisons and evaluation

Two kinds of comparison: **prior art** (desk research over public sources, December 2026 — not a head-to-head benchmark) and **measured bake-offs** run in this repository. Everything measured is reproducible with `npm run bakeoff` and `npm run eval`.

## Prior art: who solves the same problem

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

### What we took from the research

- *Combine, don't rebuild.* The heavy parts stay in tools that already do them: `codebase-memory-mcp` for the code graph and traces, `neuledge/context` for versioned library docs, Firecrawl Local for web snapshots, GitHub raw API for pinned public code, tree-sitter WASM for symbol chunks, Turso Database for one-file BM25 + vectors.
- *Web is a cache, not a source of truth.* TTL, pending failures, last good copy kept, citation required.
- *Rerank and freshness from day one.* The full manifest enables cross-encoder rerank; OKF `status`, `stale_after`, `superseded_by` and trust tiers are surfaced on hits and in `health`.
- *Reproducible evaluation.* A committed 32-question set with gold paths/titles, a 24-question memory-only bake-off set, and the results JSON in the repo.
- *Thin router in TypeScript.* Fewer connectors than Khoj/Onyx, no UI, no server: one stdio MCP server and one CLI. That is the deliberate trade-off.

### Deviations from the initial state-of-the-art recommendation

- The research suggested BGE-M3 or Qwen3-Embedding-0.6B by MTEB rank; our own bilingual bake-off put `embeddinggemma-2` first on hit@5 and MRR, so it is the full-manifest default, and the light multilingual MiniLM is the starter default.
- The research warned that a binary public/private profile is weaker than per-query ACLs. That is still true: visibility is per source and per chunk, but the profile is chosen when the server starts (`CONTEXT_PROFILE`), not per query. A public server literally has no private rows to read and no write tools; use two server entries if you need both surfaces in one session.
- Instead of inventing a new knowledge format, memory markdown follows OKF v0.3 so humans and other tools can read the same files.

## Embedding bake-off (measured)

`npm run bakeoff` indexes `docs/` + `context/notes/` once per candidate with the same chunker, RRF settings and 24 memory questions (10 English, 14 Spanish: 12 from the SubQ intern plus 4 OKF lifecycle questions), then reports hit@5 and MRR. Results live in [eval/bakeoff-results.json](../eval/bakeoff-results.json); configure candidates in [eval/bakeoff.yaml](../eval/bakeoff.yaml). Timings are warm-cache, ~24 questions, excluding download.

| Candidate | Model | Dims | q8 size | License | hit@5 | MRR | EN | ES | s |
| :--- | :--- | ---: | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| minilm-l6-en | Xenova/all-MiniLM-L6-v2 | 384 | ~23 MB | Apache-2.0 | 75.0% | 0.569 | 10/10 | 8/14 | 0.7 |
| multilingual-minilm | Xenova/paraphrase-multilingual-MiniLM-L12-v2 | 384 | ~118 MB | Apache-2.0 | 100.0% | 0.729 | 10/10 | 14/14 | 1.0 |
| bge-m3 | Xenova/bge-m3 | 1024 | ~568 MB | MIT | 100.0% | 0.750 | 10/10 | 14/14 | 2.5 |
| **embeddinggemma-2** | onnx-community/embeddinggemma-2-ONNX | 768 | ~314 MB (text) | Apache-2.0 | **100.0%** | **0.802** | 10/10 | 14/14 | 7.7 |
| qwen3-embedding-0.6b | onnx-community/Qwen3-Embedding-0.6B-ONNX | 1024 | ~614 MB | Apache-2.0 | 100.0% | 0.783 | 10/10 | 14/14 | 3.3 |
| f2llm-v2-0.6b | onnx-community/F2LLM-v2-0.6B-ONNX | 1024 | ~598 MB | Apache-2.0 | 100.0% | 0.703 | 10/10 | 14/14 | 4.2 |

Reading: the English-only MiniLM baseline misses 6 of 14 Spanish questions; every multilingual candidate solves the set. `embeddinggemma-2` has the best MRR and is the default in `context.index.yaml` (768 dims, prefixes `task: search result | query: ` and `title: none | text: `). The lighter choice is `paraphrase-multilingual-MiniLM-L12-v2` (~118 MB), which is what the starter manifest uses. These are 24 questions: re-run the bake-off with your own set before switching. License and size notes come from the model repos in December 2026.

## Reranker candidates (researched)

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

## Full-index eval (measured, docs + cached web + code + rerank)

`npm run eval` runs 32 questions (14 English, 18 Spanish; 20 `auto`, 8 scoped to `code`, 4 scoped to `memory` for OKF lifecycle; includes 12 code/OKF queries `c-01`..`c-12`) against the default index (`embeddinggemma-2`, tree-sitter code source included, cached web pages):

| Configuration | hit@5 | MRR | EN | ES |
| :--- | ---: | ---: | ---: | ---: |
| RRF only (rerank block removed) | 28/32 (87.5%) | 0.771 | 13/14 | 15/18 |
| + `bge-reranker-v2-m3` q8, topN 20 (default) | **32/32 (100.0%)** | **0.851** | 14/14 (MRR 0.871) | 18/18 (MRR 0.835) |
| + `bge-reranker-v2-m3` q8, topN 10 | 31/32 (96.9%) | 0.844 | 14/14 | 17/18 |

Reranking is CPU-bound: on the development machine a 32-question eval takes ~198 s with topN 20 (~6 s/query including one model load) versus ~88 s with topN 10 (~2.7 s/query); RRF-only is instant. Lower `topN` or delete `index.rerank` when latency matters.

**Evaluation sets.** `eval/questions.yaml` is the full 32-question set; `eval/bakeoff.questions.yaml` is the memory-only 24-question set used by the bake-off. Keep both in sync when adding questions (`AGENTS.md` rule 14).

What is **not** measured here: pass@k on generated answers, nDCG@10, p95 latency, cross-project generalisation, or a head-to-head benchmark against the prior-art projects above. Privacy is checked with canary tests ([tests/privacy.test.ts](../tests/privacy.test.ts) verifies that private markers never appear in SQL results, core search, MCP public surface, reranker input or public adapters), not as a measured leak rate.

## Composition: what this router uses and what it delegates to

| Need | Who provides it | How this router uses it |
| :--- | :--- | :--- |
| One-file index (BM25 + vectors) | Turso Database (`@tursodatabase/database`) | Derived `.context/index.db`; rebuilt from the manifest; never committed. |
| Local embeddings and rerank | transformers.js (`@huggingface/transformers`) + ONNX models | Lazy-loaded, cached on disk; no API calls, no data sent to model providers. |
| Symbol chunks | web-tree-sitter + `@repomix/tree-sitter-wasms` | Top-level symbols for 20 languages, plain fallback. |
| Code graph and traces | `codebase-memory-mcp` | Query-time adapter (`context_trace`); graph stays owned by CBM. |
| Versioned library docs | `neuledge/context` | Query-time adapter (`context_docs`); allow-list from the manifest. |
| Web pages | Firecrawl Local | TTL cache of markdown snapshots with pending-failure handling. |
| Pinned public code | GitHub REST tree API + `raw.githubusercontent.com` | Read-only fetch at a pinned tag or SHA; no clone, no execution. |
| Knowledge format | OKF v0.3 | Concepts, reserved `index.md`/`log.md`, status, staleness, trust tiers. |
