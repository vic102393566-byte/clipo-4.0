import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as cronSocial } from "@/app/api/cron/social/route";
import { GET as mediaRoute } from "@/app/api/social/media/[token]/route";
import { DELETE as disconnectRoute, GET as accountsRoute } from "@/app/api/social/accounts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as oauthRoute } from "@/app/api/social/oauth/[platform]/route";
import { DELETE as deletePostRoute } from "@/app/api/social/posts/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { makeState, mediaToken, readState, seal, unseal } from "@/lib/networks/secure";
import { getSession } from "@/lib/session";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const bia: Session = { uid: "bia@x.com", email: "bia@x.com", name: "Bia", role: "member" };
const as = (s: Session) => vi.mocked(getSession).mockResolvedValue(s);
const REFRESH = "1//refresh-token-secreto";

type Call = { method: string; url: URL; headers: Headers; body: string | null; size: number };
let calls: Call[] = [];
let grantScope = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
let channelId = "UCana";
let refreshFails = false;
let zernioAccounts: { _id: string; platform: string; username: string; createdAt: string }[] = [];

function fakeNetworks() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), { ...init, ...(init?.body instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit);
    const url = new URL(req.url);
    let body: string | null = null;
    let size = 0;
    if (req.body) {
      const buf = new Uint8Array(await req.arrayBuffer());
      size = buf.length;
      body = size < 5000 ? new TextDecoder().decode(buf) : null;
    }
    calls.push({ method: req.method, url, headers: req.headers, body, size });
    if (url.hostname === "oauth2.googleapis.com" && url.pathname === "/token") {
      const p = new URLSearchParams(body ?? "");
      if (p.get("grant_type") === "refresh_token") {
        if (refreshFails) return Response.json({ error: "invalid_grant" }, { status: 400 });
        return Response.json({ access_token: "ya29.renovado", expires_in: 3599 });
      }
      return Response.json({ access_token: "ya29.novo", refresh_token: REFRESH, expires_in: 3599, scope: grantScope });
    }
    if (url.hostname === "oauth2.googleapis.com" && url.pathname === "/revoke") return new Response("");
    if (url.hostname === "www.googleapis.com" && url.pathname === "/youtube/v3/channels")
      return Response.json({ items: [{ id: channelId, snippet: { title: "Canal da Ana", customUrl: "@ana", thumbnails: { default: { url: "https://yt3.ggpht.com/a.jpg" } } }, statistics: { subscriberCount: "1200" } }] });
    if (url.hostname === "www.googleapis.com" && url.searchParams.get("upload_id") === "abc") return Response.json({ id: "vid123", status: { uploadStatus: "uploaded" } });
    if (url.hostname === "www.googleapis.com" && url.pathname === "/upload/youtube/v3/videos") return new Response("", { headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc" } });
    if (url.hostname === "cdn.example.com") return new Response(new Uint8Array(8000), { headers: { "content-type": "video/mp4", "content-length": "8000" } });
    // Zernio
    const path = url.pathname.replace("/api/v1", "");
    if (path === "/profiles" && req.method === "GET") return Response.json({ profiles: [] });
    if (path === "/profiles" && req.method === "POST") return Response.json({ profile: { _id: "prof_1", name: "x" } });
    if (path === "/accounts") return Response.json({ accounts: zernioAccounts });
    if (path.startsWith("/connect/")) return Response.json({ authUrl: "https://zernio.example/connect" });
    if (path === "/posts" && req.method === "POST") return Response.json({ post: { _id: "zpost_1", status: "scheduled" } });
    if (path === "/posts" && req.method === "GET") return Response.json({ posts: [] });
    return Response.json({}, { status: 404 });
  });
}

