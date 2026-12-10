import type { Store } from "@/lib/db";

/** In-memory stand-in for the kv store used by the server code. */
export function memoryDb(): Store & { reset(): void; dump(): Record<string, Record<string, unknown>> } {
  let data: Record<string, Record<string, unknown>> = {};
  return {
    kind: "file",
    async get<T>(col: string, id: string) {
      return (structuredClone(data[col]?.[id]) as T) ?? null;
    },
    async put<T>(col: string, id: string, value: T) {
      (data[col] ??= {})[id] = structuredClone(value);
    },
    async del(col: string, id: string) {
      delete data[col]?.[id];
    },
    async list<T>(col: string, limit = 500) {
      return Object.values(data[col] ?? {}).slice(0, limit).map((v) => structuredClone(v) as T);
    },
    // atomic like the Postgres version: the check and the write happen in the same tick
    async claim(col: string, id: string, ttlMs: number) {
      const cur = data[col]?.[id] as { exp: number } | undefined;
      if (cur && cur.exp > Date.now()) return false;
      (data[col] ??= {})[id] = { exp: Date.now() + ttlMs };
      return true;
    },
    reset() {
      data = {};
    },
    dump() {
      return data;
    },
  };
}
