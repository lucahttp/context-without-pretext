import { frontmatterString, parseFrontmatter } from "./chunking.js";
import type { OkfStatus, OkfStored, OkfTrust } from "./types.js";

interface ActorEvent {
  by: string;
  at: number;
}

function asList(value: unknown): unknown[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function parseInstant(value: unknown): number | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.getTime();
  if (typeof value !== "string" || !value.trim()) return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : time;
}

function parseVerified(value: unknown): ActorEvent[] {
  return asList(value).flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const by = record.by;
    const at = parseInstant(record.at);
    if (typeof by !== "string" || !by.trim() || at === undefined) return [];
    return [{ by: by.trim(), at }];
  });
}

function parseStatus(data: Record<string, unknown>): { status: OkfStatus; raw?: string } {
  const raw = frontmatterString(data, "status");
  if (!raw) return { status: "stable" };
  if (raw === "draft" || raw === "stable" || raw === "deprecated") return { status: raw };
  // OKF v0.3: a status outside the vocabulary is not stable; filters to current knowledge exclude it.
  return { status: "unknown", raw };
}

/**
 * Trust tier per OKF v0.3: only verification events at or after generated.at count.
 * No current event -> unverified; non-human actors only -> machine-confirmed; any human: actor -> human-reviewed.
 */
export function deriveTrustTier(generatedAt: number | undefined, verified: ActorEvent[]): OkfTrust {
  const current = verified.filter((event) => generatedAt === undefined || event.at >= generatedAt);
  if (current.length === 0) return "unverified";
  return current.some((event) => event.by.startsWith("human:")) ? "human-reviewed" : "machine-confirmed";
}

/** Extract OKF v0.3 metadata from markdown frontmatter. Never throws; plain markdown yields defaults. */
export function deriveOkfMeta(markdown: string): OkfStored {
  const { data } = parseFrontmatter(markdown);
  const tags = asList(data.tags)
    .map((tag) => (typeof tag === "string" ? tag.trim() : typeof tag === "number" ? String(tag) : ""))
    .filter((tag) => tag.length > 0);
  const type = frontmatterString(data, "type");
  const description = frontmatterString(data, "description");
  const { status } = parseStatus(data);

  const generated = data.generated && typeof data.generated === "object" && !Array.isArray(data.generated)
    ? (data.generated as Record<string, unknown>)
    : undefined;
  const generatedAt = parseInstant(generated?.at);
  const trust = deriveTrustTier(generatedAt, parseVerified(data.verified));

  const staleRaw = data.stale_after;
  let staleAfter: string | undefined;
  let invalidStaleAfter: string | undefined;
  if (staleRaw !== undefined && staleRaw !== null && staleRaw !== "") {
    if (parseInstant(staleRaw) !== undefined) {
      staleAfter = staleRaw instanceof Date ? staleRaw.toISOString() : String(staleRaw);
    } else {
      invalidStaleAfter = String(staleRaw);
    }
  }
  const supersededBy = frontmatterString(data, "superseded_by");

  return {
    ...(type ? { type } : {}),
    ...(description ? { description } : {}),
    tags,
    status,
    trust,
    ...(staleAfter ? { staleAfter } : {}),
    ...(invalidStaleAfter ? { invalidStaleAfter } : {}),
    ...(supersededBy ? { supersededBy } : {}),
    ...(generatedAt !== undefined ? { generatedAt: new Date(generatedAt).toISOString() } : {}),
  };
}

/** OKF v0.3: stale means check again (now >= stale_after); an unparseable stale_after is never fresh. */
export function isOkfStale(okf: OkfStored | undefined, now: Date): boolean {
  if (!okf) return false;
  if (okf.invalidStaleAfter) return true;
  if (!okf.staleAfter) return false;
  const time = parseInstant(okf.staleAfter);
  return time !== undefined && now.getTime() >= time;
}

/** Concepts with deprecated or unknown status are excluded from current knowledge. */
export function isOkfCurrent(okf: OkfStored | undefined): boolean {
  if (!okf) return true;
  return okf.status === "stable" || okf.status === "draft";
}

export function isDeprecatedStatus(status: OkfStatus | undefined): boolean {
  return status === "deprecated" || status === "unknown";
}
