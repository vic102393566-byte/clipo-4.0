import "server-only";
import { neon } from "@neondatabase/serverless";
import { promises as fs } from "fs";
import path from "path";
import { env } from "./env";

// A tiny document store. In production it is a single Postgres table
// (Neon); locally it is a JSON file so the app runs with zero setup.

type Row = { data: unknown; updated_at: string };

export interface Store {
  readonly kind: "postgres" | "file";
  get<T>(col: string, id: string): Promise<T | null>;
  put<T>(col: string, id: string, data: T): Promise<void>;
  del(col: string, id: string): Promise<void>;
  list<T>(col: string, limit?: number): Promise<T[]>;
  /** Takes a short lock: true for exactly one caller until it expires (prevents double sends). */
  claim?(col: string, id: string, ttlMs: number): Promise<boolean>;
}


function postgresStore(url: string): Store {
  const sql = neon(url);
  let ready: Promise<unknown> | null = null;
  const init = () =>
    (ready ??= sql`CREATE TABLE IF NOT EXISTS kv (
      col text NOT NULL,
      id text NOT NULL,
      data jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (col, id)
    )`);

  return {
    kind: "postgres",
    async get<T>(col: string, id: string) {
      await init();
      const rows = (await sql`SELECT data FROM kv WHERE col = ${col} AND id = ${id}`) as Row[];
      return (rows[0]?.data as T) ?? null;
    },
    async put<T>(col: string, id: string, data: T) {
      await init();
      await sql`INSERT INTO kv (col, id, data, updated_at)
        VALUES (${col}, ${id}, ${JSON.stringify(data)}::jsonb, now())
        ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`;
    },
    async del(col: string, id: string) {
      await init();
      await sql`DELETE FROM kv WHERE col = ${col} AND id = ${id}`;
    },
    async list<T>(col: string, limit = 500) {
      await init();
      const rows = (await sql`SELECT data FROM kv WHERE col = ${col} ORDER BY updated_at DESC LIMIT ${limit}`) as Row[];
      return rows.map((r) => r.data as T);
    },
    async claim(col: string, id: string, ttlMs: number) {
      await init();
      const now = Date.now();
      // one statement: inserts the lock, or takes over an expired one; a live lock returns no row
      const rows = (await sql`INSERT INTO kv (col, id, data, updated_at)
        VALUES (${col}, ${id}, ${JSON.stringify({ exp: now + ttlMs })}::jsonb, now())
        ON CONFLICT (col, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
        WHERE (kv.data->>'exp')::bigint < ${now}
        RETURNING id`) as unknown[];
      return rows.length > 0;
    },
  };
}

type FileShape = Record<string, Record<string, { data: unknown; updatedAt: number }>>;

function fileStore(): Store {
  const file = process.env.VERCEL ? "/tmp/clipo-db.json" : path.join(process.cwd(), ".data", "db.json");
  let cache: FileShape | null = null;
  let queue: Promise<void> = Promise.resolve();

  async function load(): Promise<FileShape> {
    if (cache) return cache;
    try {
      cache = JSON.parse(await fs.readFile(file, "utf8")) as FileShape;
    } catch {
      cache = {};
    }
    return cache;
  }
  function save() {
    queue = queue.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(cache ?? {}, null, 2));
    });
    return queue;
  }

  return {
    kind: "file",
    async get<T>(col: string, id: string) {
      const db = await load();
      return (db[col]?.[id]?.data as T) ?? null;
    },
    async put<T>(col: string, id: string, data: T) {
      const db = await load();
      db[col] ??= {};
      db[col][id] = { data, updatedAt: Date.now() };
      await save();
    },
    async del(col: string, id: string) {
      const db = await load();
      if (db[col]) delete db[col][id];
      await save();
    },
    async list<T>(col: string, limit = 500) {
      const db = await load();
      return Object.values(db[col] ?? {})
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, limit)
        .map((r) => r.data as T);
    },
  };
}

const globalStore = globalThis as unknown as { __clipoStore?: Store };

export const db: Store = (globalStore.__clipoStore ??= env.databaseUrl
  ? postgresStore(env.databaseUrl)
  : fileStore());
