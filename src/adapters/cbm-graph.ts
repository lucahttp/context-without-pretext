import type { CodeGraphAdapter } from "../core/ports.js";
import type { TraceDirection } from "../core/types.js";
import { defaultBin, parseJsonOutput, runCli } from "./run-cli.js";

export interface CodebaseMemoryAdapterOptions {
  bin?: string;
  timeoutMs?: number;
}

/**
 * Query-time code graph adapter: delegates to the codebase-memory-mcp CLI.
 * The graph itself is built and owned by CBM; this adapter only runs trace_path.
 */
export class CodebaseMemoryCliAdapter implements CodeGraphAdapter {
  readonly name = "codebase-memory-mcp";

  constructor(private readonly options: CodebaseMemoryAdapterOptions = {}) {}

  async trace(input: {
    project: string;
    symbol: string;
    direction: TraceDirection;
    depth: number;
  }): Promise<unknown> {
    const bin = defaultBin(
      "CBM_BIN",
      "codebase-memory-mcp",
      ["codebase-memory-mcp", "bin.js"],
      this.options.bin,
    );
    const args = [
      "cli",
      "--quiet",
      "trace_path",
      "--project",
      input.project,
      "--function-name",
      input.symbol,
      "--direction",
      input.direction,
      "--depth",
      String(input.depth),
      "--format",
      "json",
    ];
    const { stdout } = await runCli(bin, args, { timeoutMs: this.options.timeoutMs ?? 30_000 });
    return parseJsonOutput(stdout);
  }
}
