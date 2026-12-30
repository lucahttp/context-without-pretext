import { basename } from "node:path";
import { frontmatterString, parseFrontmatter } from "./chunking.js";
import type { Manifest, Profile, SourceDecl, Visibility } from "./types.js";

export type GraphFamily = "idea" | "source";

export interface GraphMeta {
  [key: string]: string;
}

export interface GraphNode {
  id: string;
  family: GraphFamily;
  title: string;
  badge: string;
  description: string;
  tags: string[];
  visibility: Visibility;
  path?: string;
  url?: string;
  excerpt?: string;
  links: string[];
  meta: GraphMeta;
}

export interface GraphLink {
  from: string;
  to: string;
}

export interface GraphData {
  project: string;
  profile: Profile;
  generatedAt: string;
  stats: {
    ideas: number;
    sources: number;
    links: number;
  };
  ideas: GraphNode[];
  sources: GraphNode[];
  links: GraphLink[];
}

/** A memory concept read from disk, before frontmatter parsing and privacy filtering. */
export interface GraphConceptInput {
  path: string;
  content: string;
  sourceId: string;
  visibility: Visibility;
}

export interface BuildGraphOptions {
  profile?: Profile;
  now?: Date;
}

const SOURCE_TYPES = new Set(["source", "reference", "tool", "model", "dataset", "doc", "docs"]);

function asStringList(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : typeof item === "number" ? String(item) : ""))
      .filter((item) => item.length > 0);
  }
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [];
}

