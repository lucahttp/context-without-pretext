import { describe, expect, it } from "vitest";
import { createTestProject, defaultManifest, FakePublicRepoFetcher } from "./helpers.js";

function manifestWithPublicCode(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return defaultManifest({
    sources: [
      {
        id: "public",
        kind: "public_code",
        visibility: "public",
        adapter: "github-raw",
        repo: "acme/widgets",
        ref: "v1.2.3",
        paths: ["README.md", "docs/**/*.md", "src/**/*.ts"],
        ttlDays: 7,
      },
      {
        id: "private-oss",
        kind: "public_code",
        visibility: "private",
        adapter: "github-raw",
        repo: "acme/internal-fork",
        ref: "abc123",
        paths: ["internal/**/*.md"],
        ttlDays: 7,
      },
    ],
    ...overrides,
  });
}

function fakeRepos(): FakePublicRepoFetcher {
  return new FakePublicRepoFetcher({
    "acme/widgets@v1.2.3": {
      "README.md":
        "---\ntype: Reference\ntitle: Widgets README\ndescription: Public widgets overview.\n---\n\n# Widgets\n\nwidgetreadmetoken public docs for widgets.\n",
      "docs/guide.md": "# Widget guide\n\nwidgetdoctoken how to configure a widget.\n",
      "src/index.ts": "export function widgetApi(x: number) { return x + 1; }\n",
      "ignored/secret.txt": "not matched by the manifest globs",
    },
    "acme/internal-fork@abc123": {
      "internal/notes.md": "# Internal fork\n\ninternalforktoken private fork notes.\n",
    },
  });
}

describe("public_code sources (GitHub raw, pinned ref)", () => {
  it("indexes markdown and code chunks with kind public_code and gh citations", async () => {
    const project = await createTestProject({
      files: {},
      manifest: manifestWithPublicCode(),
    });
    const fetcher = fakeRepos();
    const router = await project.open("private", { publicRepo: fetcher });
    const report = await router.sync();
    expect(report.indexedFiles).toBe(4); // README + docs/guide + src/index.ts + internal/notes.md
    expect(report.pending).toEqual([]);

    const code = await router.search({ query: "widgetApi", scope: "public_code", limit: 5 });
    const codeHit = code.hits.find((hit) => hit.title === "widgetApi");
    expect(codeHit).toMatchObject({
      kind: "public_code",
      visibility: "public",
      path: "gh:acme/widgets@v1.2.3:src/index.ts",
    });
    expect(codeHit!.content).toContain("return x + 1");

    const readme = await router.search({ query: "widgetreadmetoken", scope: "public_code" });
    expect(readme.hits[0]).toMatchObject({ conceptType: "Reference", trust: "unverified" });

    const health = await router.health();
    expect(health.counts.byKind.public_code).toBeGreaterThanOrEqual(4);
    expect(health.declared.find((source) => source.id === "public")).toMatchObject({
      kind: "public_code",
      mode: "indexed",
      visibility: "public",
    });
    await router.close();
  });

  it("public sync only indexes public_code sources; private forks stay invisible", async () => {
    const project = await createTestProject({ files: {}, manifest: manifestWithPublicCode() });
    const publicRouter = await project.open("public", { publicRepo: fakeRepos() });
    const report = await publicRouter.sync();
    expect(report.indexedFiles).toBe(3); // only acme/widgets files
    expect((await publicRouter.search({ query: "internalforktoken" })).hits).toEqual([]);
    expect((await publicRouter.search({ query: "widgetApi", scope: "public_code" })).hits.length).toBeGreaterThan(0);
    const health = await publicRouter.health();
    expect(health.files.every((file) => file.sourceId === "public")).toBe(true);
    expect(health.declared.map((source) => source.id)).toEqual(["public"]);
    await publicRouter.close();
  });

  it("respects the TTL, refreshes changed files, prunes removed ones and keeps going on failures", async () => {
    const project = await createTestProject({ files: {}, manifest: manifestWithPublicCode() });
    const fetcher = fakeRepos();
    const router = await project.open("private", { publicRepo: fetcher });
    await router.sync();
    const fetchesAfterFirst = fetcher.calls.filter((call) => call.op === "fetch").length;

    // Within TTL: listing happens (to detect upstream deletions) but no file is downloaded again.
    project.clock.advance(2 * 86_400_000);
    const fresh = await router.sync();
    expect(fresh.indexedFiles).toBe(0);
    expect(fetcher.calls.filter((call) => call.op === "fetch").length).toBe(fetchesAfterFirst);

    // After TTL: one file changes, one is removed upstream, one fails to download.
    project.clock.advance(8 * 86_400_000);
    fetcher.setFile("acme/widgets", "v1.2.3", "README.md", "# Widgets\n\nwidgetreadmetoken updated content with freshwidgettoken.\n");
    fetcher.removeFile("acme/widgets", "v1.2.3", "docs/guide.md");
    fetcher.failFile.add("acme/widgets@v1.2.3:src/index.ts");
    const report = await router.sync();
    expect(report.indexedFiles).toBe(1); // README only
    expect(report.removedFiles).toBe(1); // docs/guide.md pruned
    expect(report.pending.map((item) => item.target)).toEqual(["acme/widgets@v1.2.3:src/index.ts"]);

    expect((await router.search({ query: "freshwidgettoken" })).hits.length).toBeGreaterThan(0);
    expect((await router.search({ query: "widgetdoctoken" })).hits).toEqual([]);
    // The failed file keeps its last good copy and shows up as pending + stale.
    expect((await router.search({ query: "widgetApi" })).hits.some((hit) => hit.title === "widgetApi")).toBe(true);
    const health = await router.health();
    expect(health.pending.map((item) => item.target)).toEqual(["acme/widgets@v1.2.3:src/index.ts"]);
    expect(health.stale.some((item) => item.path === "gh:acme/widgets@v1.2.3:src/index.ts")).toBe(true);

    // Listing failure keeps every previously indexed file and reports the repo as pending.
    project.clock.advance(8 * 86_400_000);
    fetcher.failList.add("acme/widgets@v1.2.3");
    const failed = await router.sync();
    expect(failed.removedFiles).toBe(0);
    expect(failed.pending.some((item) => item.target === "acme/widgets@v1.2.3")).toBe(true);
    expect((await router.search({ query: "widgetApi" })).hits.some((hit) => hit.title === "widgetApi")).toBe(true);
    await router.close();
  });

  it("rejects malformed repo slugs in the manifest", async () => {
    const project = await createTestProject({
      files: {},
      manifest: manifestWithPublicCode({
        sources: [
          { id: "bad", kind: "public_code", visibility: "public", repo: "not a repo", ref: "main", paths: ["README.md"] },
        ],
      }),
    });
    await expect(project.open("private")).rejects.toThrow(/owner\/name|Invalid manifest/);
  });
});
