import { open, rm, stat } from "node:fs/promises";

/**
 * Cross-process sync lock (single writer). Stale locks older than staleMs are reclaimed.
 */
export async function acquireLock(lockPath: string, staleMs = 10 * 60_000): Promise<() => Promise<void>> {
  for (let attempt = 0; attempt < 2; attempt++) {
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
      if (info && Date.now() - info.mtimeMs > staleMs) {
        await rm(lockPath, { force: true }).catch(() => undefined);
        continue;
      }
      throw new Error(`Another sync is already running (lock file: ${lockPath}). Remove it if it is stale.`);
    }
  }
  throw new Error(`Could not acquire sync lock: ${lockPath}`);
}
