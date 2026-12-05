import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { POST as uploadRoute } from "@/app/api/storage/upload/route";
import { POST as completeRoute } from "@/app/api/storage/complete/route";
import { GET as urlRoute } from "@/app/api/storage/url/route";
import { DELETE as deleteRoute } from "@/app/api/storage/route";
import { GET as adminStorage } from "@/app/api/admin/storage/route";
import { GET as cronRoute } from "@/app/api/cron/storage/route";
import { db } from "@/lib/db";
import { presignGet, presignPut, r2Config } from "@/lib/r2";
import { getSession } from "@/lib/session";
import { GB, reserve, STORAGE_CAP, sweepExpired, usage, RESERVATION_TTL_MS } from "@/lib/storage";

const mem = db as unknown as { reset(): void };
const R2 = {
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "AKIDTEST",
  R2_SECRET_ACCESS_KEY: "secret-test-key-not-real",
  R2_BUCKET_NAME: "clipo",
  R2_ENDPOINT: "https://acc123.r2.cloudflarestorage.com",
};
// fake R2: objects "uploaded" by the browser are put here by the test
const bucket = new Map<string, number>();
const calls: { method: string; url: string }[] = [];

const ana = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" as const };
const bia = { uid: "bia@x.com", email: "bia@x.com", name: "Bia", role: "member" as const };
const json = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });
const up = (body: unknown) => uploadRoute(new Request("http://localhost/api/storage/upload", json(body)));
const done = (reservationId: string) => completeRoute(new Request("http://localhost/api/storage/complete", json({ reservationId })));

beforeEach(() => {
  mem.reset();
  bucket.clear();
  calls.length = 0;
  Object.assign(process.env, R2);
  vi.mocked(getSession).mockResolvedValue(ana);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const key = decodeURIComponent(new URL(req.url).pathname.replace(/^\/clipo\//, ""));
      calls.push({ method: req.method, url: req.url });
      if (req.method === "HEAD") return bucket.has(key) ? new Response(null, { status: 200, headers: { "content-length": String(bucket.get(key)) } }) : new Response(null, { status: 404 });
      if (req.method === "DELETE") {
        bucket.delete(key);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 200 });
    }),
  );
});

async function uploadAs(size: number, type = "video/mp4", kind = "videos") {
  const r = await up({ kind, name: "Minha gravação.mp4", size, type });
  const j = await r.json();
  if (r.ok) bucket.set(j.ref.slice(5), size);
  return { r, j };
}

