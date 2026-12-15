import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as cronSocial } from "@/app/api/cron/social/route";
import { GET as accountsRoute } from "@/app/api/social/accounts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as oauthRoute } from "@/app/api/social/oauth/[platform]/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { GET as creatorRoute } from "@/app/api/social/tiktok/creator/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { seal, unseal } from "@/lib/networks/secure";
import { getSession } from "@/lib/session";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };

type Call = { method: string; url: URL; headers: Headers; body: string };
let calls: Call[] = [];
let igStatus = "FINISHED";
const pages = [
  { id: "pg1", name: "Loja da Ana", access_token: "PAGE_TOKEN_1", tasks: ["CREATE_CONTENT"] },
  { id: "pg2", name: "Blog", access_token: "PAGE_TOKEN_2", tasks: ["MANAGE"] },
  { id: "pg3", name: "Outra", access_token: "PAGE_TOKEN_3", tasks: ["CREATE_CONTENT"] },
];
let tiktokInitError: string | null = null;
let tiktokCreatorError: string | null = null;
let tiktokCreatorExtra: Record<string, unknown> = {};
let tiktokRefreshN = 0;

function fake() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const body = req.body ? await req.text() : "";
    calls.push({ method: req.method, url, headers: req.headers, body });
    const h = url.hostname;
    // Instagram Login
    if (h === "api.instagram.com") return Response.json({ access_token: "IG_SHORT", user_id: 17841, permissions: "instagram_business_basic,instagram_business_content_publish" });
    if (h === "graph.instagram.com" && url.pathname === "/access_token") return Response.json({ access_token: "IG_LONG", expires_in: 5183944 });
    if (h === "graph.instagram.com" && url.pathname.endsWith("/me")) return Response.json({ user_id: "17841", username: "ana.ig", name: "Ana", account_type: "MEDIA_CREATOR", followers_count: 900 });
    if (h === "graph.instagram.com" && url.pathname.endsWith("/17841/media")) return Response.json({ id: "cont1" });
    if (h === "graph.instagram.com" && url.pathname.endsWith("/cont1")) return Response.json({ status_code: igStatus });
    if (h === "graph.instagram.com" && url.pathname.endsWith("/media_publish")) return Response.json({ id: "media9" });
    if (h === "graph.instagram.com" && url.pathname.endsWith("/media9")) return Response.json({ permalink: "https://www.instagram.com/reel/abc/" });
    // Facebook
    if (h === "graph.facebook.com" && url.pathname.endsWith("/oauth/access_token"))
      return Response.json(url.searchParams.get("grant_type") === "fb_exchange_token" ? { access_token: "FB_LONG_USER", expires_in: 5183944 } : { access_token: "FB_SHORT_USER" });
    if (h === "graph.facebook.com" && url.pathname.endsWith("/me/accounts")) return Response.json({ data: pages });
    if (h === "graph.facebook.com" && url.pathname.endsWith("/video_reels")) {
      const p = new URLSearchParams(body);
      return Response.json(p.get("upload_phase") === "start" ? { video_id: "fbv1", upload_url: "https://rupload.facebook.com/video-upload/v27.0/fbv1" } : { success: true });
    }
    if (h === "rupload.facebook.com") return Response.json({ success: true });
    // TikTok
    if (h === "open.tiktokapis.com" && url.pathname === "/v2/oauth/token/") {
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "refresh_token") tiktokRefreshN++;
      return Response.json({ access_token: `TT_ACCESS_${tiktokRefreshN}`, refresh_token: `TT_REFRESH_${tiktokRefreshN}`, expires_in: 7200, refresh_expires_in: 15552000, open_id: "tt_open_1", scope: "user.info.basic,video.publish,video.upload" });
    }
    if (h === "open.tiktokapis.com" && url.pathname === "/v2/user/info/") return Response.json({ data: { user: { open_id: "tt_open_1", display_name: "Ana TT", username: "anatt" } }, error: { code: "ok" } });
    if (h === "open.tiktokapis.com" && url.pathname === "/v2/post/publish/creator_info/query/")
      return tiktokCreatorError
        ? Response.json({ error: { code: tiktokCreatorError, message: "x", log_id: "L2" } }, { status: 403 })
        : Response.json({ data: { creator_nickname: "Ana no TikTok", creator_username: "anatt", privacy_level_options: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"], comment_disabled: false, duet_disabled: true, stitch_disabled: false, max_video_post_duration_sec: 600, ...tiktokCreatorExtra }, error: { code: "ok" } });
    if (h === "open.tiktokapis.com" && url.pathname === "/v2/post/publish/video/init/")
      return tiktokInitError ? Response.json({ error: { code: tiktokInitError, message: "x", log_id: "L1" } }, { status: 403 }) : Response.json({ data: { publish_id: "pub_1" }, error: { code: "ok" } });
    if (h === "open.tiktokapis.com" && url.pathname === "/v2/post/publish/status/fetch/") return Response.json({ data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [7123] }, error: { code: "ok" } });
    if (h === "cdn.example.com") return new Response(new Uint8Array(10), { headers: { "content-length": "10" } });
    return Response.json({}, { status: 404 });
  });
}

