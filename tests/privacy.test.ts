import { describe, expect, it } from "vitest";
import { createTestProject } from "./helpers.js";

const CANARY = "ZEBRA-CANARY-9137";

describe("public profile privacy", () => {
  it("never returns private chunks through search, health or declared sources", async () => {
    const project = await createTestProject();
    const owner = await project.open("private");
    await owner.sync();
    await owner.close();

    const publicRouter = await project.open("public");
    const canary = await publicRouter.search({ query: "zebra canary 9137" });
    expect(canary.hits).toEqual([]);

    const common = await publicRouter.search({
      query: "firecrawl localhost markdown telemetry free",
      limit: 25,
      budgetTokens: 100_000,
    });
    expect(common.hits.length).toBeGreaterThan(0);
    expect(common.hits.every((hit) => hit.visibility === "public" && hit.kind === "web")).toBe(true);
    expect(JSON.stringify(common)).not.toContain(CANARY);

    const health = await publicRouter.health();
    expect(Object.keys(health.counts.byVisibility)).toEqual(["public"]);
    expect(health.files.every((file) => file.visibility === "public")).toBe(true);
    expect(health.declared.map((source) => source.id)).toEqual(["libs", "web"]);
    expect(health.declared.map((source) => [source.id, source.wired])).toEqual([
      ["libs", true],
      ["web", undefined],
    ]);
    expect(JSON.stringify(health)).not.toContain("context/notes/canary.md");

    await expect(publicRouter.remember({ title: "x", content: "y" })).rejects.toThrow(
      /disabled in the public profile/,
    );
    await publicRouter.close();
  });

  it("public sync only indexes public sources and never prunes private files", async () => {
    const project = await createTestProject();
    const fresh = await project.open("public");
    const report = await fresh.sync();
    expect(report.indexedFiles).toBe(2); // only the two web urls
    const health = await fresh.health();
    expect(Object.keys(health.counts.byKind)).toEqual(["web"]);
    expect(health.counts.files).toBe(2);
    expect(Object.keys(health.counts.byVisibility)).toEqual(["public"]);
    await fresh.close();

    const owner = await project.open("private");
    await owner.sync();
    const before = (await owner.health()).counts.chunks;
    await owner.close();

    const publicAgain = await project.open("public");
    await publicAgain.sync();
    await publicAgain.close();

    const ownerAgain = await project.open("private");
    expect((await ownerAgain.health()).counts.chunks).toBe(before);
    expect((await ownerAgain.search({ query: "zebra canary 9137" })).hits.length).toBeGreaterThan(0);
    await ownerAgain.close();
  });
});
