---
type: Reference
title: IDEA Y FUENTES graph
description: "How `context-without-pretext graph` turns the committed manifest and OKF memory into a self-contained interactive IDEA + SOURCES constellation, adapted from spatial-workspace's IdeaGraph (commit 423aa78)."
tags: [reference, graph, visualization, idea-graph, cli]
generated: { by: "agent:context-without-pretext", at: "2026-12-30T12:00:00Z" }
---

# IDEA Y FUENTES graph

`context-without-pretext graph` builds an offline, self-contained HTML diagram from the committed manifest and the markdown concepts it declares as `memory`. It does not need a synced index, an embedding model or network access.

```bash
context-without-pretext graph [--out FILE] [--json]
```

- Default output: `.context/graph.html` next to the manifest (derived, gitignored).
- `--out`: write the HTML anywhere (for example `diagram/idea-y-fuentes.html`).
- `--json`: print the graph payload (project, profile, stats, ideas, sources, links) instead of the one-line summary.
- `--profile public`: drop private sources and private concepts before rendering (and never serialize them into the HTML). `graph: false` in a concept's frontmatter hides it from the diagram.

## What is a node

| Family | Comes from | Badge / color |
| --- | --- | --- |
| **IDEA** | Memory concepts whose `type` is not a source-like type (`Source`, `Reference`, `Tool`, `Model`, `Dataset`, `Doc`). Notes, ADRs and ideas land here. | Type in uppercase, amber diamond |
| **SOURCE** | Source-like memory concepts (`type: Source` / `Reference`) plus non-memory manifest declarations: each `web` URL, each pinned `public_code` repo, each `code` root and each declared adapter. | Type/kind uppercase, cyan pearl |

A `memory` declaration itself is not drawn as a source: its concepts are the nodes.

## Links

Each idea may declare the sources it was built from in its frontmatter:

```yaml
---
type: Idea
title: Hook in the first 3 seconds
sources: [reels-instagram, https://example.com/reference, post-mortem]
---
```

References resolve against source node ids, concept slugs (file name without `.md`), titles, paths or URLs. Unresolved or duplicate references are ignored. The graph draws a line from the central crystal to every node and a dashed/highlighted edge for each idea → source link.

## Interaction

The page is a single HTML file with no CDN, fonts or external scripts: canvas 3D projection with a starfield, central amber octahedron crystal with halo, constellation lines, hover tooltip, drag-to-orbit with inertia, wheel zoom, detail panel (description, tags, excerpt, path/URL, metadata, related nodes), search, family filters, list view, recenter, keyboard `Esc`, `prefers-reduced-motion` and a responsive mobile layout. The visual language (amber idea crystal, cyan source pearls, `IDEA Y FUENTES (N)` pill, bottom grab pill, glass HUD) is adapted from the `IdeaGraph` component of [spatial-workspace](https://github.com/lucahttp/spatial-workspace) at commit `423aa780c6151de630904185c37f03315c0abac5` (`src/components/IdeaGraph.tsx` and `godot-spatial-workspace/scripts/workspace/idea_graph_3d.gd`).

## Privacy

`graph --profile public` only reads public `memory` sources and only serializes public manifest declarations. Tests in `tests/graph.test.ts` assert that private ideas, notes, sources and private manifest entries never appear in the public HTML.
