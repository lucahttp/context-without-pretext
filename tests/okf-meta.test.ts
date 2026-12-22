import { describe, expect, it } from "vitest";
import { deriveOkfMeta, deriveTrustTier, isOkfStale } from "../src/core/okf.js";
import { createTestProject, defaultManifest } from "./helpers.js";

describe("deriveOkfMeta", () => {
  it("returns defaults for plain markdown", () => {
    const meta = deriveOkfMeta("# Title\n\ntext");
    expect(meta).toEqual({ tags: [], status: "stable", trust: "unverified" });
    expect(isOkfStale(meta, new Date())).toBe(false);
  });

  it("derives trust tiers from current verification events only", () => {
    const gen = Date.parse("2026-06-01T00:00:00Z");
    expect(deriveTrustTier(gen, [])).toBe("unverified");
    expect(deriveTrustTier(undefined, [{ by: "agent:x", at: gen }])).toBe("machine-confirmed");
    expect(
      deriveTrustTier(gen, [
        { by: "agent:x", at: gen },
        { by: "human:ana", at: gen + 1 },
      ]),
    ).toBe("human-reviewed");
    // Verification older than the last generated change is not current.
    expect(deriveTrustTier(gen, [{ by: "human:ana", at: gen - 1 }])).toBe("unverified");
    // Without generated.at every valid event is current.
    expect(deriveTrustTier(undefined, [{ by: "human:ana", at: gen }])).toBe("human-reviewed");
  });

  it("reads OKF frontmatter fields, lifecycle and staleness", () => {
    const meta = deriveOkfMeta(
      [
        "---",
        "type: Metric",
        "title: WAU",
        "description: Weekly actives",
        "tags: [sales, revenue]",
        "status: deprecated",
        "superseded_by: /metrics/weekly-active-users.md",
        "stale_after: 2026-09-23T00:00:00Z",
        'generated: { by: "agent:x", at: "2026-06-20T22:53:05Z" }',
        "verified:",
        '  - { by: "human:ahormati", at: "2026-06-25T09:00:00Z" }',
        "---",
        "",
        "Body",
      ].join("\n"),
    );
    expect(meta).toMatchObject({
      type: "Metric",
      description: "Weekly actives",
      tags: ["sales", "revenue"],
      status: "deprecated",
      trust: "human-reviewed",
      supersededBy: "/metrics/weekly-active-users.md",
    });
    expect(isOkfStale(meta, new Date("2026-09-22T23:59:59Z"))).toBe(false);
    expect(isOkfStale(meta, new Date("2026-09-23T00:00:00Z"))).toBe(true);
  });

  it("marks unknown status and unparseable stale_after conservatively", () => {
    const meta = deriveOkfMeta("---\ntype: Note\nstatus: archived\nstale_after: soon\n---\n\nBody");
    expect(meta.status).toBe("unknown");
    expect(meta.invalidStaleAfter).toBe("soon");
    // An unparseable stale_after is never fresh.
    expect(isOkfStale(meta, new Date("2020-01-01T00:00:00Z"))).toBe(true);
    // A scalar tag is one tag, never split on commas.
    expect(deriveOkfMeta("---\ntype: Note\ntags: a, b\n---\n\nBody").tags).toEqual(["a, b"]);
    // Verification entries missing by or at are ignored.
    const verifiedMeta = deriveOkfMeta(
      '---\ntype: Note\nverified: [{ by: "human:ana", at: "not-a-date" }, { at: "2026-01-01T00:00:00Z" }]\n---\n\nBody',
    );
    expect(verifiedMeta.trust).toBe("unverified");
  });
});

describe("router + OKF lifecycle and trust", () => {
  it("excludes deprecated/unknown concepts by default and surfaces OKF metadata", async () => {
    const files = {
      "docs/active.md":
        '---\ntype: Note\ntitle: Active concept\ndescription: Current one\nstatus: stable\ngenerated: { by: "agent:x", at: "2026-12-01T00:00:00Z" }\nverified: { by: "human:ana", at: "2026-12-02T00:00:00Z" }\nstale_after: 2027-01-01T00:00:00Z\ntags: [alpha]\n---\n\n# Active\n\nzephyrtoken current knowledge.\n',
      "docs/old.md":
        "---\ntype: Note\ntitle: Old concept\nstatus: deprecated\nsuperseded_by: /docs/active.md\n---\n\n# Old\n\nzephyrtoken obsolete knowledge.\n",
      "docs/weird.md":
        '---\ntype: Note\ntitle: Odd concept\nstatus: archived\nstale_after: soon\ngenerated: { by: "agent:x", at: "2026-12-01T00:00:00Z" }\nverified: [{ by: "agent:qa", at: "2026-12-02T00:00:00Z" }]\n---\n\n# Odd\n\nzephyrtoken with unknown status.\n',
      "docs/stale.md":
        '---\ntype: Note\ntitle: Stale concept\ngenerated: { by: "agent:x", at: "2026-12-01T00:00:00Z" }\nstale_after: 2026-12-10T00:00:00Z\n---\n\n# Stale\n\nzephyrtoken but due for review.\n',
    };
    const project = await createTestProject({
      files,
      manifest: defaultManifest({
        sources: [{ id: "memory", kind: "memory", visibility: "private", paths: ["docs/**/*.md"] }],
      }),
    });
    const router = await project.open("private");
    await router.sync();

    const visible = await router.search({ query: "zephyrtoken", limit: 10, budgetTokens: 100_000 });
    expect(visible.hits.map((hit) => hit.path).sort()).toEqual(["docs/active.md", "docs/stale.md"]);
    const active = visible.hits.find((hit) => hit.path === "docs/active.md")!;
    expect(active).toMatchObject({
      conceptType: "Note",
      status: "stable",
      trust: "human-reviewed",
      stale: false,
      tags: ["alpha"],
    });
    expect(visible.hits.find((hit) => hit.path === "docs/stale.md")).toMatchObject({
      trust: "unverified",
      stale: true,
    });

    const all = await router.search({
      query: "zephyrtoken",
      limit: 10,
      budgetTokens: 100_000,
      includeDeprecated: true,
    });
    expect(all.hits.map((hit) => hit.path).sort()).toEqual([
      "docs/active.md",
      "docs/old.md",
      "docs/stale.md",
      "docs/weird.md",
    ]);

    const health = await router.health();
    expect(health.okf.concepts).toBe(4);
    expect(health.okf.byType).toEqual({ Note: 4 });
    expect(health.okf.byStatus).toEqual({ stable: 2, deprecated: 1, unknown: 1 });
    expect(health.okf.byTrust).toEqual({ "human-reviewed": 1, unverified: 2, "machine-confirmed": 1 });
    expect(health.okf.stale.map((item) => item.path)).toEqual(["docs/stale.md"]);
    expect(health.okf.invalidStaleAfter).toEqual([{ path: "docs/weird.md", value: "soon" }]);
    expect(health.okf.superseded).toEqual([{ path: "docs/old.md", supersededBy: "/docs/active.md" }]);
    await router.close();
  });
});
