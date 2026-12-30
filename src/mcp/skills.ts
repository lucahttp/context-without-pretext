import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { frontmatterString, parseFrontmatter } from "../core/chunking.js";
import { sha256Hex } from "../core/hashing.js";

export const SKILL_EXTENSION = "io.modelcontextprotocol/skills";
export const SKILL_TTL_MS = 300_000;
export const SKILL_CACHE_SCOPE = "public";

export interface SkillFile {
  relPath: string;
  uri: string;
  mimeType: string;
  digest: string;
  size: number;
  content: string;
}

export interface SkillResourceEntry {
  uri: string;
  digest: string;
  size: number;
}

export interface SkillEntry {
  uri: string;
  frontmatter: Record<string, unknown> & { name: string; description: string };
  resources: SkillResourceEntry[];
}

export interface LoadedSkill {
  name: string;
  description: string;
  dir: string;
  entry: SkillEntry;
  files: SkillFile[];
  filesByUri: Map<string, SkillFile>;
  directories: Map<string, Array<{ uri: string; name: string; mimeType: string }>>;
}

export interface SkillListResult {
  resultType: "complete";
  skills: SkillEntry[];
  ttlMs: number;
  cacheScope: typeof SKILL_CACHE_SCOPE;
}

export interface SkillGetResult {
  resultType: "complete";
  skill: SkillEntry;
  ttlMs: number;
  cacheScope: typeof SKILL_CACHE_SCOPE;
}

export interface SkillDirectoryResult {
  resultType: "complete";
  resources: Array<{ uri: string; name: string; mimeType: string }>;
  ttlMs: number;
  cacheScope: typeof SKILL_CACHE_SCOPE;
}

export function defaultSkillDir(): string {
  if (process.env.CONTEXT_SKILL_DIR) return resolve(process.env.CONTEXT_SKILL_DIR);
  // src/mcp or dist/mcp -> repository/package root
  return resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", ".claude", "skills", "context-without-pretext");
}

function mimeTypeFor(relPath: string): string {
  const ext = extname(relPath).toLowerCase();
  if (ext === ".md") return "text/markdown";
  if (ext === ".mjs" || ext === ".js") return "text/javascript";
  if (ext === ".json") return "application/json";
  if (ext === ".sh") return "text/x-shellscript";
  if (ext === ".py") return "text/x-python";
  return "text/plain";
}

function walkFiles(root: string, current = root): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(root, full));
    else if (entry.isFile()) out.push(relative(root, full).replace(/\\/g, "/"));
  }
  return out.sort();
}

function normalizeFrontmatter(data: Record<string, unknown>, name: string, description: string): Record<string, unknown> & { name: string; description: string } {
  return { ...data, name, description };
}

function buildDirectories(skillName: string, files: SkillFile[]): Map<string, Array<{ uri: string; name: string; mimeType: string }>> {
  const rootUri = `skill://${skillName}`;
  const dirs = new Set<string>([rootUri]);
  for (const file of files) {
    const rel = file.relPath;
    let slash = rel.indexOf("/");
    while (slash !== -1) {
      dirs.add(`${rootUri}/${rel.slice(0, slash)}`);
      slash = rel.indexOf("/", slash + 1);
    }
  }
  const directories = new Map<string, Array<{ uri: string; name: string; mimeType: string }>>();
  for (const dirUri of [...dirs].sort()) {
    const relDir = dirUri === rootUri ? "" : `${dirUri.slice(rootUri.length + 1)}/`;
    const children: Array<{ uri: string; name: string; mimeType: string }> = [];
    const seenDirs = new Set<string>();
    for (const file of files) {
      if (!file.relPath.startsWith(relDir)) continue;
      const rest = file.relPath.slice(relDir.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        children.push({ uri: file.uri, name: rest, mimeType: file.mimeType });
      } else {
        const child = rest.slice(0, slash);
        if (seenDirs.has(child)) continue;
        seenDirs.add(child);
        children.push({ uri: `${rootUri}/${relDir}${child}`, name: child, mimeType: "inode/directory" });
      }
    }
    children.sort((a, b) => {
      const dirA = a.mimeType === "inode/directory" ? 0 : 1;
      const dirB = b.mimeType === "inode/directory" ? 0 : 1;
      return dirA - dirB || a.name.localeCompare(b.name);
    });
    directories.set(dirUri, children);
  }
  return directories;
}

