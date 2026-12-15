import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as getPosts } from "@/app/api/social/posts/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };

let created = 0;
let remoteStatus = "scheduled";
let remoteError: unknown = null;
const sentBodies: Record<string, unknown>[] = [];

function fakeZernio() {
  created = 0;
  sentBodies.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname.endsWith("/profiles") && method === "GET") return Response.json({ profiles: [{ _id: "prof", externalId: "x" }] });
    if (url.pathname.endsWith("/profiles") && method === "POST") return Response.json({ profile: { _id: "prof", name: "x" } });
    if (url.pathname.endsWith("/accounts")) return Response.json({ accounts: [{ _id: "acc_tt", platform: "tiktok", username: "ana" }] });
    if (url.pathname.endsWith("/posts") && method === "POST") {
      created++;
      sentBodies.push(JSON.parse(String(init?.body)));
      return Response.json({ post: { _id: `post_${created}`, status: "scheduled" } }, { status: 201 });
    }
    if (url.pathname.endsWith("/posts") && method === "GET")
      return Response.json({
        posts: Array.from({ length: created }, (_, i) => ({
          _id: `post_${i + 1}`,
          status: remoteStatus,
          scheduledFor: "2030-01-10T18:30:00.000Z",
          platforms: [{ platform: "tiktok", status: remoteStatus, errorMessage: remoteError }],
        })),
      });
    return Response.json({}, { status: 404 });
  });
}

const req = (extra: Record<string, unknown> = {}) =>
  new Request("http://localhost/api/social/publish", {
    method: "POST",
    body: JSON.stringify({
      caption: "Legenda",
      tiktokPrivacy: "PUBLIC_TO_EVERYONE",
      title: "Corte",
      videoUrl: "https://store.public.blob.vercel-storage.com/u/x/exports/c1.mp4",
      projectId: "p_proj00001",
      clipId: "c1",
      scheduledFor: "2030-01-10T18:30:00.000Z",
      targets: [{ platform: "tiktok", accountId: "acc_tt" }],
      ...extra,
    }),
  });

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  // members who already have accounts on Zernio have a profile there (reading no longer creates one)
  await db.put("social", "ana@x.com", { profileId: "prof", uid: "ana@x.com" });
  env.zernioKey = "zk_test";
  remoteStatus = "scheduled";
  remoteError = null;
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
  vi.mocked(getSession).mockResolvedValue(ana);
  fakeZernio();
});

describe("publicações duplicadas", () => {
  it("o mesmo envio repetido (clique duplo / nova tentativa de rede) cria um único post", async () => {
    const a = await publishRoute(req({ requestId: "req-abc-12345" }));
    const b = await publishRoute(req({ requestId: "req-abc-12345" }));
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect((await b.json()).replay).toBe(true);
    expect(created).toBe(1);
  });

  it("agendar de novo um corte já agendado na mesma conta é bloqueado com explicação", async () => {
    await publishRoute(req({ requestId: "req-1-aaaaaaaa" }));
    const r = await publishRoute(req({ requestId: "req-2-bbbbbbbb" }));
    expect(r.status).toBe(409);
    const j = await r.json();
    expect(j.code).toBe("duplicate");
    expect(j.error).toMatch(/Cancele o agendamento/);
    expect(created).toBe(1);
  });

  it("depois de uma falha, tentar de novo é permitido", async () => {
    await publishRoute(req({ requestId: "req-1-aaaaaaaa" }));
    remoteStatus = "failed";
    const r = await publishRoute(req({ requestId: "req-2-bbbbbbbb" }));
    expect(r.status).toBe(200);
    expect(created).toBe(2);
  });

  it("já publicado: só envia de novo com confirmação explícita", async () => {
    await publishRoute(req({ requestId: "req-1-aaaaaaaa" }));
    remoteStatus = "published";
    expect((await publishRoute(req({ requestId: "req-2-bbbbbbbb" }))).status).toBe(409);
    expect((await publishRoute(req({ requestId: "req-3-cccccccc", allowDuplicate: true }))).status).toBe(200);
    expect(created).toBe(2);
  });

  it("outro corte do mesmo projeto não é afetado", async () => {
    await publishRoute(req());
    expect((await publishRoute(req({ clipId: "c2" }))).status).toBe(200);
  });
});

describe("TikTok", () => {
  it("usa a privacidade escolhida pelo criador", async () => {
    await publishRoute(req({ tiktokPrivacy: "SELF_ONLY" }));
    expect((sentBodies[0].tiktokSettings as { privacy_level: string }).privacy_level).toBe("SELF_ONLY");
  });

  it("recusa um valor de privacidade inválido", async () => {
    const r = await publishRoute(req({ tiktokPrivacy: "TODO_MUNDO" }));
    expect(r.status).toBe(400);
    expect(created).toBe(0);
  });
});

describe("envios simultâneos do mesmo corte", () => {
  // Regression: two identical requests arriving together (network retry while the first is still sending,
  // two tabs) both passed the replay and duplicate checks before either was recorded.
  it("mesmo requestId ao mesmo tempo: só um post é criado; o outro recebe 'em andamento'", async () => {
    const [a, b] = await Promise.all([publishRoute(req({ requestId: "req-same-12345" })), publishRoute(req({ requestId: "req-same-12345" }))]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const refused = a.status === 409 ? a : b;
    expect((await refused.json()).code).toBe("in_progress");
    expect(created).toBe(1);
  });

  it("duas abas (requestIds diferentes) ao mesmo tempo: só um post é criado", async () => {
    const [a, b] = await Promise.all([publishRoute(req({ requestId: "req-tab-aaaaaaa" })), publishRoute(req({ requestId: "req-tab-bbbbbbb" }))]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(created).toBe(1);
  });

  it("a trava é liberada ao terminar: a nova tentativa com o mesmo requestId devolve o resultado do primeiro envio", async () => {
    await publishRoute(req({ requestId: "req-next-12345" }));
    const again = await publishRoute(req({ requestId: "req-next-12345" }));
    expect(again.status).toBe(200);
    expect((await again.json()).replay).toBe(true);
    expect(created).toBe(1);
  });

  it("a trava é liberada mesmo quando o envio falha: dá para tentar de novo", async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json({ profiles: [{ _id: "prof", externalId: "x" }] }));
    const failing = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (new URL(String(input)).pathname.endsWith("/posts") && init?.method === "POST") return Response.json({ error: "temporário" }, { status: 503 });
      return failing(input, init);
    });
    const first = await publishRoute(req({ requestId: "req-fail-12345" }));
    expect(first.status).toBeGreaterThanOrEqual(400);
    fakeZernio();
    const retry = await publishRoute(req({ requestId: "req-fail-12345" }));
    expect(retry.status).toBe(200);
    expect(created).toBe(1);
  });
});

describe("estados na agenda", () => {
  it("falha da rede chega traduzida e com estado 'failed'", async () => {
    await publishRoute(req());
    remoteStatus = "failed";
    remoteError = "access_token_invalid";
    const j = await (await getPosts()).json();
    expect(j.posts[0].state).toBe("failed");
    expect(j.posts[0].platforms[0].error).toMatch(/TikTok: a autorização expirou/);
  });

  it("agendado com horário passado aparece como processando", async () => {
    await publishRoute(req());
    vi.useFakeTimers({ now: Date.parse("2030-01-10T19:00:00.000Z"), toFake: ["Date"] });
    const j = await (await getPosts()).json();
    vi.useRealTimers();
    expect(j.posts[0].state).toBe("processing");
  });
});
