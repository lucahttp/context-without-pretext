import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { connect } from "@tursodatabase/database";
import type { Store } from "../core/ports.js";
import type {
  ChunkInput,
  FileState,
  IndexedKind,
  LexicalHit,
  OkfStatus,
  OkfStored,
  Profile,
  SearchFilter,
  SourceKind,
  StoredChunk,
  VectorHit,
  Visibility,
} from "../core/types.js";

type Db = Awaited<ReturnType<typeof connect>>;
type Row = Record<string, any>;

const SCHEMA_VERSION = "2";
const FTS_WEIGHTS = "title=5.0,content=1.0";
const READ_WAIT_MS = 5_000;
const WRITE_WAIT_MS = 15_000;
const LOCK_RETRY_MS = 50;

function mapFile(row: Row): FileState {
  return {
    path: String(row.path),
    sourceId: String(row.source_id),
    kind: row.kind as SourceKind,
    visibility: row.visibility as Visibility,
    contentHash: String(row.content_hash),
    chunkCount: Number(row.chunk_count),
    indexedAt: String(row.indexed_at),
    fetchedAt: String(row.fetched_at),
    ttlDays: row.ttl_days == null ? null : Number(row.ttl_days),
    ...(typeof row.okf === "string" && row.okf ? { okf: JSON.parse(row.okf) as OkfStored } : {}),
  };
}

function mapChunk(row: Row): StoredChunk {
  return {
    chunkKey: String(row.chunk_key),
    sourceId: String(row.source_id),
    kind: row.kind as SourceKind,
    visibility: row.visibility as Visibility,
    path: String(row.path),
    title: String(row.title),
    content: String(row.content),
    tokens: Number(row.tokens),
    contentHash: String(row.content_hash),
    status: (row.status as OkfStatus | null) ?? "stable",
  };
}

function isLockError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /lock|busy/i.test(message);
}

/**
 * Turso Database store: one local file, Tantivy BM25 + native vectors.
 *
 * Turso holds an exclusive OS lock for the lifetime of a read-write connection, while read-only
 * connections can be opened concurrently. So no connection is kept open between calls: reads use
 * short-lived read-only connections and writes use short-lived read-write connections, retrying
 * briefly when another process (another MCP client or the CLI) is writing. Each call sees the
 * latest committed data and idle clients never block each other.
 */
export class TursoStore implements Store {
  private constructor(private readonly path: string) {}

  static async open(path: string): Promise<TursoStore> {
    await mkdir(dirname(path), { recursive: true });
    return new TursoStore(path);
  }

  private async connect(mode: "read" | "write"): Promise<Db> {
    const db = await connect(this.path, {
      experimental: ["index_method"],
      timeout: 5000,
      defaultQueryTimeout: 30000,
      ...(mode === "read" ? { readonly: true } : {}),
    });
    if (mode === "write") await db.exec("PRAGMA journal_mode = wal;").catch(() => undefined);
    return db;
  }

  private async withConnection<T>(mode: "read" | "write", fn: (db: Db) => Promise<T>): Promise<T> {
    const deadline = Date.now() + (mode === "write" ? WRITE_WAIT_MS : READ_WAIT_MS);
    for (;;) {
      let db: Db | null = null;
      try {
        db = await this.connect(mode);
        return await fn(db);
      } catch (err) {
        if (isLockError(err) && Date.now() < deadline) {
          await sleep(LOCK_RETRY_MS);
          continue;
        }
        throw err;
      } finally {
        if (db) await db.close().catch(() => undefined);
      }
    }
  }