/** Load the bundled Agent Skill folder (SKILL.md + references/ + scripts/) and build its MCP Skills extension entry. */
export function loadSkill(dir: string = defaultSkillDir()): LoadedSkill {
  const skillMdPath = join(dir, "SKILL.md");
  if (!existsSync(skillMdPath)) {
    throw new Error(`Skill directory ${dir} has no SKILL.md`);
  }
  const files: SkillFile[] = [];
  const relPaths = walkFiles(dir);
  // SKILL.md must be the first resource entry.
  relPaths.sort((a, b) => (a === "SKILL.md" ? -1 : b === "SKILL.md" ? 1 : a.localeCompare(b)));
  let skillName = basename(dir);
  let skillDescription = "";
  let frontmatterData: Record<string, unknown> = {};
  for (const relPath of relPaths) {
    const raw = readFileSync(join(dir, relPath));
    const content = raw.toString("utf8");
    if (relPath === "SKILL.md") {
      const parsed = parseFrontmatter(content);
      frontmatterData = parsed.data;
      skillName = frontmatterString(parsed.data, "name") ?? basename(dir);
      skillDescription = frontmatterString(parsed.data, "description") ?? "";
    }
    files.push({
      relPath,
      uri: `skill://${skillName}/${relPath}`,
      mimeType: mimeTypeFor(relPath),
      digest: `sha256:${sha256Hex(raw)}`,
      size: raw.length,
      content,
    });
  }
  if (!skillName || !skillDescription) {
    throw new Error(`Skill ${dir} needs SKILL.md frontmatter with name and description`);
  }
  const frontmatter = normalizeFrontmatter(frontmatterData, skillName, skillDescription);
  const entry: SkillEntry = {
    uri: `skill://${skillName}/SKILL.md`,
    frontmatter,
    resources: files.map((file) => ({ uri: file.uri, digest: file.digest, size: file.size })),
  };
  return {
    name: skillName,
    description: skillDescription,
    dir,
    entry,
    files,
    filesByUri: new Map(files.map((file) => [file.uri, file])),
    directories: buildDirectories(skillName, files),
  };
}

export function listSkillsResult(skills: LoadedSkill[]): SkillListResult {
  return {
    resultType: "complete",
    skills: skills.map((skill) => skill.entry),
    ttlMs: SKILL_TTL_MS,
    cacheScope: SKILL_CACHE_SCOPE,
  };
}

export function getSkillResult(skills: LoadedSkill[], uri: string): SkillGetResult | undefined {
  const skill = skills.find((candidate) => candidate.entry.uri === uri);
  if (!skill) return undefined;
  return {
    resultType: "complete",
    skill: skill.entry,
    ttlMs: SKILL_TTL_MS,
    cacheScope: SKILL_CACHE_SCOPE,
  };
}

export function readSkillDirectory(skills: LoadedSkill[], uri: string): SkillDirectoryResult | undefined {
  for (const skill of skills) {
    const children = skill.directories.get(uri);
    if (children) {
      return {
        resultType: "complete",
        resources: children,
        ttlMs: SKILL_TTL_MS,
        cacheScope: SKILL_CACHE_SCOPE,
      };
    }
  }
  return undefined;
}

export function skillResourceMeta(skill: LoadedSkill, file: SkillFile): { name: string; description: string; mimeType: string } {
  if (file.relPath === "SKILL.md") {
    return { name: skill.name, description: skill.description, mimeType: file.mimeType };
  }
  return {
    name: basename(file.relPath),
    description: `context-without-pretext skill file: ${file.relPath}`,
    mimeType: file.mimeType,
  };
}
