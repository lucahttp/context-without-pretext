// First-run setup for the plugin wrappers: make sure dependencies are installed and dist/ is built.
// All progress logs go to stderr so an MCP client's stdout stays protocol-only.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST_MARKERS = ["dist/mcp/server.js", "dist/cli/index.js"];
const INSTALL_MARKERS = [
  "node_modules/@modelcontextprotocol/sdk/package.json",
  "node_modules/@tursodatabase/database/package.json",
  "node_modules/@huggingface/transformers/package.json",
  "node_modules/web-tree-sitter/package.json",
  "node_modules/typescript/package.json",
];
const LOCK_DIR = join(root, ".context-build.lock");
const LOCK_STALE_MS = 10 * 60 * 1000;

function log(message) {
  process.stderr.write(`[context-without-pretext] ${message}\n`);
}

function npmInvocation(args) {
  // Prefer npm's JS entry next to this Node binary: no shell needed, works on Windows and Unix.
  const execDir = dirname(process.execPath);
  const candidates = [
    join(execDir, "node_modules", "npm", "bin", "npm-cli.js"),
    join(execDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
    join(execDir, "..", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  for (const cli of candidates) {
    if (existsSync(cli)) return { command: process.execPath, args: [cli, ...args], shell: false };
  }
  return {
    command: process.platform === "win32" ? "npm.cmd" : "npm",
    args,
    shell: process.platform === "win32",
  };
}

function runNpm(label, args) {
  const invocation = npmInvocation(args);
  log(`${label}...`);
  const result = spawnSync(invocation.command, invocation.args, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    shell: invocation.shell,
    env: { ...process.env, npm_config_update_notifier: "false" },
  });
  if (result.stdout) process.stderr.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status}`);
}

function mtime(path) {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

function oldestDistMtime() {
  let oldest = Number.POSITIVE_INFINITY;
  for (const marker of DIST_MARKERS) {
    const value = mtime(join(root, marker));
    if (value === 0) return 0;
    if (value < oldest) oldest = value;
  }
  return oldest;
}

function newestSourceMtime() {
  let newest = mtime(join(root, "tsconfig.json"));
  const src = join(root, "src");
  if (!existsSync(src)) return newest;
  for (const rel of readdirSync(src, { recursive: true })) {
    const value = mtime(join(src, rel));
    if (value > newest) newest = value;
  }
  return newest;
}

export function needsInstall() {
  if (!INSTALL_MARKERS.every((marker) => existsSync(join(root, marker)))) return true;
  const lockfile = join(root, "package-lock.json");
  const installedLock = join(root, "node_modules", ".package-lock.json");
  return existsSync(lockfile) && existsSync(installedLock) && mtime(lockfile) > mtime(installedLock);
}

export function needsBuild() {
  const built = oldestDistMtime();
  if (built === 0) return true;
  return newestSourceMtime() > built;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function lockIsStale() {
  if (Date.now() - mtime(LOCK_DIR) > LOCK_STALE_MS) return true;
  try {
    const pid = Number(readFileSync(join(LOCK_DIR, "pid"), "utf8").trim());
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        return false;
      } catch (err) {
        if (err?.code === "ESRCH") return true;
      }
    }
  } catch {
    // Lock just created; pid file may not be written yet.
  }
  return false;
}

function acquireLock() {
  const started = Date.now();
  for (;;) {
    try {
      mkdirSync(LOCK_DIR);
      writeFileSync(join(LOCK_DIR, "pid"), String(process.pid));
      return () => rmSync(LOCK_DIR, { recursive: true, force: true });
    } catch (err) {
      if (err?.code !== "EEXIST") throw err;
      if (lockIsStale()) {
        rmSync(LOCK_DIR, { recursive: true, force: true });
        continue;
      }
      if (Date.now() - started > LOCK_STALE_MS + 60_000) {
        throw new Error(`timed out waiting for build lock ${LOCK_DIR}`);
      }
      sleep(250);
    }
  }
}

export async function ensureBuilt() {
  if (!needsInstall() && !needsBuild()) return;
  const release = acquireLock();
  try {
    // Another process may have finished the work while we waited for the lock.
    if (needsInstall()) {
      runNpm("installing dependencies (first run only)", [
        "install",
        "--no-audit",
        "--no-fund",
        "--include=dev",
        "--loglevel=error",
      ]);
    }
    if (needsBuild()) runNpm("building Context Without Pretext", ["run", "build"]);
    const missing = DIST_MARKERS.filter((marker) => !existsSync(join(root, marker)));
    if (missing.length > 0) throw new Error(`build finished but generated files are missing: ${missing.join(", ")}`);
  } finally {
    release();
  }
}