describe("R2: configuração", () => {
  it("lê as variáveis e aceita endpoint com o bucket no fim", () => {
    expect(r2Config({ ...R2, R2_ENDPOINT: "https://acc123.r2.cloudflarestorage.com/clipo/" } as unknown as NodeJS.ProcessEnv)?.endpoint).toBe("https://acc123.r2.cloudflarestorage.com");
    expect(r2Config({ ...R2, R2_SECRET_ACCESS_KEY: "" } as unknown as NodeJS.ProcessEnv)).toBeNull();
  });

  it("a URL de envio fica presa ao tamanho e ao tipo, expira e não contém o segredo", async () => {
    const cfg = r2Config()!;
    const p = await presignPut(cfg, "u/0123456789abcdef/videos/a.mp4", 1234, "video/mp4", 900);
    const u = new URL(p.url);
    expect(u.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(p.url).not.toContain(R2.R2_SECRET_ACCESS_KEY);
    const g = new URL(await presignGet(cfg, "u/0123456789abcdef/videos/a.mp4", 10 ** 9));
    expect(g.searchParams.get("X-Amz-Expires")).toBe("604800");
  });

  it("recusa chaves fora do padrão gerado pelo servidor", async () => {
    await expect(presignGet(r2Config()!, "u/0123456789abcdef/videos/../../x")).rejects.toThrow();
    await expect(presignGet(r2Config()!, "outra-pasta/a.mp4")).rejects.toThrow();
  });
});

describe("R2: envio direto", () => {
  it("reserva, envia e confirma o tamanho real; o arquivo fica na pasta do usuário", async () => {
    const { r, j } = await uploadAs(5_000_000);
    expect(r.status).toBe(200);
    expect(j.provider).toBe("r2");
    expect(j.ref).toMatch(/^r2:\/\/u\/[a-f0-9]{16}\/videos\/[a-f0-9]{8}-Minha-gravacao\.mp4$/);
    expect(j.uploadUrl).toContain("X-Amz-Signature");
    const c = await done(j.reservationId);
    expect(c.status).toBe(200);
    expect((await usage()).stored).toBe(5_000_000);
  });

  it("recusa a confirmação se o arquivo enviado tem outro tamanho e apaga o que chegou", async () => {
    const { j } = await uploadAs(1000);
    bucket.set(j.ref.slice(5), 999_999);
    expect((await done(j.reservationId)).status).toBe(409);
    expect(bucket.has(j.ref.slice(5))).toBe(false);
    expect((await usage()).total).toBe(0);
  });

  it("recusa formatos fora da lista e arquivos acima do limite", async () => {
    expect((await up({ kind: "videos", name: "x.html", size: 10, type: "text/html" })).status).toBe(415);
    expect((await up({ kind: "videos", name: "x.svg", size: 10, type: "image/svg+xml" })).status).toBe(415);
    expect((await up({ kind: "videos", name: "x.mp4", size: 5 * GB, type: "video/mp4" })).status).toBe(413);
    expect((await up({ kind: "../etc", name: "x.mp4", size: 10, type: "video/mp4" })).status).toBe(400);
  });

  it("conta de demonstração e visitante não enviam", async () => {
    vi.mocked(getSession).mockResolvedValueOnce({ ...ana, role: "demo" });
    expect((await up({ kind: "videos", name: "a.mp4", size: 10, type: "video/mp4" })).status).toBe(403);
    vi.mocked(getSession).mockResolvedValueOnce(null);
    expect((await up({ kind: "videos", name: "a.mp4", size: 10, type: "video/mp4" })).status).toBe(401);
  });

  it("sem R2, o cliente é orientado a usar o Vercel Blob (compatibilidade)", async () => {
    delete process.env.R2_ACCESS_KEY_ID;
    const { env } = await import("@/lib/env");
    env.blobToken = "vercel_blob_rw_x";
    expect(await (await up({ kind: "videos", name: "a.mp4", size: 10, type: "video/mp4" })).json()).toEqual({ provider: "blob" });
    env.blobToken = "";
    expect((await up({ kind: "videos", name: "a.mp4", size: 10, type: "video/mp4" })).status).toBe(503);
  });
});

describe("R2: limite global de 9 GB", () => {
  it("o limite padrão é 9 GB", () => expect(STORAGE_CAP).toBe(9 * GB));

  it("conta envios em andamento e recusa o que passaria do limite", async () => {
    expect((await uploadAs(4 * GB)).r.status).toBe(200); // reservado, ainda não confirmado
    expect((await uploadAs(4 * GB)).r.status).toBe(200);
    const third = await uploadAs(1.5 * GB);
    expect(third.r.status).toBe(507);
    expect(third.j.code).toBe("storage_full");
    expect((await usage()).total).toBe(8 * GB);
  });

  it("envios simultâneos nunca passam do limite juntos", async () => {
    await uploadAs(4 * GB);
    await uploadAs(3 * GB);
    const results = await Promise.all(Array.from({ length: 6 }, () => up({ kind: "videos", name: "a.mp4", size: 1.5 * GB, type: "video/mp4" })));
    const ok = results.filter((r) => r.status === 200).length;
    expect(ok).toBeLessThanOrEqual(1);
    expect((await usage()).total).toBeLessThanOrEqual(STORAGE_CAP);
  });

  it("envio abandonado libera o espaço e o arquivo parcial é apagado", async () => {
    const { j } = await uploadAs(4 * GB);
    const removed = await sweepExpired(Date.now() + RESERVATION_TTL_MS + 1000);
    expect(removed).toBe(1);
    expect(bucket.has(j.ref.slice(5))).toBe(false);
    expect((await usage()).total).toBe(0);
    expect(await reserve(ana.uid, { kind: "videos", name: "b.mp4", size: 4 * GB, type: "video/mp4" })).toBeTruthy();
  });
});

describe("R2: isolamento por usuário", () => {
  it("só o dono gera link temporário, e outro usuário recebe 404", async () => {
    const { j } = await uploadAs(1000);
    await done(j.reservationId);
    const mine = await urlRoute(new Request(`http://localhost/api/storage/url?ref=${encodeURIComponent(j.ref)}`));
    expect(mine.status).toBe(200);
    const { url } = await mine.json();
    expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("3600");
    vi.mocked(getSession).mockResolvedValue(bia);
    expect((await urlRoute(new Request(`http://localhost/api/storage/url?ref=${encodeURIComponent(j.ref)}`))).status).toBe(404);
    expect((await deleteRoute(new Request(`http://localhost/api/storage?ref=${encodeURIComponent(j.ref)}`, { method: "DELETE" }))).status).toBe(404);
    expect(bucket.has(j.ref.slice(5))).toBe(true);
  });

  it("outro usuário não confirma a reserva alheia", async () => {
    const { j } = await uploadAs(1000);
    vi.mocked(getSession).mockResolvedValue(bia);
    expect((await done(j.reservationId)).status).toBe(404);
  });

  it("o dono exclui o arquivo e libera o espaço", async () => {
    const { j } = await uploadAs(1000);
    await done(j.reservationId);
    const r = await deleteRoute(new Request(`http://localhost/api/storage?ref=${encodeURIComponent(j.ref)}`, { method: "DELETE" }));
    expect(r.status).toBe(200);
    expect(bucket.has(j.ref.slice(5))).toBe(false);
    expect((await usage()).stored).toBe(0);
  });
});

describe("R2: monitoramento", () => {
  it("painel só para administradores, sem chaves nem nomes de arquivo", async () => {
    const { j } = await uploadAs(1000);
    await done(j.reservationId);
    expect((await adminStorage(new Request("http://localhost/api/admin/storage"))).status).toBe(403);
    vi.mocked(getSession).mockResolvedValue({ ...ana, role: "admin" });
    const r = await adminStorage(new Request("http://localhost/api/admin/storage"));
    const text = await r.clone().text();
    const body = await r.json();
    expect(body.stored).toBe(1000);
    expect(body.level).toBe("ok");
    expect(body.ops.classA).toBeGreaterThan(0);
    expect(text).not.toContain(R2.R2_SECRET_ACCESS_KEY);
    expect(text).not.toContain("gravacao");
  });

  it("o job diário exige o CRON_SECRET", async () => {
    process.env.CRON_SECRET = "cron-test";
    expect((await cronRoute(new Request("http://localhost/api/cron/storage"))).status).toBe(401);
    expect((await cronRoute(new Request("http://localhost/api/cron/storage", { headers: { authorization: "Bearer cron-test" } }))).status).toBe(200);
    delete process.env.CRON_SECRET;
    expect((await cronRoute(new Request("http://localhost/api/cron/storage", { headers: { authorization: "Bearer undefined" } }))).status).toBe(401);
  });
});
