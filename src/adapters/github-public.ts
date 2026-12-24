import picomatch from "picomatch";
import type { PublicRepoFetcher } from "../core/ports.js";

export interface GitHubRawFetcherOptions {
  /** Optional token for higher GitHub API rate limits (defaults to GITHUB_TOKEN). */
  token?: string;
  timeoutMs?: number;
  apiBase?: string;
  rawBase?: string;
}

/**
 * Fetches pinned public repository files from GitHub: tree listing through the REST API
 * and file contents from raw.githubusercontent.com. Read-only; no clone, no code execution.
 */
export class GitHubRawFetcher implements PublicRepoFetcher {
  readonly name = "github-raw";

  constructor(private readonly options: GitHubRawFetcherOptions = {}) {}

  private apiHeaders(): Record<string, string> {
    const token = this.options.token ?? process.env.GITHUB_TOKEN;
    return {
      "User-Agent": "context-without-pretext",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  async listFiles(repo: string, ref: string, patterns: string[]): Promise<string[]> {
    const apiBase = (this.options.apiBase ?? "https://api.github.com").replace(/\/$/, "");
    const response = await fetch(`${apiBase}/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, {
      headers: this.apiHeaders(),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
    });
    if (!response.ok) {
      const hint = response.status === 403 || response.status === 429 ? " (rate limited? set GITHUB_TOKEN)" : "";
      throw new Error(`GitHub tree request failed for ${repo}@${ref}: HTTP ${response.status}${hint}`);
    }
    const body = (await response.json()) as { tree?: Array<{ path?: string; type?: string }>; truncated?: boolean };
    if (body.truncated) {
      throw new Error(`GitHub tree for ${repo}@${ref} is truncated; use narrower paths or a smaller repository`);
    }
    const matches = picomatch(patterns, { dot: true });
    const files = (body.tree ?? [])
      .filter((entry) => entry.type === "blob" && typeof entry.path === "string" && matches(entry.path))
      .map((entry) => entry.path as string);
    return [...new Set(files)].sort();
  }

  async fetchFile(repo: string, ref: string, path: string): Promise<string> {
    const rawBase = (this.options.rawBase ?? "https://raw.githubusercontent.com").replace(/\/$/, "");
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const response = await fetch(`${rawBase}/${repo}/${encodeURIComponent(ref)}/${encodedPath}`, {
      headers: { "User-Agent": "context-without-pretext" },
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
    });
    if (!response.ok) throw new Error(`GitHub raw fetch failed for ${repo}@${ref}:${path}: HTTP ${response.status}`);
    return await response.text();
  }
}
