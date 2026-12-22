import { describe, expect, it } from "vitest";
import {
  chunkMarkdown,
  estimateTokens,
  frontmatterString,
  isOkfConcept,
  okfVersion,
  parseFrontmatter,
} from "../src/core/chunking.js";

const CFG = { maxTokens: 60, overlapTokens: 10 };

describe("parseFrontmatter", () => {
  it("extracts YAML frontmatter data and body", () => {
    const parsed = parseFrontmatter(
      '---\ntitle: "Hello world"\ntags: [a, b]\ngenerated: { by: "agent:x", at: "2026-12-22T00:00:00Z" }\n---\n\n# Body\n',
    );
    expect(parsed.data.title).toBe("Hello world");
    expect(parsed.data.tags).toEqual(["a", "b"]);
    expect((parsed.data.generated as { by: string }).by).toBe("agent:x");
    expect(parsed.body.trim()).toBe("# Body");
  });

  it("keeps documents without frontmatter intact", () => {
    expect(parseFrontmatter("# Title\n\ntext").body).toBe("# Title\n\ntext");
  });

  it("treats invalid or non-mapping frontmatter as no frontmatter", () => {
    const broken = "---\ntitle: [unclosed\n---\n\nBody\n";
    expect(parseFrontmatter(broken).data).toEqual({});
    expect(parseFrontmatter(broken).body).toBe(broken);
    const list = "---\n- a\n- b\n---\n\nBody\n";
    expect(parseFrontmatter(list).data).toEqual({});
  });
});

describe("OKF helpers", () => {
  it("reads okf_version and concept type from frontmatter", () => {
    const index = '---\nokf_version: "0.3"\ntitle: Docs\n---\n\n# Docs\n';
    expect(okfVersion(index)).toBe("0.3");
    expect(isOkfConcept(index)).toBe(false);
    expect(isOkfConcept('---\ntype: Note\ntitle: X\n---\n\nBody\n')).toBe(true);
    expect(frontmatterString({ title: 42 }, "title")).toBe("42");
    expect(frontmatterString({ title: "   " }, "title")).toBeUndefined();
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
