import type { LibraryDocsAdapter } from "../core/ports.js";
import { errorMessage, type DocsHit } from "../core/types.js";
import { defaultBin, parseJsonOutput, runCli } from "./run-cli.js";

export interface NeuledgeContextAdapterOptions {
  bin?: string;
  timeoutMs?: number;
  /** Directory used as HOME/USERPROFILE for the child process (isolates ~/.context packages). */
  home?: string;
}

interface RawDocsAnswer {
  library?: unknown;
  version?: unknown;
  results?: unknown;
}

/**
 * Query-time library docs adapter: delegates to the neuledge/context CLI (`context query`).
 * Packages are installed with `context install npm/<library>`; this adapter never installs.
 */
export class NeuledgeContextCliAdapter implements LibraryDocsAdapter {
  readonly name = "neuledge-context";

  constructor(private readonly options: NeuledgeContextAdapterOptions = {}) {}

  async query(input: {
    library: string;
    topic: string;
    version?: string;
  }): Promise<{ library: string; version?: string; results: DocsHit[] }> {
    const bin = defaultBin(
      "NEULEDGE_CONTEXT_BIN",
      "context",
      ["@neuledge", "context", "dist", "cli.js"],
      this.options.bin,
    );
    const library = input.version ? `${input.library}@${input.version}` : input.library;
    const env: Record<string, string | undefined> = {};
    if (this.options.home) {
      env.USERPROFILE = this.options.home;
      env.HOME = this.options.home;
    }
    let stdout: string;
    try {
      ({ stdout } = await runCli(bin, ["query", library, input.topic], {
        timeoutMs: this.options.timeoutMs ?? 30_000,
        env,
      }));
    } catch (err) {
      const message = errorMessage(err);
      if (/no packages installed|not installed/i.test(message)) {
        throw new Error(
          `${message}. Install docs with \`context install npm/${input.library}\` (or remove the library_docs source from context.index.yaml)`,
        );
      }
      throw err;
    }
    const raw = parseJsonOutput(stdout) as RawDocsAnswer;
    const items = Array.isArray(raw.results) ? raw.results : [];
    const results: DocsHit[] = items
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      .map((item) => ({
        title: String(item.title ?? ""),
        content: String(item.content ?? ""),
        ...(typeof item.source === "string" && item.source ? { source: item.source } : {}),
      }));
    return {
      library: typeof raw.library === "string" && raw.library ? raw.library : library,
      ...(typeof raw.version === "string" && raw.version ? { version: raw.version } : {}),
      results,
    };
  }
}
