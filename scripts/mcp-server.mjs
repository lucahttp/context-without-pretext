#!/usr/bin/env node
// MCP entrypoint used by the plugin and client configs. Builds on first run, then starts stdio MCP.
try {
  const { ensureBuilt } = await import("./ensure-build.mjs");
  await ensureBuilt();
  await import("../dist/mcp/server.js");
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`[context-without-pretext] failed to start MCP server: ${message}\n`);
  process.exit(1);
}
