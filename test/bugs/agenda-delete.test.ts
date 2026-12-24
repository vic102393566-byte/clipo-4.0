import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { DELETE as deleteRoute, GET as postsRoute } from "@/app/api/social/posts/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { savePost, type DirectPost, type DirectTarget } from "@/lib/networks/store";
import { getSession } from "@/lib/session";

// Agenda: deleting failed records, canceling scheduled posts not sent yet and clearing old failures in bulk.
// A record removal never deletes the video, the project or a post already on a network, and each member
// only reaches their own records.

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member", amr: "google" };
const bia: Session = { uid: "bia@x.com", email: "bia@x.com", name: "Bia", role: "member", amr: "google" };
const DAY = 86_400_000;
let fetches: string[] = [];

const target = (state: DirectTarget["state"], extra: Partial<DirectTarget> = {}): DirectTarget => ({ platform: "tiktok", accountId: "tt_ana", state, ...extra }) as DirectTarget;
async function post(id: string, uid: string, targets: DirectTarget[], at: number): Promise<DirectPost> {
  const p: DirectPost = { id, uid, title: "Corte", caption: "Legenda", videoRef: "r2://u/0123456789abcdef/exports/c1.mp4", scheduledFor: new Date(at).toISOString(), createdAt: new Date(at - DAY).toISOString(), targets };
  await savePost(p);
  // the Clipo record of the same post (used by the reports)
  await db.put(`posts:${uid}`, id, { id, title: "Corte", caption: "Legenda", videoUrl: p.videoRef, targets: [{ platform: "tiktok", accountId: "tt_ana" }], scheduledFor: p.scheduledFor, createdAt: p.createdAt, projectId: "p_proj00001", clipId: "c1" });
  return p;
}
const del = (q: string) => deleteRoute(new Request(`http://localhost/api/social/posts?${q}`, { method: "DELETE" }));
const ids = async () => ((await (await postsRoute()).json()).posts as { id: string }[]).map((p) => p.id).sort();

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  Object.assign(process.env, { AUTH_SECRET: "segredo-de-teste-com-tamanho-suficiente-123", SOCIAL_DIRECT: "tiktok", TIKTOK_CLIENT_KEY: "awofficialkey0001", TIKTOK_CLIENT_SECRET: "official-secret" });
  env.zernioKey = "";
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  await setMemberStatus("bia@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(ana);
  fetches = [];
  // no network or storage call may happen when a record is removed
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    fetches.push(String(input instanceof Request ? input.url : input));
    return Response.json({}, { status: 500 });
  });
});
afterEach(() => vi.restoreAllMocks());

describe("excluir registros da Agenda", () => {
  it("publicação com falha: excluir apaga só o registro (sem chamar rede nem armazenamento)", async () => {
    await post("np_falha00001", "ana@x.com", [target("failed", { error: "recusado" })], Date.now() - DAY);
    expect(await ids()).toEqual(["np_falha00001"]);
    const r = await del("id=np_falha00001");
    expect(r.status).toBe(200);
    expect((await r.json()).removed).toBe("deleted");
    expect(await ids()).toEqual([]);
    expect(await db.get("posts:ana@x.com", "np_falha00001")).toBeNull();
    expect(fetches).toEqual([]);
  });

  it("agendamento ainda não enviado: cancelar e excluir tira da fila (não será publicado)", async () => {
    await post("np_agenda0001", "ana@x.com", [target("queued")], Date.now() + 3 * DAY);
    expect(await db.get("net-due", "np_agenda0001")).not.toBeNull();
    const r = await del("id=np_agenda0001");
    expect((await r.json()).removed).toBe("canceled");
    expect(await db.get("net-due", "np_agenda0001")).toBeNull();
    expect(await ids()).toEqual([]);
    expect(fetches).toEqual([]);
  });

  it("parcial (publicado numa rede, falhou noutra): some da Agenda, mas o post publicado não é tocado", async () => {
    await post("np_parcial001", "ana@x.com", [target("published", { remoteId: "v_123", url: "https://tiktok.com/@ana/video/123" }), target("failed", { platform: "youtube", accountId: "yt_ana" } as Partial<DirectTarget>)], Date.now() - DAY);
    const r = await del("id=np_parcial001");
    expect((await r.json()).removed).toBe("hidden");
    expect(await ids()).toEqual([]);
    // the post record (published part) is kept for the reports and the network was never called
    expect(await db.get("net-posts:ana@x.com", "np_parcial001")).not.toBeNull();
    expect(await db.get("posts:ana@x.com", "np_parcial001")).not.toBeNull();
    expect(fetches).toEqual([]);
  });

  it("publicado ou em envio: recusa (excluir no app da rede / aguardar)", async () => {
    await post("np_publicado1", "ana@x.com", [target("published", { remoteId: "v_1" })], Date.now() - DAY);
    await post("np_enviando01", "ana@x.com", [target("processing")], Date.now() - 60_000);
    expect((await del("id=np_publicado1")).status).toBe(409);
    expect((await del("id=np_enviando01")).status).toBe(409);
    expect(await db.get("net-posts:ana@x.com", "np_publicado1")).not.toBeNull();
    expect(await db.get("net-posts:ana@x.com", "np_enviando01")).not.toBeNull();
  });

  it("cada usuário só exclui os próprios registros", async () => {
    await post("np_daana0001", "ana@x.com", [target("failed")], Date.now() - DAY);
    vi.mocked(getSession).mockResolvedValue(bia);
    expect((await del("id=np_daana0001")).status).toBe(404);
    expect((await del("falhas=0")).status).toBe(200);
    expect(await db.get("net-posts:ana@x.com", "np_daana0001")).not.toBeNull();
    expect(await db.get("posts:ana@x.com", "np_daana0001")).not.toBeNull();
  });

  it("limpar falhas antigas em massa: só as falhas completas além do período; agendados, parciais e recentes ficam", async () => {
    await post("np_velha00001", "ana@x.com", [target("failed")], Date.now() - 10 * DAY);
    await post("np_velha00002", "ana@x.com", [target("failed")], Date.now() - 30 * DAY);
    await post("np_recente001", "ana@x.com", [target("failed")], Date.now() - DAY);
    await post("np_agenda0002", "ana@x.com", [target("queued")], Date.now() + DAY);
    await post("np_parcial002", "ana@x.com", [target("published", { remoteId: "v_9" }), target("failed", { platform: "youtube", accountId: "yt_ana" } as Partial<DirectTarget>)], Date.now() - 20 * DAY);
    const r = await del("falhas=7");
    const j = await r.json();
    expect(j.removed).toBe(2);
    expect(j.ids.sort()).toEqual(["np_velha00001", "np_velha00002"]);
    expect(await ids()).toEqual(["np_agenda0002", "np_parcial002", "np_recente001"]);
    // "todas as falhas" also clears the recent one, never the scheduled or the partial post
    expect((await (await del("falhas=0")).json()).removed).toBe(1);
    expect(await ids()).toEqual(["np_agenda0002", "np_parcial002"]);
    expect(fetches).toEqual([]);
  });

  it("período inválido e pedido sem alvo são recusados", async () => {
    expect((await del("falhas=-1")).status).toBe(400);
    expect((await del("falhas=abc")).status).toBe(400);
    expect((await del("")).status).toBe(400);
  });

  it("sem login: 401", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await del("id=np_x")).status).toBe(401);
    expect((await del("falhas=0")).status).toBe(401);
  });
});