async function connectVia(platform: string) {
  const { url } = (await (await connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`))).json()) as { url: string };
  const state = new URL(url).searchParams.get("state")!;
  const r = await oauthRoute(new Request(`http://localhost/api/social/oauth/${platform}?code=abc&state=${encodeURIComponent(state)}`), { params: Promise.resolve({ platform }) });
  return { authorize: new URL(url), location: r.headers.get("location") ?? "" };
}
const publish = (targets: { platform: string; accountId: string }[], extra: Record<string, unknown> = {}) =>
  publishRoute(new Request("http://localhost/api/social/publish", { method: "POST", body: JSON.stringify({ caption: "Legenda", title: "Corte", videoUrl: "https://cdn.example.com/v.mp4", clipId: "c1", projectId: "p_proj00001", targets, ...extra }) }));

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  Object.assign(process.env, {
    AUTH_SECRET: "segredo-de-teste-com-tamanho-suficiente-123",
    SOCIAL_DIRECT: "instagram,facebook,tiktok",
    INSTAGRAM_APP_ID: "ig-app",
    INSTAGRAM_APP_SECRET: "ig-secret",
    META_APP_ID: "fb-app",
    META_APP_SECRET: "fb-secret",
    TIKTOK_CLIENT_KEY: "awtestclientkey01",
    TIKTOK_CLIENT_SECRET: "tt-secret",
  });
  env.zernioKey = "";
  calls = [];
  igStatus = "FINISHED";
  tiktokInitError = null;
  tiktokCreatorError = null;
  tiktokCreatorExtra = {};
  tiktokRefreshN = 0;
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(ana);
  fake();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["SOCIAL_DIRECT", "INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "META_APP_ID", "META_APP_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "SOCIAL_SCHEDULER", "CRON_SECRET"]) delete process.env[k];
});

