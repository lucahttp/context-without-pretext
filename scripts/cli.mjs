#!/usr/bin/env node
// CLI entrypoint used by the skill and humans. Builds on first run, then runs dist/cli/index.js.
try {
  const { ensureBuilt } = await import("./ensure-build.mjs");
  await ensureBuilt();
  await import("../dist/cli/index.js");
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`[context-without-pretext] failed to run CLI: ${message}\n`);
  process.exit(1);
}
