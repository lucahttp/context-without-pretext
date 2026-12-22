import { describe, expect, it } from "vitest";
import { ensureIndexSynced } from "../src/mcp/app.js";
import { createTestProject, defaultManifest } from "./helpers.js";

describe("ensureIndexSynced (MCP first-run bootstrap)", () => {
  it("syncs an empty index once and skips when the manifest is already synced", async () => {
    const project = await createTestProject();
    const router = await project.open("private");
    const first = await ensureIndexSynced(router);
    expect(first?.indexedFiles).toBe(6);
    expect(await ensureIndexSynced(router)).toBeNull();
    await router.close();
  });

  it("rebuilds when the manifest OR the chunker recipe changed", async () => {
    const project = await createTestProject();
    const first = await project.open("private");
    await first.sync();
    await first.close();

    await project.writeManifest(
      defaultManifest({
        chunker: { maxTokens: 200, overlapTokens: 20 },
      }),
    );
    const second = await project.open("private");
    expect((await second.health()).manifestSynced).toBe(false);
    expect((await second.health()).counts.chunks).toBe(0); // chunker signature change drops derived tables
    const report = await ensureIndexSynced(second);
    expect(report?.indexedFiles).toBe(6);
    expect((await second.health()).manifestSynced).toBe(true);
    await second.close();
  });
});
