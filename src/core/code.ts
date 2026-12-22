import { estimateTokens } from "./chunking.js";
import type { ChunkDraft, ChunkerConfig } from "./types.js";

/** Directories never indexed for code or public-code sources. */
export const CODE_IGNORE = [
  "**/node_modules/**",
  "**/.git/**",
  "**/.context/**",
  "**/.cache/**",
  "**/dist/**",
];

const EXT_LANGUAGE: Record<string, string> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".rb": "ruby",
  ".java": "java",
  ".c": "c",
  ".h": "c",
  ".cc": "cpp",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".hh": "cpp",
  ".cs": "c_sharp",
  ".php": "php",
  ".kt": "kotlin",
  ".kts": "kotlin",
  ".lua": "lua",
  ".swift": "swift",
  ".ex": "elixir",
  ".exs": "elixir",
  ".dart": "dart",
  ".css": "css",
  ".vue": "vue",
  ".sol": "solidity",
};

export function languageForPath(path: string): string | undefined {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return undefined;
  return EXT_LANGUAGE[path.slice(dot).toLowerCase()];
}

export function isMarkdownPath(path: string): boolean {
  return /\.(md|mdx|markdown)$/i.test(path);
}

/**
 * Language-agnostic fallback chunker: packs lines up to the token ceiling and
 * hard-splits oversized lines with overlap. Used when no grammar handles a file,
 * when a parse has errors, or when a source has no recognisable top-level symbols.
 */
export function chunkPlainText(text: string, cfg: ChunkerConfig, title: string): ChunkDraft[] {
  const source = text.replace(/\r\n/g, "\n").trim();
  if (!source) return [];
  const drafts: ChunkDraft[] = [];
  const maxChars = cfg.maxTokens * 4;
  const overlap = Math.min(cfg.overlapTokens * 4, Math.max(0, maxChars - 1));
  const push = (content: string): void => {
    const trimmed = content.trim();
    if (!trimmed) return;
    drafts.push({ seq: drafts.length, title, content: trimmed, tokens: estimateTokens(trimmed) });
  };
  let buffer = "";
  const flush = (): void => {
    if (buffer.trim()) push(buffer);
    buffer = "";
  };
  for (const line of source.split("\n")) {
    const candidate = buffer ? `${buffer}\n${line}` : line;
    if (estimateTokens(candidate) <= cfg.maxTokens) {
      buffer = candidate;
      continue;
    }
    flush();
    if (estimateTokens(line) <= cfg.maxTokens) {
      buffer = line;
      continue;
    }
    const step = Math.max(1, maxChars - overlap);
    for (let start = 0; start < line.length; start += step) {
      push(line.slice(start, start + maxChars));
      if (start + maxChars >= line.length) break;
    }
  }
  flush();
  return drafts;
}
