import { open, readFile, rm, stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const RETRY_MS = 100;

async function ownerIsDead(lockPath: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(await readFile(lockPath, "utf8")) as { pid?: unknown };
    const pid = parsed.pid;
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return false;
    } catch (err) {
      return (err as { code?: string }).code === "ESRCH";
    }
  } catch {
    return false; // lock file is being written or unreadable; treat as live for now
  }
}

/**
 * Cross-process sync lock (single writer). Waits for a live holder to finish, and reclaims locks
 * whose process is gone or that are older than staleMs.
 */
export async function acquireLock(
  lockPath: string,
  options: { staleMs?: number; waitMs?: number } = {},
): Promise<() => Promise<void>> {
  const staleMs = options.staleMs ?? 10 * 60_000;
  const waitMs = options.waitMs ?? 2 * 60_000;
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const handle = await open(lockPath, "wx");
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      await handle.close();
      return async () => {
        await rm(lockPath, { force: true }).catch(() => undefined);
      };
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code !== "EEXIST") throw err;
      const info = await stat(lockPath).catch(() => null);
      if (!info) continue; // released between the open and stat calls
      if (Date.now() - info.mtimeMs > staleMs || (await ownerIsDead(lockPath))) {
        await rm(lockPath, { force: true }).catch(() => undefined);
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Another sync is already running (lock file: ${lockPath}). Remove it if it is stale.`);
      }
      await sleep(RETRY_MS);
    }
  }
}
