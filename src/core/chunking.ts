import { parse as parseYaml } from "yaml";
import type { ChunkDraft, ChunkerConfig } from "./types.js";

/** Cheap token estimate: ~4 characters per token, +- for EN/ES prose. Good enough for budgets. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export interface Frontmatter {
  data: Record<string, unknown>;
  body: string;
}

/**
 * Parse YAML frontmatter (OKF concepts and plain markdown notes alike).
 * Tolerant by design: invalid YAML or non-mapping frontmatter is treated as no frontmatter.
 */
export function parseFrontmatter(markdown: string): Frontmatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
  if (!match) return { data: {}, body: markdown };
  try {
    const parsed: unknown = parseYaml(match[1] ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { data: {}, body: markdown };
    }
    return { data: parsed as Record<string, unknown>, body: markdown.slice(match[0].length) };
  } catch {
    return { data: {}, body: markdown };
  }
}

/** Read a non-empty string (or number) scalar from frontmatter. */
export function frontmatterString(data: Record<string, unknown>, key: string): string | undefined {
  const value = data[key];
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  return undefined;
}

/** OKF bundle roots declare okf_version in their index.md frontmatter. */
export function okfVersion(markdown: string): string | undefined {
  return frontmatterString(parseFrontmatter(markdown).data, "okf_version");
}

/** An OKF concept is a non-reserved markdown file whose frontmatter has a non-empty type. */
export function isOkfConcept(markdown: string): boolean {
  return frontmatterString(parseFrontmatter(markdown).data, "type") !== undefined;
}

interface Section {
  title: string;
  text: string;
}

function splitSections(body: string): Section[] {
  const sections: Section[] = [];
  let current: Section = { title: "", text: "" };
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = inFence ? null : /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line);
    if (heading) {
      if (current.text.trim() || current.title) sections.push(current);
      current = { title: (heading[2] ?? "").trim(), text: "" };
    } else {
      current.text += `${line}\n`;
    }
  }
  if (current.text.trim() || current.title) sections.push(current);
  return sections;
}

export function chunkMarkdown(markdown: string, cfg: ChunkerConfig, fallbackTitle: string): ChunkDraft[] {
  const { data, body } = parseFrontmatter(markdown);
  const docTitle = frontmatterString(data, "title") ?? fallbackTitle;
  const sections = splitSections(body).filter((section) => section.text.trim().length > 0);
  const drafts: ChunkDraft[] = [];
  const maxChars = cfg.maxTokens * 4;
  const overlapChars = cfg.overlapTokens * 4;

  const push = (title: string, content: string): void => {
    const trimmed = content.trim();
    if (!trimmed) return;
    drafts.push({
      seq: drafts.length,
      title: title || docTitle,
      content: trimmed,
      tokens: estimateTokens(trimmed),
    });
  };

  const hardSplit = (text: string): string[] => {
    const pieces: string[] = [];
    const step = Math.max(1, maxChars - overlapChars);
    for (let start = 0; start < text.length; start += step) {
      const piece = text.slice(start, start + maxChars).trim();
      if (piece) pieces.push(piece);
      if (start + maxChars >= text.length) break;
    }
    return pieces;
  };

  for (const section of sections) {
    const title = section.title || docTitle;
    const text = section.text.trim();
    if (estimateTokens(text) <= cfg.maxTokens) {
      push(title, text);
      continue;
    }
    const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    let buffer = "";
    const flush = (): void => {
      if (buffer.trim()) push(title, buffer);
      buffer = "";
    };
    for (const paragraph of paragraphs) {
      const candidate = buffer ? `${buffer}\n\n${paragraph}` : paragraph;
      if (estimateTokens(candidate) <= cfg.maxTokens) {
        buffer = candidate;
        continue;
      }
      flush();
      if (estimateTokens(paragraph) <= cfg.maxTokens) {
        buffer = paragraph;
        continue;
      }
      for (const piece of hardSplit(paragraph)) push(title, piece);
    }
    flush();
  }

  if (drafts.length === 0 && body.trim()) push(docTitle, body);
  return drafts;
}
