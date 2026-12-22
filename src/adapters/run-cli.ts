import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface RunCliOptions {
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  maxBuffer?: number;
}

/** Run a CLI without a shell. JS entry points run with the current Node binary (no .cmd/.ps1 shims, no quoting issues). */
export async function runCli(bin: string, args: string[], options: RunCliOptions = {}): Promise<{ stdout: string; stderr: string }> {
  const timeout = options.timeoutMs ?? 30_000;
  const maxBuffer = options.maxBuffer ?? 8 * 1024 * 1024;
  const useNode = /\.(js|cjs|mjs)$/i.test(bin);
  const file = useNode ? process.execPath : bin;
  const fileArgs = useNode ? [bin, ...args] : args;
  try {
    const { stdout, stderr } = await execFileAsync(file, fileArgs, {
      timeout,
      maxBuffer,
      windowsHide: true,
      env: { ...process.env, ...(options.env ?? {}) },
    });
    return { stdout, stderr };
  } catch (err) {
    const error = err as {
      code?: string | number;
      killed?: boolean;
      signal?: string;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    if (error.code === "ENOENT") throw new Error(`CLI not found: ${bin}`);
    if (error.killed || error.signal) throw new Error(`CLI timed out after ${timeout} ms: ${bin}`);
    const detail = [error.stderr, error.stdout, error.message].filter(Boolean).join("\n").trim().slice(0, 500);
    throw new Error(`CLI failed (${bin} ${args[0] ?? ""}): ${detail}`);
  }
}

/** Parse JSON even when a CLI prints log lines before or after the payload. */
export function parseJsonOutput(stdout: string): unknown {
  const text = stdout.trim();
  if (!text) throw new Error("CLI produced no output");
  try {
    return JSON.parse(text);
  } catch {
    // keep looking for an embedded JSON payload
  }
  const starts = [text.indexOf("{"), text.indexOf("[")].filter((i) => i >= 0).sort((a, b) => a - b);
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  for (const start of starts) {
    if (end <= start) continue;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      // try the next candidate start
    }
  }
  throw new Error(`CLI output is not JSON: ${text.slice(0, 120)}`);
}

/** Resolve a bin: explicit option, env override, JS entry installed beside the running node.exe (npm global), or PATH name. */
export function defaultBin(envVar: string, pathName: string, jsParts: string[], explicit?: string): string {
  if (explicit) return explicit;
  const fromEnv = process.env[envVar];
  if (fromEnv) return fromEnv;
  if (process.platform === "win32") {
    const candidate = join(dirname(process.execPath), "node_modules", ...jsParts);
    if (existsSync(candidate)) return candidate;
  }
  return pathName;
}