  private read<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    return this.withConnection("read", fn);
  }

  private write<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    return this.withConnection("write", fn);
  }

  private static async meta(db: Db, key: string): Promise<string | null> {
    const row = (await db.get("SELECT value FROM meta WHERE key = ?", key)) as Row | null | undefined;
    return row ? String(row.value) : null;
  }

  async init(embedding: { model: string; dims: number; chunker?: string }): Promise<void> {
    const signature = `${embedding.model}@${embedding.dims}|${embedding.chunker ?? ""}`;
    if (existsSync(this.path)) {
      // Fast path: already initialized with this recipe, nothing to write, no write lock needed.
      const ready = await this.read(async (db) => {
        try {
          return (
            (await TursoStore.meta(db, "embedding_signature")) === signature &&
            (await TursoStore.meta(db, "schema_version")) === SCHEMA_VERSION
          );
        } catch {
          return false; // no meta table yet
        }
      }).catch(() => false);
      if (ready) return;
    }

    await this.write(async (db) => {
      let storedSignature: string | null = null;
      let storedSchema: string | null = null;
      try {
        storedSignature = await TursoStore.meta(db, "embedding_signature");
        storedSchema = await TursoStore.meta(db, "schema_version");
      } catch {
        // Fresh database: meta table does not exist yet.
      }
      const incompatible =
        (storedSignature !== null && storedSignature !== signature) ||
        (storedSchema !== null && storedSchema !== SCHEMA_VERSION);
      if (incompatible) {
        // Embedding model or schema changed: the index is derived, rebuild it from scratch.
        await db.exec(
          "DROP TABLE IF EXISTS chunks_fts; DROP TABLE IF EXISTS chunks; DROP TABLE IF EXISTS files;",
        );
      }
      const dims = embedding.dims;
      await db.exec(`
        CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS files (
          path TEXT PRIMARY KEY,
          source_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          visibility TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          chunk_count INTEGER NOT NULL,
          indexed_at TEXT NOT NULL,
          fetched_at TEXT NOT NULL,
          ttl_days INTEGER,
          okf TEXT
        );
        CREATE TABLE IF NOT EXISTS chunks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          chunk_key TEXT NOT NULL UNIQUE,
          source_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          visibility TEXT NOT NULL,
          path TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          tokens INTEGER NOT NULL,
          content_hash TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'stable',
          embedding F32_BLOB(${dims})
        );
        CREATE TABLE IF NOT EXISTS chunks_fts (
          chunk_key TEXT NOT NULL,
          title TEXT NOT NULL,
          content TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_chunks_fts ON chunks_fts USING fts (title, content)
          WITH (tokenizer = 'default', weights = '${FTS_WEIGHTS}');
        CREATE INDEX IF NOT EXISTS idx_chunks_path ON chunks (path);
      `);
      if (incompatible) {
        await db.run("INSERT INTO meta (key, value) VALUES ('pending', '[]') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
        await db.run("INSERT INTO meta (key, value) VALUES ('manifest_hash', '') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
      }
      for (const [key, value] of [
        ["embedding_signature", signature],
        ["schema_version", SCHEMA_VERSION],
      ] as const) {
        await db.run(
          "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          key,
          value,
        );
      }
    });
  }

  async close(): Promise<void> {
    // Connections are per call; nothing is held open.
  }

  getMeta(key: string): Promise<string | null> {
    return this.read((db) => TursoStore.meta(db, key));
  }

  setMeta(key: string, value: string): Promise<void> {
    return this.write(async (db) => {
      await db.run(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        key,
        value,
      );
    });
  }

  getFile(path: string): Promise<FileState | null> {
    return this.read(async (db) => {
      const row = (await db.get("SELECT * FROM files WHERE path = ?", path)) as Row | null | undefined;
      return row ? mapFile(row) : null;
    });
  }

  listFiles(): Promise<FileState[]> {
    return this.read(async (db) => {
      const rows = (await db.all("SELECT * FROM files ORDER BY path")) as Row[];
      return rows.map(mapFile);
    });
  }

  replaceFile(file: FileState, chunks: ChunkInput[]): Promise<void> {
    return this.write(async (db) => {
      const txn = db.transactionAsync(async (tx) => {
        await tx.run(
          "DELETE FROM chunks_fts WHERE chunk_key IN (SELECT chunk_key FROM chunks WHERE path = ?)",
          file.path,
        );
        await tx.run("DELETE FROM chunks WHERE path = ?", file.path);
        await tx.run("DELETE FROM files WHERE path = ?", file.path);
        await tx.run(
          `INSERT INTO files (path, source_id, kind, visibility, content_hash, chunk_count, indexed_at, fetched_at, ttl_days, okf)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          file.path,
          file.sourceId,
          file.kind,
          file.visibility,
          file.contentHash,
          file.chunkCount,
          file.indexedAt,
          file.fetchedAt,
          file.ttlDays,
          file.okf ? JSON.stringify(file.okf) : null,
        );
        const insertChunk = await tx.prepare(
          `INSERT INTO chunks (chunk_key, source_id, kind, visibility, path, title, content, tokens, content_hash, status, embedding)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, vector32(?))`,
        );
        const insertFts = await tx.prepare(
          "INSERT INTO chunks_fts (chunk_key, title, content) VALUES (?, ?, ?)",
        );
        for (const chunk of chunks) {
          await insertChunk.run(
            chunk.chunkKey,
            chunk.sourceId,
            chunk.kind,
            chunk.visibility,
            chunk.path,
            chunk.title,
            chunk.content,
            chunk.tokens,
            chunk.contentHash,
            chunk.status ?? "stable",
            JSON.stringify(chunk.embedding),
          );
          await insertFts.run(chunk.chunkKey, chunk.title, chunk.content);
        }
      });
      await txn.immediate();
    });
  }

  touchFile(path: string, fetchedAt: string): Promise<void> {
    return this.write(async (db) => {
      await db.run("UPDATE files SET fetched_at = ? WHERE path = ?", fetchedAt, path);
    });
  }

  deleteFile(path: string): Promise<void> {
    return this.write(async (db) => {
      const txn = db.transactionAsync(async (tx) => {
        await tx.run(
          "DELETE FROM chunks_fts WHERE chunk_key IN (SELECT chunk_key FROM chunks WHERE path = ?)",
          path,
        );
        await tx.run("DELETE FROM chunks WHERE path = ?", path);
        await tx.run("DELETE FROM files WHERE path = ?", path);
      });
      await txn.immediate();
    });
  }

  /** Tokens are quoted and joined with OR; FTS operators in user input never reach the index. */
  private static toFtsQuery(query: string): string | null {
    const tokens = (query.match(/[\p{L}\p{N}_]+/gu) ?? []).slice(0, 32);
    if (tokens.length === 0) return null;
    return tokens.map((token) => `"${token.replace(/"/g, "")}"`).join(" OR ");
  }

  searchLexical(query: string, filter: SearchFilter, limit: number): Promise<LexicalHit[]> {
    const ftsQuery = TursoStore.toFtsQuery(query);
    if (!ftsQuery) return Promise.resolve([]);
    const where: string[] = ["fts_match(f.title, f.content, ?)"];
    const params: any[] = [ftsQuery, ftsQuery];
    if (filter.kind) {
      where.push("c.kind = ?");
      params.push(filter.kind satisfies IndexedKind);
    }
    if (filter.profile === "public") where.push("c.visibility = 'public'");
    if (!filter.includeDeprecated) where.push("c.status NOT IN ('deprecated', 'unknown')");
    params.push(limit);
    return this.read(async (db) => {
      const rows = (await db.all(
        `SELECT f.chunk_key AS chunkKey, fts_score(f.title, f.content, ?) AS score
         FROM chunks_fts f JOIN chunks c ON c.chunk_key = f.chunk_key
         WHERE ${where.join(" AND ")}
         ORDER BY score DESC, f.chunk_key ASC
         LIMIT ?`,
        ...params,
      )) as Row[];
      return rows.map((row) => ({ chunkKey: String(row.chunkKey), score: Number(row.score ?? 0) }));
    });
  }

  searchVector(embedding: number[], filter: SearchFilter, limit: number): Promise<VectorHit[]> {
    const where: string[] = ["embedding IS NOT NULL"];
    const params: any[] = [JSON.stringify(embedding)];
    if (filter.kind) {
      where.push("kind = ?");
      params.push(filter.kind satisfies IndexedKind);
    }
    if (filter.profile === "public") where.push("visibility = 'public'");
    if (!filter.includeDeprecated) where.push("status NOT IN ('deprecated', 'unknown')");
    params.push(limit);
    return this.read(async (db) => {
      const rows = (await db.all(
        `SELECT chunk_key AS chunkKey, vector_distance_cos(embedding, vector32(?)) AS distance
         FROM chunks
         WHERE ${where.join(" AND ")}
         ORDER BY distance ASC, chunk_key ASC
         LIMIT ?`,
        ...params,
      )) as Row[];
      return rows.map((row) => ({ chunkKey: String(row.chunkKey), distance: Number(row.distance) }));
    });
  }

  getChunks(keys: string[]): Promise<StoredChunk[]> {
    if (keys.length === 0) return Promise.resolve([]);
    const placeholders = keys.map(() => "?").join(", ");
    return this.read(async (db) => {
      const rows = (await db.all(
        `SELECT chunk_key, source_id, kind, visibility, path, title, content, tokens, content_hash, status
         FROM chunks WHERE chunk_key IN (${placeholders})`,
        ...keys,
      )) as Row[];
      return rows.map(mapChunk);
    });
  }

  counts(profile: Profile): Promise<{
    files: number;
    chunks: number;
    byKind: Record<string, number>;
    byVisibility: Record<string, number>;
  }> {
    const where = profile === "public" ? " WHERE visibility = 'public'" : "";
    return this.read(async (db) => {
      const filesRow = (await db.get(`SELECT count(*) AS n FROM files${where}`)) as Row;
      const chunksRow = (await db.get(`SELECT count(*) AS n FROM chunks${where}`)) as Row;
      const kindRows = (await db.all(`SELECT kind, count(*) AS n FROM chunks${where} GROUP BY kind`)) as Row[];
      const visibilityRows = (await db.all(
        `SELECT visibility, count(*) AS n FROM chunks${where} GROUP BY visibility`,
      )) as Row[];
      const byKind: Record<string, number> = {};
      for (const row of kindRows) byKind[String(row.kind)] = Number(row.n);
      const byVisibility: Record<string, number> = {};
      for (const row of visibilityRows) byVisibility[String(row.visibility)] = Number(row.n);
      return {
        files: Number(filesRow?.n ?? 0),
        chunks: Number(chunksRow?.n ?? 0),
        byKind,
        byVisibility,
      };
    });
  }
}