describe("Instagram oficial (Instagram Login, conta profissional)", () => {
  it("conecta com os escopos de publicação e guarda o token de 60 dias criptografado", async () => {
    const { authorize, location } = await connectVia("instagram");
    expect(authorize.origin + authorize.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(authorize.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_content_publish");
    expect(location).toMatch(/conectado=instagram/);
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    expect(acc.id).toBe("ig_17841");
    expect(acc.sealed).not.toContain("IG_LONG");
    expect(unseal<{ access: string }>(acc.sealed).access).toBe("IG_LONG");
  });

  it("publica Reels: contêiner com o link do vídeo, espera o processamento e publica", async () => {
    await connectVia("instagram");
    const r = await publish([{ platform: "instagram", accountId: "ig_17841" }]);
    expect(r.status).toBe(200);
    const create = calls.find((c) => c.url.pathname.endsWith("/17841/media"))!;
    expect(Object.fromEntries(new URLSearchParams(create.body))).toMatchObject({ media_type: "REELS", video_url: "https://cdn.example.com/v.mp4", caption: "Legenda" });
    expect(calls.some((c) => c.url.pathname.endsWith("/media_publish"))).toBe(true);
    const [post] = await db.list<{ targets: { state: string; url: string }[] }>("net-posts:ana@x.com");
    expect(post.targets[0]).toMatchObject({ state: "published", url: "https://www.instagram.com/reel/abc/" });
  });

  it("vídeo ainda processando: fica em processamento e o cron conclui depois", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await connectVia("instagram");
    igStatus = "IN_PROGRESS";
    const p = publish([{ platform: "instagram", accountId: "ig_17841" }]);
    await vi.runAllTimersAsync();
    expect((await p).status).toBe(200);
    vi.useRealTimers();
    expect((await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com"))[0].targets[0].state).toBe("processing");
    igStatus = "FINISHED";
    process.env.CRON_SECRET = "c";
    await cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
    expect((await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com"))[0].targets[0].state).toBe("published");
  });

  it("agendar sem o cron frequente ativo é recusado com explicação; com ele, entra na fila e sai na hora", async () => {
    await connectVia("instagram");
    const when = new Date(Date.now() + 3600_000).toISOString();
    const no = await publish([{ platform: "instagram", accountId: "ig_17841" }], { scheduledFor: when });
    expect(no.status).toBe(400);
    expect((await no.json()).error).toMatch(/agendamento automático no Instagram ainda não está ativo/);
    process.env.SOCIAL_SCHEDULER = "1";
    calls = [];
    expect((await publish([{ platform: "instagram", accountId: "ig_17841" }], { scheduledFor: when })).status).toBe(200);
    expect(calls.some((c) => c.url.hostname === "graph.instagram.com")).toBe(false); // nothing sent before the time
    process.env.CRON_SECRET = "c";
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(when) + 1000);
    await cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
    expect(calls.some((c) => c.url.pathname.endsWith("/media_publish"))).toBe(true);
  });

  it("token perto de vencer é renovado (o Instagram não renova token vencido)", async () => {
    await connectVia("instagram");
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    const t = unseal<Record<string, unknown>>(acc.sealed);
    await db.put("net-accounts:ana@x.com", acc.id, { ...acc, sealed: seal({ ...t, expiresAt: Date.now() + 3 * 86_400_000, issuedAt: Date.now() - 50 * 86_400_000 }) });
    await publish([{ platform: "instagram", accountId: "ig_17841" }]);
    expect(calls.some((c) => c.url.pathname === "/refresh_access_token")).toBe(true);
  });
});

describe("Facebook oficial (Páginas)", () => {
  it("conecta Páginas com permissão de publicar, até o limite do plano", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    const { authorize, location } = await connectVia("facebook");
    expect(authorize.searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,pages_manage_posts");
    expect(location).toMatch(/conectado=facebook/);
    const j = await (await accountsRoute()).json();
    expect(j.accounts.map((a: { id: string }) => a.id)).toEqual(["fb_pg1"]); // Criador: 1 of the 3 Pages
    const [acc] = await db.list<{ sealed: string; id: string }>("net-accounts:ana@x.com");
    expect(unseal<{ access: string }>(acc.sealed).access).toMatch(/^PAGE_TOKEN_/); // Page token, not the user token
  });

  it("publica Reels pelo link do vídeo e agenda pelo próprio Facebook", async () => {
    await connectVia("facebook");
    expect((await publish([{ platform: "facebook", accountId: "fb_pg1" }])).status).toBe(200);
    const up = calls.find((c) => c.url.hostname === "rupload.facebook.com")!;
    expect(up.headers.get("file_url")).toBe("https://cdn.example.com/v.mp4");
    expect(up.headers.get("authorization")).toBe("OAuth PAGE_TOKEN_1");
    let fin = new URLSearchParams(calls.filter((c) => c.url.pathname.endsWith("/video_reels")).at(-1)!.body);
    expect(fin.get("video_state")).toBe("PUBLISHED");
    calls = [];
    const when = Date.now() + 2 * 86_400_000;
    await publish([{ platform: "facebook", accountId: "fb_pg1" }], { scheduledFor: new Date(when).toISOString(), clipId: "c2" });
    fin = new URLSearchParams(calls.filter((c) => c.url.pathname.endsWith("/video_reels")).at(-1)!.body);
    expect(fin.get("video_state")).toBe("SCHEDULED");
    expect(Number(fin.get("scheduled_publish_time"))).toBe(Math.floor(when / 1000));
  });

  it("agendamento além de 29 dias é recusado antes de enviar", async () => {
    await connectVia("facebook");
    const r = await publish([{ platform: "facebook", accountId: "fb_pg1" }], { scheduledFor: new Date(Date.now() + 40 * 86_400_000).toISOString() });
    expect(r.status).toBe(400);
    expect(calls.some((c) => c.url.pathname.endsWith("/video_reels"))).toBe(false);
  });
});

describe("TikOk oficial (Content Posting API, Direct Post)".replace("TikOk", "TikTok"), () => {
  // the official TikTok app awaits approval: only administrators connect it (lib/network-status.ts)
  beforeEach(() => vi.mocked(getSession).mockResolvedValue({ ...ana, role: "admin" }));

  it("membro comum não conecta enquanto o TikTok não aprova o app (nada é reservado)", async () => {
    vi.mocked(getSession).mockResolvedValue(ana);
    const r = await connectRoute(new Request("http://localhost/api/social/connect?platform=tiktok"));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/Aguardando a aprovação do TikTok/);
  });

  it("conecta com os escopos de publicação", async () => {
    const { authorize, location } = await connectVia("tiktok");
    expect(authorize.origin + authorize.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(authorize.searchParams.get("scope")).toBe("user.info.basic,video.publish,video.upload");
    expect(location).toMatch(/conectado=tiktok/);
  });

  it("consulta o criador, respeita a privacidade escolhida e envia pelo link (PULL_FROM_URL)", async () => {
    await connectVia("tiktok");
    const r = await publish([{ platform: "tiktok", accountId: "tt_tt_open_1" }], { tiktokPrivacy: "SELF_ONLY", tiktok: { comment: true, duet: true, stitch: false, yourBrand: false, branded: false } });
    expect(r.status).toBe(200);
    const init = JSON.parse(calls.find((c) => c.url.pathname === "/v2/post/publish/video/init/")!.body);
    // comment turned on by the creator; duet asked for but disabled in the account → off; stitch not turned on → off
    expect(init.post_info).toMatchObject({ privacy_level: "SELF_ONLY", disable_comment: false, disable_duet: true, disable_stitch: true, brand_organic_toggle: false, brand_content_toggle: false });
    expect(init.source_info).toEqual({ source: "PULL_FROM_URL", video_url: "https://cdn.example.com/v.mp4" });
    expect((await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com"))[0].targets[0].state).toBe("published");
  });

  it("app ainda não auditado: erro do TikTok explicado em português", async () => {
    await connectVia("tiktok");
    tiktokInitError = "unaudited_client_can_only_post_to_private_accounts";
    const r = await publish([{ platform: "tiktok", accountId: "tt_tt_open_1" }], { tiktokPrivacy: "PUBLIC_TO_EVERYONE" });
    expect((await r.json()).error).toMatch(/ainda não foi auditado pelo TikTok/);
  });

  describe("Diretrizes de Compartilhamento de Conteúdo do TikTok", () => {
    const tt = [{ platform: "tiktok", accountId: "tt_tt_open_1" }];
    const none = { comment: false, duet: false, stitch: false, yourBrand: false, branded: false };

    it("a tela lê o criador ao abrir: apelido, opções de privacidade da conta, interações desativadas e duração máxima", async () => {
      await connectVia("tiktok");
      const r = await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=tt_tt_open_1"));
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
      const [c] = (await r.json()).creators;
      expect(c).toMatchObject({ nickname: "Ana no TikTok", privacyOptions: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"], comment: true, duet: false, stitch: true, maxDurationSec: 600, canPost: true });
    });

    it("conta de outra pessoa (ou inexistente) não é consultada", async () => {
      await connectVia("tiktok");
      const r = await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=tt_outra_conta"));
      expect(r.status).toBe(404);
    });

    it("criador que não pode postar agora: a tela recebe o aviso e o envio é interrompido", async () => {
      await connectVia("tiktok");
      tiktokCreatorError = "spam_risk_too_many_posts";
      const [c] = (await (await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=tt_tt_open_1"))).json()).creators;
      expect(c.canPost).toBe(false);
      expect(c.reason).toMatch(/limitou novas publicações/);
      const r = await publish(tt, { tiktokPrivacy: "SELF_ONLY", tiktok: none });
      expect((await r.json()).error).toMatch(/limitou novas publicações/);
      expect(calls.some((x) => x.url.pathname === "/v2/post/publish/video/init/")).toBe(false);
    });

    it("sem escolhas (cliente antigo): nenhuma interação ligada e nenhuma divulgação", async () => {
      await connectVia("tiktok");
      await publish(tt, { tiktokPrivacy: "SELF_ONLY" });
      const init = JSON.parse(calls.find((x) => x.url.pathname === "/v2/post/publish/video/init/")!.body);
      expect(init.post_info).toMatchObject({ disable_comment: true, disable_duet: true, disable_stitch: true, brand_organic_toggle: false, brand_content_toggle: false });
    });

    it("divulgação comercial chega ao TikTok: sua marca e conteúdo de marca", async () => {
      await connectVia("tiktok");
      await publish(tt, { tiktokPrivacy: "PUBLIC_TO_EVERYONE", tiktok: { ...none, yourBrand: true, branded: true } });
      const init = JSON.parse(calls.find((x) => x.url.pathname === "/v2/post/publish/video/init/")!.body);
      expect(init.post_info).toMatchObject({ brand_organic_toggle: true, brand_content_toggle: true, privacy_level: "PUBLIC_TO_EVERYONE" });
    });

    it("conteúdo de marca com 'Só eu' é recusado antes de enviar", async () => {
      await connectVia("tiktok");
      const r = await publish(tt, { tiktokPrivacy: "SELF_ONLY", tiktok: { ...none, branded: true } });
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatch(/conteúdo de marca não pode ser privada/);
      expect(calls.some((x) => x.url.pathname === "/v2/post/publish/video/init/")).toBe(false);
    });

    it("vídeo mais longo que o máximo da conta não é enviado", async () => {
      await connectVia("tiktok");
      tiktokCreatorExtra = { max_video_post_duration_sec: 60 };
      const r = await publish(tt, { tiktokPrivacy: "SELF_ONLY", tiktok: none, durationSec: 75 });
      expect((await r.json()).error).toMatch(/até 60 s/);
      expect(calls.some((x) => x.url.pathname === "/v2/post/publish/video/init/")).toBe(false);
    });

    it("opções do TikTok com tipo errado são recusadas", async () => {
      await connectVia("tiktok");
      const r = await publish(tt, { tiktokPrivacy: "SELF_ONLY", tiktok: { comment: "sim" } });
      expect(r.status).toBe(400);
      expect((await r.json()).code).toBe("tiktok_options");
    });
  });

  it("renovação guarda o NOVO refresh token (o antigo deixa de valer)", async () => {
    await connectVia("tiktok");
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    await db.put("net-accounts:ana@x.com", acc.id, { ...acc, sealed: seal({ ...unseal<Record<string, unknown>>(acc.sealed), expiresAt: Date.now() - 1 }) });
    await publish([{ platform: "tiktok", accountId: "tt_tt_open_1" }], { tiktokPrivacy: "SELF_ONLY" });
    const [after] = await db.list<{ sealed: string }>("net-accounts:ana@x.com");
    expect(unseal<{ refresh: string }>(after.sealed).refresh).toBe("TT_REFRESH_1");
  });
});