const connect = () => connectRoute(new Request("http://localhost/api/social/connect?platform=youtube"));
async function authorize(s = ana) {
  const r = await connect();
  const { url } = (await r.json()) as { url: string };
  const state = new URL(url).searchParams.get("state")!;
  return oauthRoute(new Request(`http://localhost/api/social/oauth/youtube?code=abc&state=${encodeURIComponent(state)}`), { params: Promise.resolve({ platform: "youtube" }) }).then((res) => {
    void s;
    return res;
  });
}
const publish = (extra: Record<string, unknown>) =>
  publishRoute(
    new Request("http://localhost/api/social/publish", {
      method: "POST",
      body: JSON.stringify({ caption: "Legenda do corte", title: "Corte", videoUrl: "https://cdn.example.com/v.mp4", projectId: "p_proj00001", clipId: "c1", youtubePrivacy: "public", youtubeMadeForKids: false, targets: [{ platform: "youtube", accountId: "yt_UCana" }], ...extra }),
    }),
  );

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  // members who already have accounts on Zernio have a profile there (reading no longer creates one)
  await db.put("social", "ana@x.com", { profileId: "prof", uid: "ana@x.com" });
  await db.put("social", "bia@x.com", { profileId: "prof_1", uid: "bia@x.com" });
  process.env.AUTH_SECRET = "segredo-de-teste-com-tamanho-suficiente-123";
  process.env.SOCIAL_DIRECT = "youtube";
  process.env.YOUTUBE_CLIENT_ID = "cliente.apps.googleusercontent.com";
  process.env.YOUTUBE_CLIENT_SECRET = "segredo-oauth";
  delete process.env.YOUTUBE_DAILY_UPLOADS;
  env.zernioKey = "zk_test";
  calls = [];
  grantScope = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
  channelId = "UCana";
  refreshFails = false;
  zernioAccounts = [];
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
  await setMemberStatus("bia@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
  as(ana);
  fakeNetworks();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["SOCIAL_DIRECT", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_DAILY_UPLOADS", "SOCIAL_SCHEDULER"]) delete process.env[k];
});

describe("chaveamento entre Zernio e integração oficial", () => {
  it("desativada por padrão: YouTube continua pela Zernio", async () => {
    delete process.env.SOCIAL_DIRECT;
    expect((await (await connect()).json()).url).toBe("https://zernio.example/connect");
  });

  it("ativada mas sem credenciais: continua pela Zernio", async () => {
    delete process.env.YOUTUBE_CLIENT_SECRET;
    expect((await (await connect()).json()).url).toBe("https://zernio.example/connect");
  });

  it("ativada: login oficial do Google com escopos mínimos, acesso offline e estado assinado", async () => {
    const u = new URL((await (await connect()).json()).url);
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("prompt")).toBe("consent");
    expect(u.searchParams.get("redirect_uri")).toBe("http://localhost/api/social/oauth/youtube");
    expect(readState(u.searchParams.get("state")!)?.uid).toBe("ana@x.com");
  });
});

describe("conexão do canal (OAuth)", () => {
  it("salva o canal com tokens criptografados e mostra junto das contas da Zernio", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    zernioAccounts = [{ _id: "z_tt", platform: "tiktok", username: "ana", createdAt: "2026-01-01T00:00:00Z" }];
    const r = await authorize();
    expect(r.headers.get("location")).toMatch(/\/conexoes\?conectado=youtube$/);
    const raw = JSON.stringify(await db.list("net-accounts:ana@x.com"));
    expect(raw).not.toContain(REFRESH);
    expect(raw).not.toContain("ya29.novo");
    const j = await (await accountsRoute()).json();
    expect(j.accounts.map((a: { id: string }) => a.id)).toEqual(["z_tt", "yt_UCana"]);
    expect(j).toMatchObject({ used: 2, limit: 3, remaining: 1 });
  });

  it("estado de outro usuário, reaproveitado ou adulterado é recusado", async () => {
    const r = await connect();
    const state = new URL((await r.json()).url).searchParams.get("state")!;
    const call = (st: string) => oauthRoute(new Request(`http://localhost/api/social/oauth/youtube?code=abc&state=${encodeURIComponent(st)}`), { params: Promise.resolve({ platform: "youtube" }) });
    as(bia);
    expect((await call(state)).headers.get("location")).toMatch(/erro=sessao/);
    as(ana);
    expect((await call(state)).headers.get("location")).toMatch(/conectado=youtube/);
    expect((await call(state)).headers.get("location")).toMatch(/erro=sessao/); // single use
    expect((await call(state.slice(0, -2) + "xx")).headers.get("location")).toMatch(/erro=sessao/);
  });

  it("sem a permissão de envio de vídeos, não conecta", async () => {
    grantScope = "https://www.googleapis.com/auth/youtube.readonly";
    expect((await authorize()).headers.get("location")).toMatch(/erro=permissao/);
    expect(await db.list("net-accounts:ana@x.com")).toEqual([]);
  });

  it("limite do plano conferido de novo ao salvar; a autorização é revogada", async () => {
    zernioAccounts = [
      { _id: "z_tt", platform: "tiktok", username: "a", createdAt: "2026-01-01T00:00:00Z" },
      { _id: "z_ig", platform: "instagram", username: "a", createdAt: "2026-01-02T00:00:00Z" },
    ];
    const state = makeState("ana@x.com", "youtube").state;
    await db.put("net-state", readState(state)!.nonce, { uid: "ana@x.com", exp: Date.now() + 60_000 });
    const r = await oauthRoute(new Request(`http://localhost/api/social/oauth/youtube?code=abc&state=${encodeURIComponent(state)}`), { params: Promise.resolve({ platform: "youtube" }) });
    expect(r.headers.get("location")).toMatch(/erro=limite/);
    expect(calls.some((c) => c.url.pathname === "/revoke")).toBe(true);
    expect(await db.list("net-accounts:ana@x.com")).toEqual([]);
  });

  it("um canal pertence a um só cliente", async () => {
    await authorize();
    as(bia);
    expect((await authorize(bia)).headers.get("location")).toMatch(/erro=outra_conta/);
  });

  it("desconectar revoga no Google e apaga os tokens", async () => {
    await authorize();
    const r = await disconnectRoute(new Request("http://localhost/api/social/accounts?id=yt_UCana", { method: "DELETE" }));
    expect(r.status).toBe(200);
    expect(calls.filter((c) => c.url.pathname === "/revoke")).toHaveLength(1);
    expect(await db.list("net-accounts:ana@x.com")).toEqual([]);
    as(bia);
    expect((await authorize(bia)).headers.get("location")).toMatch(/conectado=youtube/); // freed
  });
});

