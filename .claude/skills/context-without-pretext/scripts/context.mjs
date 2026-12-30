#!/usr/bin/env node
// Portable wrapper bundled with the context-without-pretext skill.
// It runs the repository CLI without requiring it on PATH. `setup` rewrites the
// baked root below with this checkout's absolute path.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const bakedRoot = "__CONTEXT_WITHOUT_PRETEXT_ROOT__";
const candidates = [];
if (process.env.CONTEXT_WITHOUT_PRETEXT_ROOT) {
  candidates.push(join(process.env.CONTEXT_WITHOUT_PRETEXT_ROOT, "scripts", "cli.mjs"));
}
if (!bakedRoot.startsWith("__")) {
  candidates.push(join(bakedRoot, "scripts", "cli.mjs"));
}
// When run from the source checkout: .claude/skills/context-without-pretext/scripts -> repo root.
candidates.push(resolve(here, "..", "..", "..", "..", "scripts", "cli.mjs"));

const cli = candidates.find((candidate) => existsSync(candidate));
if (!cli) {
  console.error("context-without-pretext CLI not found. Re-run `context-without-pretext setup <client>` or set CONTEXT_WITHOUT_PRETEXT_ROOT.");
  process.exit(1);
}
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit" });
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 0);