function firstHeading(body: string): string | undefined {
  for (const line of body.split(/\r?\n/)) {
    const match = /^#{1,2}[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(line.trim());
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return undefined;
}

function plainExcerpt(body: string, maxLength = 360): string {
  const text = body
    .split(/\r?\n/)
    .filter((line) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(line) || !line.includes("-"))
    .join("\n")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/`/g, "")
    .replace(/^[ \t]*[-*+][ \t]+/gm, "• ")
    .replace(/\|/g, " · ")
    .replace(/[*_>]+/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, " · ")
    .replace(/\s*\n\s*/g, " ")
    .replace(/(?: · )+/g, " · ")
    .replace(/^ · | · $/g, "")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trimEnd()}…` : text;
}

function firstParagraph(body: string): string | undefined {
  for (const block of body.split(/\n{2,}/)) {
    const text = plainExcerpt(block, 260);
    if (text.length >= 20) return text;
  }
  return undefined;
}

export function extractUrls(markdown: string): string[] {
  const seen = new Set<string>();
  const matches = markdown.match(/https?:\/\/[^\s<>"'`)\]]+/g) ?? [];
  for (const raw of matches) {
    const url = raw.replace(/[.,;:!?]+$/g, "");
    if (url) seen.add(url);
  }
  return [...seen];
}

export function isSourceConceptType(type: string | undefined): boolean {
  return type !== undefined && SOURCE_TYPES.has(type.trim().toLowerCase());
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "node";
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  let index = 2;
  while (used.has(id)) {
    id = `${base}-${index}`;
    index += 1;
  }
  used.add(id);
  return id;
}

function manifestSourceNode(source: SourceDecl): Omit<GraphNode, "family">[] {
  switch (source.kind) {
    case "web":
      return source.urls.map((url) => {
        let title = url;
        let description = "Página web declarada en el manifiesto (cacheada con TTL por Firecrawl Local).";
        try {
          const parsed = new URL(url);
          const path = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
          title = `${parsed.hostname.replace(/^www\./, "")}${path}`.slice(0, 72);
          description = `${parsed.hostname} · fuente web declarada en el manifiesto.`;
        } catch {
          // Keep the raw URL as title.
        }
        return {
          id: `web:${url}`,
          title,
          badge: "WEB",
          description,
          tags: ["web", "manifiesto"],
          visibility: source.visibility,
          url,
          links: [],
          meta: { "source id": source.id, url },
        };
      });
    case "public_code":
      return [
        {
          id: `public_code:${source.repo}@${source.ref}`,
          title: `${source.repo}@${source.ref.slice(0, 10)}`,
          badge: "PUBLIC CODE",
          description: `Repositorio público pineado (${source.repo}@${source.ref}) · ${source.paths.join(", ")}`,
          tags: ["public_code", "github", "manifiesto"],
          visibility: source.visibility,
          url: `https://github.com/${source.repo}/tree/${source.ref}`,
          links: [],
          meta: { "source id": source.id, repo: source.repo, ref: source.ref, paths: source.paths.join(", ") },
        },
      ];
    case "code":
      return [
        {
          id: `code:${source.id}`,
          title: source.id,
          badge: "CODE",
          description: `Código local indexado por símbolos: ${source.paths.join(", ")}`,
          tags: ["code", "manifiesto"],
          visibility: source.visibility,
          links: [],
          meta: { "source id": source.id, paths: source.paths.join(", ") },
        },
      ];
    case "memory":
      return [];
    case "library_docs":
    case "code_graph":
      return [
        {
          id: `${source.kind}:${source.id}`,
          title: source.id,
          badge: source.kind.toUpperCase().replace("_", " "),
          description: `Adaptador ${source.adapter} declarado en el manifiesto (consulta en vivo, no indexada).`,
          tags: [source.kind, "adapter", "manifiesto"],
          visibility: source.visibility,
          links: [],
          meta: { "source id": source.id, adapter: source.adapter },
        },
      ];
  }
}

/**
 * Build the IDEA + FUENTES constellation from a manifest and its memory concepts.
 * Pure: callers read files; this function only parses, classifies and filters by profile.
 */
export function buildGraph(
  manifest: Manifest,
  concepts: GraphConceptInput[],
  options: BuildGraphOptions = {},
): GraphData {
  const profile: Profile = options.profile ?? "private";
  const visible = (visibility: Visibility): boolean => profile === "private" || visibility === "public";
  const usedSourceIds = new Set<string>();
  const usedIdeaIds = new Set<string>();
  const sources: GraphNode[] = [];
  const ideas: GraphNode[] = [];
  const seenPaths = new Set<string>();
  const pendingLinks: Array<{ idea: GraphNode; refs: string[] }> = [];

  // Reference/Source concepts and Note/Idea concepts both live in memory bundles.
  // Private concepts are dropped completely in the public profile.
  for (const concept of concepts) {
    const relPath = concept.path.replace(/\\/g, "/");
    if (seenPaths.has(relPath) || !visible(concept.visibility)) continue;
    seenPaths.add(relPath);
    const { data, body } = parseFrontmatter(concept.content);
    if (data.graph === false || data.graph === "false") continue;
    const type = frontmatterString(data, "type") ?? "Note";
    const title = frontmatterString(data, "title") ?? firstHeading(body) ?? basename(relPath, ".md");
    const description =
      frontmatterString(data, "description") ?? firstParagraph(body) ?? "Concepto sin descripción.";
    const tags = asStringList(data.tags).slice(0, 12);
    const declaredRefs = asStringList(data.sources);
    const bodyUrls = extractUrls(body).slice(0, 12);
    const excerpt = plainExcerpt(body, 520);
    const baseId = slugify(basename(relPath, ".md"));
    const family: GraphFamily = isSourceConceptType(type) ? "source" : "idea";
    const visibility = concept.visibility;
    if (family === "source") {
      const id = uniqueId(baseId, usedSourceIds);
      const url = bodyUrls[0];
      const node: GraphNode = {
        id,
        family,
        title,
        badge: type.trim().toUpperCase(),
        description,
        tags,
        visibility,
        path: relPath,
        ...(url ? { url } : {}),
        excerpt,
        links: [],
        meta: { kind: "concepto", type, ...(declaredRefs.length ? { sources: declaredRefs.join(", ") } : {}) },
      };
      sources.push(node);
    } else {
      const node: GraphNode = {
        id: uniqueId(`idea:${baseId}`, usedIdeaIds),
        family,
        title,
        badge: type.trim().toUpperCase(),
        description,
        tags,
        visibility,
        path: relPath,
        excerpt,
        links: [],
        meta: { kind: "concepto", type },
      };
      ideas.push(node);
      if (declaredRefs.length > 0) pendingLinks.push({ idea: node, refs: declaredRefs });
    }
  }

  // Manifest-declared non-memory sources (web URLs, pinned public code, code roots, adapters).
  for (const decl of manifest.sources) {
    if (!visible(decl.visibility)) continue;
    for (const partial of manifestSourceNode(decl)) {
      if (usedSourceIds.has(partial.id)) continue;
      usedSourceIds.add(partial.id);
      sources.push({ ...partial, family: "source" });
    }
  }

  const sourceById = new Map<string, GraphNode>();
  for (const source of sources) {
    sourceById.set(source.id, source);
    sourceById.set(source.id.toLowerCase(), source);
  }
  const resolveSource = (ref: string): GraphNode | undefined => {
    const key = ref.trim().toLowerCase();
    const direct = sourceById.get(ref.trim()) ?? sourceById.get(key);
    if (direct) return direct;
    return sources.find((source) => {
      const pathSlug = source.path ? slugify(basename(source.path, ".md")) : "";
      return (
        source.title.toLowerCase() === key ||
        pathSlug === key ||
        slugify(source.title) === key ||
        (source.url ? source.url.toLowerCase() === key : false) ||
        (source.path ? source.path.toLowerCase() === key : false)
      );
    });
  };

  const links: GraphLink[] = [];
  const seenLinks = new Set<string>();
  for (const { idea, refs } of pendingLinks) {
    for (const ref of refs) {
      const target = resolveSource(ref);
      if (!target) continue;
      const key = `${idea.id}->${target.id}`;
      if (seenLinks.has(key)) continue;
      seenLinks.add(key);
      links.push({ from: idea.id, to: target.id });
      idea.links.push(target.id);
      if (!target.links.includes(idea.id)) target.links.push(idea.id);
    }
  }

  const byTitle = (a: GraphNode, b: GraphNode): number => a.title.localeCompare(b.title, "es");
  ideas.sort(byTitle);
  sources.sort(byTitle);

  return {
    project: manifest.project,
    profile,
    generatedAt: (options.now ?? new Date()).toISOString(),
    stats: { ideas: ideas.length, sources: sources.length, links: links.length },
    ideas,
    sources,
    links,
  };
}