describe("publicação oficial no YouTube", () => {
  beforeEach(async () => {
    await authorize();
    calls = [];
  });

  it("publica agora: envio retomável, vídeo público, bytes enviados pelo servidor", async () => {
    const r = await publish({});
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j.post._id).toMatch(/^np_/);
    const init = calls.find((c) => c.url.pathname === "/upload/youtube/v3/videos" && !c.url.searchParams.has("upload_id"))!;
    expect(init.url.searchParams.get("uploadType")).toBe("resumable");
    expect(init.headers.get("x-upload-content-length")).toBe("8000");
    expect(JSON.parse(init.body!)).toMatchObject({ snippet: { title: "Corte", description: "Legenda do corte" }, status: { privacyStatus: "public", selfDeclaredMadeForKids: false } });
    expect(calls.find((c) => c.url.searchParams.get("upload_id") === "abc")!.size).toBe(8000);
    const posts = await db.list<{ targets: { state: string; url: string }[] }>("net-posts:ana@x.com");
    expect(posts[0].targets[0]).toMatchObject({ state: "published", url: "https://youtu.be/vid123" });
  });

  it("agenda pelo próprio YouTube: privado com publishAt; cancelar exige o YouTube Studio", async () => {
    const when = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const j = await (await publish({ scheduledFor: when })).json();
    const init = calls.find((c) => c.url.pathname === "/upload/youtube/v3/videos" && !c.url.searchParams.has("upload_id"))!;
    expect(JSON.parse(init.body!).status).toEqual({ privacyStatus: "private", publishAt: when, selfDeclaredMadeForKids: false });
    expect(j.post.status).toBe("scheduled");
    const del = await deletePostRoute(new Request(`http://localhost/api/social/posts?id=${j.post._id}`, { method: "DELETE" }));
    expect(del.status).toBe(409);
    expect((await del.json()).error).toMatch(/YouTube Studio/);
  });

  it("mesmo corte na mesma conta não é enviado de novo sem confirmação", async () => {
    expect((await publish({})).status).toBe(200);
    const again = await publish({});
    expect(again.status).toBe(409);
    expect(calls.filter((c) => c.url.pathname === "/upload/youtube/v3/videos" && !c.url.searchParams.has("upload_id"))).toHaveLength(1);
  });

  it("token vencido é renovado antes do envio", async () => {
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    const t = unseal<Record<string, unknown>>(acc.sealed);
    await db.put("net-accounts:ana@x.com", acc.id, { ...acc, sealed: seal({ ...t, expiresAt: Date.now() - 1000 }) });
    expect((await publish({})).status).toBe(200);
    expect(calls.find((c) => c.url.pathname === "/upload/youtube/v3/videos")!.headers.get("authorization")).toBe("Bearer ya29.renovado");
  });

  it("autorização revogada: a conta pede reconexão e o erro é claro", async () => {
    refreshFails = true;
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    await db.put("net-accounts:ana@x.com", acc.id, { ...acc, sealed: seal({ ...unseal<Record<string, unknown>>(acc.sealed), expiresAt: Date.now() - 1000 }) });
    const r = await publish({});
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/Reconecte o canal/);
    expect((await (await accountsRoute()).json()).accounts[0].healthy).toBe(false);
  });

  it("limite diário de envios do projeto: mensagem clara, sem chamar o YouTube", async () => {
    process.env.YOUTUBE_DAILY_UPLOADS = "1";
    expect((await publish({})).status).toBe(200);
    calls = [];
    const r = await publish({ clipId: "c2" });
    expect((await r.json()).error).toMatch(/limite diário de envios ao YouTube/);
    expect(calls.some((c) => c.url.pathname === "/upload/youtube/v3/videos")).toBe(false);
  });

  it("outra cliente não publica no canal da Ana", async () => {
    as(bia);
    const r = await publish({});
    expect(r.status).toBe(400);
    expect(calls.some((c) => c.url.hostname === "www.googleapis.com")).toBe(false);
  });

  it("publicação mista: TikTok pela Zernio e YouTube oficial, dois registros", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    zernioAccounts = [{ _id: "z_tt", platform: "tiktok", username: "ana", createdAt: "2026-01-01T00:00:00Z" }];
    const j = await (
      await publish({ tiktokPrivacy: "SELF_ONLY", targets: [{ platform: "tiktok", accountId: "z_tt" }, { platform: "youtube", accountId: "yt_UCana" }] })
    ).json();
    const ids: string[] = j.records.map((r: { id: string }) => r.id);
    expect(ids).toHaveLength(2);
    expect(ids).toContain("zpost_1");
    expect(ids.some((id) => id.startsWith("np_"))).toBe(true);
    const zSent = calls.find((c) => c.url.pathname.endsWith("/posts") && c.method === "POST")!;
    expect(JSON.parse(zSent.body!).platforms.map((p: { platform: string }) => p.platform)).toEqual(["tiktok"]);
  });

  it("a plataforma vem da conta, não do pedido", async () => {
    await publish({ tiktokPrivacy: "SELF_ONLY", targets: [{ platform: "tiktok", accountId: "yt_UCana" }] });
    expect(calls.some((c) => c.url.pathname === "/upload/youtube/v3/videos" && !c.url.searchParams.has("upload_id"))).toBe(true);
  });
});