describe("integração parceira (Zernio)", () => {
  let zcalls: { method: string; path: string }[] = [];
  let list: unknown[] = [];
  beforeEach(async () => {
    env.zernioKey = "zk_test";
    // Ana already has her partner profile (Bia has none: her list is empty)
    await db.put("social", "ana@x.com", { profileId: "prof_ana", uid: "ana@x.com" });
    zcalls = [];
    vi.restoreAllMocks();
    vi.mocked(getSession).mockResolvedValue(ana);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const method = init?.method ?? "GET";
      zcalls.push({ method, path: url.pathname });
      if (url.pathname.endsWith("/profiles") && method === "GET") return Response.json({ profiles: [] });
      if (url.pathname.endsWith("/profiles") && method === "POST") return Response.json({ profile: { _id: "prof_1", name: "x" } });
      if (url.pathname.endsWith("/accounts")) return Response.json({ accounts: [] });
      if (url.pathname.endsWith("/posts") && method === "GET") return Response.json({ posts: list });
      if (url.pathname.includes("/posts/") && method === "DELETE") return Response.json({ ok: true });
      return Response.json({}, { status: 404 });
    });
  });

  it("falha: some da Agenda sem pedir exclusão ao parceiro (nada publicado é tocado)", async () => {
    list = [{ _id: "post_f1", status: "failed", scheduledFor: new Date(Date.now() - 2 * DAY).toISOString(), platforms: [{ platform: "tiktok", status: "failed", errorMessage: "x" }] }];
    const r = await del("id=post_f1");
    expect(r.status).toBe(200);
    expect((await r.json()).removed).toBe("hidden");
    expect(zcalls.some((c) => c.method === "DELETE")).toBe(false);
    expect(await ids()).toEqual([]);
  });

  it("agendado: cancela no parceiro (comportamento atual preservado)", async () => {
    list = [{ _id: "post_s1", status: "scheduled", scheduledFor: new Date(Date.now() + 2 * DAY).toISOString(), platforms: [{ platform: "tiktok", status: "scheduled" }] }];
    const r = await del("id=post_s1");
    expect((await r.json()).removed).toBe("canceled");
    expect(zcalls.filter((c) => c.method === "DELETE").map((c) => c.path.replace("/api/v1", ""))).toEqual(["/posts/post_s1"]);
  });

  it("publicado: recusa e não pede exclusão", async () => {
    list = [{ _id: "post_p1", status: "published", publishedAt: new Date(Date.now() - DAY).toISOString(), scheduledFor: new Date(Date.now() - DAY).toISOString(), platforms: [{ platform: "tiktok", status: "published" }] }];
    expect((await del("id=post_p1")).status).toBe(409);
    expect(zcalls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("post de outro perfil: não encontrado", async () => {
    list = [];
    expect((await del("id=post_alheio")).status).toBe(404);
    expect(zcalls.some((c) => c.method === "DELETE")).toBe(false);
  });
});
