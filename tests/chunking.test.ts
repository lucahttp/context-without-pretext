import { describe, expect, it } from "vitest";
import { chunkMarkdown, estimateTokens, parseFrontmatter } from "../src/core/chunking.js";

const CFG = { maxTokens: 60, overlapTokens: 10 };

describe("parseFrontmatter", () => {
  it("extracts title and body", () => {
    const parsed = parseFrontmatter('---\ntitle: "Hello world"\ntags: [a]\n---\n\n# Body\n');
    expect(parsed.title).toBe("Hello world");
    expect(parsed.body.trim()).toBe("# Body");
  });

  it("keeps documents without frontmatter intact", () => {
    expect(parseFrontmatter("# Title\n\ntext").body).toBe("# Title\n\ntext");
  });
});

describe("chunkMarkdown", () => {
  it("splits by headings and uses the frontmatter title as fallback", () => {
    const chunks = chunkMarkdown(
      "---\ntitle: Doc title\n---\n\nIntro text.\n\n# First\n\nAlpha content.\n\n## Second\n\nBeta content.\n",
      CFG,
      "fallback.md",
    );
    expect(chunks.map((c) => c.title)).toEqual(["Doc title", "First", "Second"]);
    expect(chunks.map((c) => c.content)).toEqual(["Intro text.", "Alpha content.", "Beta content."]);
    expect(chunks.map((c) => c.seq)).toEqual([0, 1, 2]);
  });

  it("does not split headings inside fenced code blocks", () => {
    const md = "# Real\n\n```md\n# not a heading\nbody\n```\n\nAfter fence.\n";
    const chunks = chunkMarkdown(md, CFG, "x.md");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.title).toBe("Real");
    expect(chunks[0]?.content).toContain("# not a heading");
  });

  it("splits oversized sections and respects the token ceiling", () => {
    const paragraph = "word ".repeat(80).trim();
    const md = `# Big\n\n${Array.from({ length: 6 }, () => paragraph).join("\n\n")}\n`;
    const chunks = chunkMarkdown(md, CFG, "big.md");
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.tokens).toBeLessThanOrEqual(CFG.maxTokens);
      expect(chunk.tokens).toBe(estimateTokens(chunk.content));
    }
    expect(chunks.every((c) => c.title === "Big")).toBe(true);
  });

  it("hard-splits a single oversized paragraph with overlap", () => {
    const md = "# Mono\n\n" + "abcdefghij".repeat(100) + "\n";
    const chunks = chunkMarkdown(md, CFG, "mono.md");
    expect(chunks.length).toBeGreaterThan(2);
    const maxChars = CFG.maxTokens * 4;
    for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(maxChars);
    // Consecutive chunks overlap by overlapTokens * 4 characters.
    const overlap = CFG.overlapTokens * 4;
    expect(chunks[0]!.content.slice(-overlap)).toBe(chunks[1]!.content.slice(0, overlap));
  });

  it("returns no chunks for empty input and falls back for heading-less text", () => {
    expect(chunkMarkdown("   \n", CFG, "empty.md")).toEqual([]);
    const chunks = chunkMarkdown("Just a plain paragraph.", CFG, "plain.md");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.title).toBe("plain.md");
  });
});