describe("segurança das integrações", () => {
  it("tokens criptografados não abrem com chave errada", () => {
    const s = seal({ access: "x" });
    expect(unseal<{ access: string }>(s).access).toBe("x");
    process.env.AUTH_SECRET = "outra-chave-qualquer-com-tamanho-suficiente";
    expect(() => unseal(s)).toThrow();
  });

  it("estado expirado é recusado", () => {
    const { state } = makeState("ana@x.com", "youtube", {}, Date.now() - 11 * 60_000);
    expect(readState(state)).toBeNull();
  });

  it("link de mídia só serve exportações, com assinatura válida", async () => {
    const bad = mediaToken("u/0123456789abcdef/videos/original.mp4", 60_000);
    expect((await mediaRoute(new Request("http://localhost"), { params: Promise.resolve({ token: bad }) })).status).toBe(404);
    expect((await mediaRoute(new Request("http://localhost"), { params: Promise.resolve({ token: "forjado.abc" }) })).status).toBe(404);
  });

  it("cron dos envios exige o segredo", async () => {
    process.env.CRON_SECRET = "cron-secreto";
    expect((await cronSocial(new Request("http://localhost/api/cron/social"))).status).toBe(401);
    expect((await cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer cron-secreto" } }))).status).toBe(200);
    delete process.env.CRON_SECRET;
  });
});

describe("revogação na própria rede (política de dados do YouTube)", () => {
  it("tokens apagados na hora; conta esquecida após alguns dias", async () => {
    await authorize();
    refreshFails = true;
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    await db.put("net-accounts:ana@x.com", acc.id, { ...acc, sealed: seal({ ...unseal<Record<string, unknown>>(acc.sealed), expiresAt: Date.now() - 1000 }) });
    await publish({});
    const [after] = await db.list<{ sealed: string; reconnectSince: string }>("net-accounts:ana@x.com");
    expect(unseal<{ access: string; refresh?: string }>(after.sealed)).toEqual({ access: "" });
    const later = Date.parse(after.reconnectSince) + 7 * 86_400_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    const { listDirect } = await import("@/lib/networks/store");
    expect(await listDirect("ana@x.com", later)).toEqual([]);
    expect(await db.get("net-owner", "youtube:UCana")).toBeNull();
  });
});

describe("verificação diária das autorizações (política dos Serviços de API do YouTube)", () => {
  type Acc = { needsReconnection?: boolean; checkedAt?: string; name: string; followers: number | null; sealed: string };
  const account = () => db.get<Acc>("net-accounts:ana@x.com", "yt_UCana");

  it("renova o token e atualiza nome, foto e inscritos do canal uma vez por dia", async () => {
    await authorize();
    const { recheckDirect } = await import("@/lib/networks/hub");
    const now = Date.now();
    calls = [];
    expect(await recheckDirect(now)).toMatchObject({ checked: 1, refused: 0 });
    expect(calls.some((c) => c.url.pathname === "/token")).toBe(true);
    expect(calls.some((c) => c.url.pathname === "/youtube/v3/channels")).toBe(true);
    const a = await account();
    expect(a?.checkedAt).toBe(new Date(now).toISOString());
    expect(a?.followers).toBe(1200);
    expect(unseal<{ access: string; refresh: string }>(a!.sealed)).toMatchObject({ access: "ya29.renovado", refresh: REFRESH });
    // the same day: nothing is asked of Google again
    calls = [];
    expect(await recheckDirect(now + 3_600_000)).toMatchObject({ checked: 0 });
    expect(calls).toHaveLength(0);
  });

  it("autorização revogada no Google: tokens apagados na hora e a conta inteira em até 7 dias", async () => {
    await authorize();
    refreshFails = true;
    const { recheckDirect } = await import("@/lib/networks/hub");
    const now = Date.now();
    expect(await recheckDirect(now)).toMatchObject({ refused: 1 });
    const a = await account();
    expect(a?.needsReconnection).toBe(true);
    expect(unseal<{ access: string; refresh?: string }>(a!.sealed)).toEqual({ access: "" });
    await recheckDirect(now + 6 * 86_400_000 + 60_000);
    expect(await account()).toBeNull();
    expect(await db.get("net-owner", "youtube:UCana")).toBeNull();
  });

  it("falha temporária do Google não desconecta o canal", async () => {
    await authorize();
    vi.mocked(globalThis.fetch).mockImplementation(async () => Response.json({ error: "backendError" }, { status: 503 }));
    const { recheckDirect } = await import("@/lib/networks/hub");
    expect(await recheckDirect(Date.now())).toMatchObject({ failed: 1, refused: 0 });
    expect((await account())?.needsReconnection).toBeFalsy();
  });
});

describe("escolhas do criador no YouTube (Funcionalidade Mínima Exigida e conteúdo para crianças)", () => {
  beforeEach(async () => {
    await authorize();
    calls = [];
  });
  const uploadInit = () => calls.find((c) => c.url.pathname === "/upload/youtube/v3/videos" && !c.url.searchParams.has("upload_id"));

  it("sem a visibilidade escolhida, nada é enviado e a mensagem pede a escolha", async () => {
    const r = await publish({ youtubePrivacy: undefined });
    const j = await r.json();
    expect(r.status).toBe(400);
    expect(j.code).toBe("youtube_privacy");
    expect(j.error).toMatch(/público, não listado ou privado/);
    expect(uploadInit()).toBeUndefined();
  });

  it("sem a resposta sobre conteúdo para crianças, nada é enviado (o Clipo não presume)", async () => {
    for (const kids of [undefined, "não", null]) {
      const r = await publish({ youtubeMadeForKids: kids });
      expect(r.status).toBe(400);
      expect((await r.json()).code).toBe("youtube_kids");
    }
    expect(uploadInit()).toBeUndefined();
  });

  it.each([
    ["unlisted", true],
    ["private", false],
    ["public", true],
  ] as const)("envia ao YouTube exatamente a visibilidade (%s) e a declaração (%s) escolhidas", async (privacy, kids) => {
    const r = await publish({ youtubePrivacy: privacy, youtubeMadeForKids: kids });
    expect(r.status).toBe(200);
    expect(JSON.parse(uploadInit()!.body!).status).toEqual({ privacyStatus: privacy, selfDeclaredMadeForKids: kids });
    const [post] = await db.list<{ youtubePrivacy: string; youtubeMadeForKids: boolean }>("net-posts:ana@x.com");
    expect(post).toMatchObject({ youtubePrivacy: privacy, youtubeMadeForKids: kids });
  });

  it("agendado: privado até o horário e público depois; não listado ou privado agendado é recusado com explicação", async () => {
    const when = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const bad = await publish({ scheduledFor: when, youtubePrivacy: "unlisted" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe("youtube_privacy_schedule");
    expect(uploadInit()).toBeUndefined();
    const ok = await publish({ scheduledFor: when, youtubePrivacy: "public", youtubeMadeForKids: true });
    expect(ok.status).toBe(200);
    expect(JSON.parse(uploadInit()!.body!).status).toEqual({ privacyStatus: "private", publishAt: when, selfDeclaredMadeForKids: true });
  });

  it("valor de visibilidade desconhecido é recusado", async () => {
    const r = await publish({ youtubePrivacy: "todo mundo" });
    expect((await r.json()).code).toBe("youtube_privacy");
  });
});
