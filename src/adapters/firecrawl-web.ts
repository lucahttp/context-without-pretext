import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { WebFetcher } from "../core/ports.js";

const execFileAsync = promisify(execFile);

/**
 * Web fetcher backed by the Firecrawl Local binary (Rust, AGPL-3.0).
 * Cloud hand-off is disabled on purpose: FIRECRAWL_CLOUD=off.
 * The binary is never required for sync to succeed; missing/failed fetches are reported as pending.
 */
export class FirecrawlLocalFetcher implements WebFetcher {
  readonly name = "firecrawl-local";

  constructor(
    private readonly bin: string = process.env.FIRECRAWL_LOCAL_BIN || "firecrawl-local",
    private readonly timeoutMs = 60_000,
  ) {}

  async fetchMarkdown(url: string): Promise<{ markdown: string }> {
    try {
      const { stdout } = await execFileAsync(this.bin, ["scrape", url, "--markdown"], {
        timeout: this.timeoutMs,
        maxBuffer: 20 * 1024 * 1024,
        env: { ...process.env, FIRECRAWL_CLOUD: "off" },
        windowsHide: true,
      });
      const markdown = stdout.trim();
      if (!markdown) throw new Error("empty output");
      return { markdown };
    } catch (err) {
      const error = err as { code?: string | number; stderr?: string; message?: string };
      if (error.code === "ENOENT") {
        throw new Error(
          "firecrawl-local binary not found (install it or set FIRECRAWL_LOCAL_BIN); source left pending",
        );
      }
      const detail = String(error.stderr || error.message || err).trim().slice(0, 300);
      throw new Error(`firecrawl-local failed for ${url}: ${detail}`);
    }
  }
}
