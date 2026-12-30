# Working rules

Principles: question every requirement, remove what can be removed, simplify, keep the feedback loop short, automate the boring parts. Clear language, short words, active voice.

## Rules

1. The manifest is intent; `.context/index.db` is derived. Never commit DB files, caches or model weights.
2. `src/core/` must not import adapters, MCP, Turso or transformers. Depend on ports in `src/core/ports.ts`; wire concrete adapters in `src/compose.ts`.
3. No new dependency without deleting one or proving it is needed. Current runtime deps: Turso Database, MCP SDK, transformers.js, zod, yaml, tinyglobby, web-tree-sitter + @repomix/tree-sitter-wasms, picomatch.
4. Every change to the manifest schema updates `src/core/manifest.ts`, tests and `docs/reference.md` together (README only if user-facing).
5. Privacy is enforced three times: SQL visibility filter, core `profile` check, MCP tool surface. Keep the canary tests in `tests/privacy.test.ts` green.
6. Never send private notes, repo paths, source code or user data to Contributor or free models. Research briefs are public-only.
7. Before finishing: `npm test`, `npm run typecheck`, `npm run build`.
8. Small functions, explicit names, no clever abstractions. Delete dead code instead of commenting it out.
9. When you add a source kind, add an adapter port first, a fake for tests second, the real adapter last.
10. Measure before optimizing. The bottleneck is embedding, not TypeScript. Reach for native code only with numbers.
11. Memory markdown (`docs/`, `context/notes/`) follows OKF v0.3: non-reserved concepts need frontmatter with a non-empty `type`; `index.md` and `log.md` are reserved. Keep `tests/okf.test.ts` green; `context_remember` writes conformant concepts.
12. The derived index is disposable: any recipe change (embedding, dims, chunker signature, schema version) must invalidate it and rebuild. Never patch derived tables in place across schema versions.
13. New source kinds and retrieval stages need fake ports + integration tests before real adapters: privacy checks cover SQL, core, MCP surface, reranker input and adapters. Paths are always confined to the repo root via `realpath`.
14. `eval/questions.yaml` is the full 32-question set (docs + code); `eval/bakeoff.questions.yaml` is the memory-only 24-question set used by the bake-off. Keep both in sync when adding questions.
15. The skill lives once at `.claude/skills/context-without-pretext/` as a progressive-disclosure folder: lean `SKILL.md` (metadata + rules + index), `references/` (level 3 details) and `scripts/context.mjs` (portable CLI wrapper). Claude plugin (`skills` field), Copilot and OpenCode all read it; do not add mirror copies. `setup` copies the whole folder and rewrites `__CONTEXT_WITHOUT_PRETEXT_ROOT__`. `docs/architecture.md`, `docs/reference.md`, `docs/comparisons.md`, `docs/idea-graph.md`, `docs/mcp-skills.md`, `docs/filesystem.md` and `docs/code-mode.md` are OKF concepts: keep frontmatter and `docs/index.md` updated.
16. MCP additions stay additive and profile-safe: resources (`skill://...`, `context://manifest`, `context://health`), the MCP Skills extension (`skills/list`, `skills/get`, `resources/directory/read`, `io.modelcontextprotocol/skills`), prompts and the `server/discover` shim are registered on the SDK server; never serialize private notes/manifests in the public profile (tests guard this).
17. `fs` is derived output (`.context/fs/`, gitignored): generate only from manifest + skill + profile, refuse foreign output directories, bake paths into wrappers, and keep generated tool scripts invoking the CLI with the active profile.
18. Before finishing: `npm run typecheck`, `npm run build`, `npm test`, `npm run eval:offline`.
