import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as cronSocial } from "@/app/api/cron/social/route";
import { DELETE as disconnectRoute, GET as accountsRoute } from "@/app/api/social/accounts/route";
import { DELETE as deletePostRoute, GET as postsRoute } from "@/app/api/social/posts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as deletionStatus, POST as deletionRoute } from "@/app/api/social/meta/deletion/route";
import { GET as oauthRoute } from "@/app/api/social/oauth/[platform]/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { unseal } from "@/lib/networks/secure";
import { getSession } from "@/lib/session";

// Instagram and Facebook through Facebook Login for Business (config_id), the model Meta offers to new apps.
// Every Meta call is simulated: nothing is published anywhere.

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const bia: Session = { uid: "bia@x.com", email: "bia@x.com", name: "Bia", role: "member" };
const CONFIG = "987654321012345";
const SECRET = "fb-secret";

type Call = { method: string; url: URL; headers: Headers; body: string };
let calls: Call[] = [];
let igStatus = "FINISHED";
let longLived = true;
let expiredToken = false;
let pages: Record<string, unknown>[] = [];
let me = "asid_ana";
let exchangeError: Record<string, unknown> | null = null;
let permissions: { permission: string; status: string }[] | null = null;
let mediaRefusals = 0;
let workerUp = true;

function fake() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const body = req.body ? await req.text() : "";
    calls.push({ method: req.method, url, headers: req.headers, body });
    const h = url.hostname;
    const path = url.pathname;
    if (h === "agendador.example") return workerUp && path === "/agendar" && req.headers.get("authorization") === "Bearer c" ? Response.json({ ok: true }) : new Response("fora", { status: 503 });
    if (h === "zernio.com" && url.pathname.includes("/connect/")) return Response.json({ error: "Payment method required" }, { status: 402 });
    if (h === "zernio.com") return Response.json({ accounts: [], profiles: [{ _id: "zp1", name: "x" }], profile: { _id: "zp1" }, authUrl: "https://zernio.com/auth" });
    if (h !== "graph.facebook.com" && h !== "rupload.facebook.com") return Response.json({}, { status: 404 });
    if (path.endsWith("/oauth/access_token")) {
      if (url.searchParams.get("grant_type") === "fb_exchange_token")
        return longLived ? Response.json({ access_token: "LONG_USER", expires_in: 5183944 }) : Response.json({ error: { message: "not allowed", code: 100 } }, { status: 400 });
      if (exchangeError) return Response.json({ error: exchangeError }, { status: 400 });
      return Response.json({ access_token: "SHORT_USER", token_type: "bearer" });
    }
    if (path.endsWith("/me")) return Response.json({ id: me });
    if (path.endsWith("/me/permissions")) return permissions ? Response.json({ data: permissions }) : Response.json({ error: { message: "unsupported", code: 100 } }, { status: 400 });
    if (path.endsWith("/me/accounts")) return Response.json({ data: pages });
    if (expiredToken) return Response.json({ error: { message: "Error validating access token", type: "OAuthException", code: 190 } }, { status: 400 });
    if (/\/1784\w+\/media$/.test(path)) {
      if (mediaRefusals > 0) {
        mediaRefusals--;
        return Response.json({ error: { message: "Application request limit reached", type: "OAuthException", code: 4 } }, { status: 400 });
      }
      return Response.json({ id: "cont1" });
    }
    if (path.endsWith("/cont1")) return Response.json({ status_code: igStatus });
    if (path.endsWith("/media_publish")) return Response.json({ id: "media9" });
    if (path.endsWith("/media9")) return Response.json({ permalink: "https://www.instagram.com/reel/xyz/" });
    if (path.endsWith("/video_reels")) {
      const p = new URLSearchParams(body);
      return Response.json(p.get("upload_phase") === "start" ? { video_id: "fbv1" } : { success: true });
    }
    if (h === "rupload.facebook.com") return Response.json({ success: true });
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

const igPage = { id: "pg1", name: "Loja da Ana", access_token: "PAGE_TOKEN_1", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "17840000001", username: "ana.loja", name: "Ana Loja", followers_count: 1200 } };
const plainPage = { id: "pg2", name: "Blog", access_token: "PAGE_TOKEN_2", tasks: ["MANAGE"] };

function signed(payload: object, secret = SECRET) {
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const s = createHmac("sha256", secret).update(p).digest("base64url");
  return `${s}.${p}`;
}

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  Object.assign(process.env, {
    AUTH_SECRET: "segredo-de-teste-com-tamanho-suficiente-123",
    SOCIAL_DIRECT: "instagram,facebook",
    META_APP_ID: "fb-app",
    META_APP_SECRET: SECRET,
    META_LOGIN_CONFIG_ID: CONFIG,
  });
  env.zernioKey = "";
  calls = [];
  igStatus = "FINISHED";
  longLived = true;
  expiredToken = false;
  pages = [igPage, plainPage];
  me = "asid_ana";
  exchangeError = null;
  permissions = null;
  mediaRefusals = 0;
  workerUp = true;
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  await setMemberStatus("bia@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(ana);
  fake();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["SOCIAL_SCHEDULER_URL", "SOCIAL_DIRECT", "META_APP_ID", "META_APP_SECRET", "META_LOGIN_CONFIG_ID", "META_IG_CONFIG_ID", "INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "SOCIAL_SCHEDULER", "CRON_SECRET"]) delete process.env[k];
});

describe("Instagram pelo Login do Facebook para Empresas (config_id)", () => {
  it("abre o login da Meta com o ID da configuração, sem pedir escopos soltos", async () => {
    const { authorize } = await connectVia("instagram");
    expect(authorize.origin + authorize.pathname).toBe("https://www.facebook.com/v27.0/dialog/oauth");
    expect(authorize.searchParams.get("config_id")).toBe(CONFIG);
    expect(authorize.searchParams.get("response_type")).toBe("code");
    expect(authorize.searchParams.get("override_default_response_type")).toBe("true");
    expect(authorize.searchParams.get("scope")).toBeNull();
    expect(authorize.searchParams.get("redirect_uri")).toBe("http://localhost/api/social/oauth/instagram");
    expect(authorize.searchParams.get("state")).toBeTruthy();
  });

  it("troca o código (mesma redirect_uri), guarda só o token da Página, criptografado; o token pessoal não fica", async () => {
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/conectado=instagram/);
    const code = calls.find((c) => c.url.pathname.endsWith("/oauth/access_token") && c.url.searchParams.get("code"))!;
    expect(code.url.searchParams.get("redirect_uri")).toBe("http://localhost/api/social/oauth/instagram");
    const accs = await db.list<{ id: string; sealed: string; username: string }>("net-accounts:ana@x.com");
    expect(accs.map((a) => a.id)).toEqual(["ig_17840000001"]); // only the Page with an Instagram professional account
    expect(accs[0].username).toBe("ana.loja");
    expect(accs[0].sealed).not.toContain("PAGE_TOKEN_1");
    const t = unseal<Record<string, unknown>>(accs[0].sealed);
    expect(t).toMatchObject({ access: "PAGE_TOKEN_1", via: "fb", pageId: "pg1", metaUser: "asid_ana" });
    expect(JSON.stringify(t)).not.toContain("LONG_USER");
  });

  it("publica Reels pelo graph.facebook.com com o token da Página e o link temporário do vídeo", async () => {
    await connectVia("instagram");
    calls = [];
    expect((await publish([{ platform: "instagram", accountId: "ig_17840000001" }])).status).toBe(200);
    const create = calls.find((c) => c.url.pathname.endsWith("/17840000001/media"))!;
    expect(create.url.hostname).toBe("graph.facebook.com");
    expect(Object.fromEntries(new URLSearchParams(create.body))).toMatchObject({ media_type: "REELS", video_url: "https://cdn.example.com/v.mp4", access_token: "PAGE_TOKEN_1" });
    expect(calls.some((c) => c.url.hostname === "graph.instagram.com")).toBe(false);
    const [post] = await db.list<{ targets: { state: string; url: string }[] }>("net-posts:ana@x.com");
    expect(post.targets[0]).toMatchObject({ state: "published", url: "https://www.instagram.com/reel/xyz/" });
  });

  it("configuração de usuário do sistema (token que não expira): segue sem a troca por token longo", async () => {
    longLived = false;
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/conectado=instagram/);
  });

  it("sem Instagram profissional vinculado a uma Página: mensagem própria", async () => {
    pages = [plainPage];
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/erro=sem_instagram/);
  });

  it("clientes isolados: a mesma conta não entra em outro Clipo, e um cliente não publica na conta do outro", async () => {
    await connectVia("instagram");
    vi.mocked(getSession).mockResolvedValue(bia);
    me = "asid_bia";
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/erro=outra_conta/);
    calls = [];
    const r = await publish([{ platform: "instagram", accountId: "ig_17840000001" }]);
    expect(r.status).toBe(400);
    expect(calls.some((c) => c.url.pathname.includes("/media"))).toBe(false);
    expect(await db.list("net-accounts:bia@x.com")).toEqual([]);
  });

  it("login removido ou vencido na Meta (código 190): a conta pede reconexão, com mensagem em português", async () => {
    await connectVia("instagram");
    expiredToken = true;
    const r = await publish([{ platform: "instagram", accountId: "ig_17840000001" }]);
    expect((await r.json()).error).toMatch(/expirou ou foi removida/);
    const j = await (await accountsRoute()).json();
    expect(j.accounts[0]).toMatchObject({ id: "ig_17840000001" });
    const [acc] = await db.list<{ needsReconnection?: boolean; sealed: string }>("net-accounts:ana@x.com");
    expect(acc.needsReconnection).toBe(true);
    expect(unseal<{ access: string }>(acc.sealed).access).toBe(""); // token dropped right away
  });

  it("agenda na fila do Clipo; cron e Agenda abertos ao mesmo tempo publicam uma vez só", async () => {
    process.env.SOCIAL_SCHEDULER = "1";
    process.env.CRON_SECRET = "c";
    await connectVia("instagram");
    const when = new Date(Date.now() + 3600_000).toISOString();
    expect((await publish([{ platform: "instagram", accountId: "ig_17840000001" }], { scheduledFor: when })).status).toBe(200);
    expect(calls.some((c) => c.url.pathname.endsWith("/media_publish"))).toBe(false);
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(when) + 1000);
    const cron = () => cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
    await Promise.all([cron(), cron(), cron()]);
    expect(calls.filter((c) => c.url.pathname.endsWith("/17840000001/media")).length).toBe(1);
    expect(calls.filter((c) => c.url.pathname.endsWith("/media_publish")).length).toBe(1);
    await cron();
    expect(calls.filter((c) => c.url.pathname.endsWith("/media_publish")).length).toBe(1);
  });

  it("contêiner já publicado numa tentativa anterior não é publicado de novo", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await connectVia("instagram");
    igStatus = "IN_PROGRESS";
    const p = publish([{ platform: "instagram", accountId: "ig_17840000001" }]);
    await vi.runAllTimersAsync();
    await p;
    vi.useRealTimers();
    igStatus = "PUBLISHED";
    process.env.CRON_SECRET = "c";
    await cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
    expect(calls.some((c) => c.url.pathname.endsWith("/media_publish"))).toBe(false);
    expect((await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com"))[0].targets[0].state).toBe("published");
  });

  it("compatibilidade: sem config_id e com o app antigo do Instagram, continua o login direto do Instagram", async () => {
    delete process.env.META_LOGIN_CONFIG_ID;
    Object.assign(process.env, { INSTAGRAM_APP_ID: "ig-app", INSTAGRAM_APP_SECRET: "ig-secret" });
    const { url } = (await (await connectRoute(new Request("http://localhost/api/social/connect?platform=instagram"))).json()) as { url: string };
    expect(new URL(url).origin).toBe("https://www.instagram.com");
  });
});

describe("Facebook (Páginas) pelo Login do Facebook para Empresas", () => {
  it("usa a configuração e publica Reels na Página com o token dela", async () => {
    const { authorize, location } = await connectVia("facebook");
    expect(authorize.searchParams.get("config_id")).toBe(CONFIG);
    expect(authorize.searchParams.get("scope")).toBeNull();
    expect(location).toMatch(/conectado=facebook/);
    calls = [];
    expect((await publish([{ platform: "facebook", accountId: "fb_pg1" }])).status).toBe(200);
    expect(calls.find((c) => c.url.hostname === "rupload.facebook.com")!.headers.get("authorization")).toBe("OAuth PAGE_TOKEN_1");
  });

  it("configuração própria do Facebook (META_FB_CONFIG_ID) tem prioridade", async () => {
    process.env.META_FB_CONFIG_ID = "111222333444";
    const { authorize } = await connectVia("facebook");
    expect(authorize.searchParams.get("config_id")).toBe("111222333444");
    delete process.env.META_FB_CONFIG_ID;
  });
});

describe("exclusão de dados pedida pela Meta", () => {
  const form = (signedRequest: string) => {
    const f = new FormData();
    f.set("signed_request", signedRequest);
    return new Request("http://localhost/api/social/meta/deletion", { method: "POST", body: f });
  };

  it("assinatura válida: apaga as contas e tokens vindos da pessoa e devolve link e código de confirmação", async () => {
    await connectVia("instagram");
    await connectVia("facebook");
    expect((await db.list("net-accounts:ana@x.com")).length).toBe(3);
    const r = await deletionRoute(form(signed({ algorithm: "HMAC-SHA256", user_id: "asid_ana", issued_at: 1 })));
    const j = (await r.json()) as { url: string; confirmation_code: string };
    expect(j.confirmation_code).toMatch(/^[0-9a-f]{18}$/);
    expect(j.url).toContain(`/api/social/meta/deletion?codigo=${j.confirmation_code}`);
    expect(await db.list("net-accounts:ana@x.com")).toEqual([]);
    const page = await deletionStatus(new Request(j.url));
    expect(page.status).toBe(200);
    expect(await page.text()).toMatch(/concluído/);
  });

  it("assinatura inválida: recusa e não apaga nada", async () => {
    await connectVia("instagram");
    const r = await deletionRoute(form(signed({ algorithm: "HMAC-SHA256", user_id: "asid_ana" }, "outro-segredo")));
    expect(r.status).toBe(400);
    expect((await db.list("net-accounts:ana@x.com")).length).toBe(1);
  });
});

describe("deploy sem as variáveis da Meta (causa do \"Conexão indisponível\")", () => {
  const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };

  it("rede listada em SOCIAL_DIRECT sem credenciais e a alternativa recusando: diz a causa real", async () => {
    for (const k of ["META_APP_ID", "META_APP_SECRET", "META_LOGIN_CONFIG_ID"]) delete process.env[k];
    env.zernioKey = "zk";
    for (const platform of ["instagram", "facebook"]) {
      const r = await connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`));
      const j = await r.json();
      expect(r.status).toBe(503);
      expect(j).toMatchObject({ code: "not_configured", kind: "configuracao" });
      expect(j.error).toMatch(/ainda não está configurada/);
      expect(j.detail).toBeUndefined(); // members never see variable names
    }
    vi.mocked(getSession).mockResolvedValue(admin);
    await setMemberStatus("dono@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    const j = await (await connectRoute(new Request("http://localhost/api/social/connect?platform=instagram"))).json();
    expect(j.detail).toMatch(/META_APP_ID, META_APP_SECRET, META_IG_CONFIG_ID/);
    expect(j.detail).toMatch(/novo deploy/);
    expect(j.detail).toMatch(/Zernio\) também falhou: HTTP 402/);
  });

  it("só falta o ID da configuração do Instagram: aponta exatamente essa variável", async () => {
    delete process.env.META_LOGIN_CONFIG_ID;
    vi.mocked(getSession).mockResolvedValue(admin);
    await setMemberStatus("dono@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    const j = await (await connectRoute(new Request("http://localhost/api/social/connect?platform=instagram"))).json();
    expect(j.detail).toMatch(/faltam META_IG_CONFIG_ID/);
    expect(j.detail).not.toMatch(/META_APP_ID/);
    // Facebook only needs the app: it still opens (classic scope login when its own config is missing)
    const fb = await (await connectRoute(new Request("http://localhost/api/social/connect?platform=facebook"))).json();
    expect(new URL(fb.url).hostname).toBe("www.facebook.com");
  });

  it("IDs separados: Instagram usa META_IG_CONFIG_ID e Facebook usa META_LOGIN_CONFIG_ID", async () => {
    process.env.META_IG_CONFIG_ID = "555666777888";
    const ig = await connectVia("instagram");
    const fb = await connectVia("facebook");
    expect(ig.authorize.searchParams.get("config_id")).toBe("555666777888");
    expect(fb.authorize.searchParams.get("config_id")).toBe(CONFIG);
  });

  it("retorno do login num deploy sem a integração: motivo específico", async () => {
    delete process.env.META_APP_ID;
    const r = await oauthRoute(new Request("http://localhost/api/social/oauth/instagram?code=x&state=y"), { params: Promise.resolve({ platform: "instagram" }) });
    expect(r.headers.get("location")).toMatch(/erro=nao_configurado&rede=instagram/);
  });
});

describe("falha depois da autorização da Meta (retorno ao Clipo)", () => {
  const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };
  const secretRefused = { message: "Error validating client secret.", type: "OAuthException", code: 1, fbtrace_id: "A2eaHqUV7j9zpKiGoxp8Jrq" };

  it("chave secreta do app recusada (o erro real dos logs): motivo próprio; o administrador vê a causa, sem chaves nem códigos", async () => {
    exchangeError = secretRefused;
    vi.mocked(getSession).mockResolvedValue(admin);
    await setMemberStatus("dono@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    for (const platform of ["instagram", "facebook"]) {
      const { location } = await connectVia(platform);
      const q = new URL(location, "http://localhost").searchParams;
      expect(q.get("erro")).toBe("credenciais_app");
      expect(q.get("rede")).toBe(platform);
      expect(q.get("detalhe")).toBe("Error validating client secret. · OAuthException · código 1");
      expect(location).not.toContain(SECRET);
      expect(location).not.toContain("abc"); // the authorization code
    }
    expect(await db.list("net-accounts:dono@x.com")).toEqual([]);
  });

  it("membro comum: só a explicação em português, sem o detalhe técnico", async () => {
    exchangeError = secretRefused;
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/erro=credenciais_app&rede=instagram$/);
  });

  it("redirect_uri diferente da cadastrada: motivo próprio", async () => {
    exchangeError = { message: "Error validating verification code. Please make sure your redirect_uri is identical to the one you used in the OAuth dialog request", type: "OAuthException", code: 100, error_subcode: 36008 };
    const { location } = await connectVia("facebook");
    expect(location).toMatch(/erro=retorno&rede=facebook/);
  });

  it("código já usado ou vencido (voltar e recarregar a página): pede para conectar de novo", async () => {
    exchangeError = { message: "This authorization code has been used.", type: "OAuthException", code: 100, error_subcode: 36009 };
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/erro=sessao/);
  });

  it("o state não pode ser reaproveitado e não serve para outra rede", async () => {
    const { url } = (await (await connectRoute(new Request("http://localhost/api/social/connect?platform=instagram"))).json()) as { url: string };
    const state = encodeURIComponent(new URL(url).searchParams.get("state")!);
    const other = await oauthRoute(new Request(`http://localhost/api/social/oauth/facebook?code=abc&state=${state}`), { params: Promise.resolve({ platform: "facebook" }) });
    expect(other.headers.get("location")).toMatch(/erro=sessao/);
    const ok = await oauthRoute(new Request(`http://localhost/api/social/oauth/instagram?code=abc&state=${state}`), { params: Promise.resolve({ platform: "instagram" }) });
    expect(ok.headers.get("location")).toMatch(/conectado=instagram/);
    const again = await oauthRoute(new Request(`http://localhost/api/social/oauth/instagram?code=abc&state=${state}`), { params: Promise.resolve({ platform: "instagram" }) });
    expect(again.headers.get("location")).toMatch(/erro=sessao/);
  });
});

describe("descoberta das Páginas e do Instagram vinculado (retorno da Meta)", () => {
  const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };
  const all = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement", "pages_manage_posts", "public_profile"];
  const grant = (...names: string[]) => names.map((permission) => ({ permission, status: "granted" }));
  const asAdmin = async () => {
    vi.mocked(getSession).mockResolvedValue(admin);
    await setMemberStatus("dono@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  };
  const detail = (location: string) => new URL(location, "http://localhost").searchParams.get("detalhe") ?? "";

  it("Página sem Instagram vinculado (o caso dos logs): o administrador vê as Páginas recebidas e as permissões", async () => {
    await asAdmin();
    permissions = grant(...all);
    pages = [{ id: "pg9", name: "Clipo", access_token: "PT9", tasks: ["CREATE_CONTENT", "MANAGE"] }];
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/erro=sem_instagram/);
    expect(detail(location)).toContain("Páginas recebidas da Meta: 1 — Clipo (pg9, sem Instagram vinculado)");
    expect(detail(location)).toContain("permissões concedidas: instagram_basic, instagram_content_publish");
    expect(location).not.toContain("PT9");
  });

  it("Instagram ligado nas configurações da Página (connected_instagram_account) também é aceito", async () => {
    pages = [{ id: "pg1", name: "Clipo", access_token: "PAGE_TOKEN_1", tasks: ["CREATE_CONTENT"], connected_instagram_account: { id: "17840000001", username: "clipo.app.4.0" } }];
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/conectado=instagram/);
    const [acc] = await db.list<{ id: string; username: string }>("net-accounts:ana@x.com");
    expect(acc).toMatchObject({ id: "ig_17840000001", username: "clipo.app.4.0" });
  });

  it("permissão de publicar no Instagram não concedida: recusa com a lista do que falta", async () => {
    await asAdmin();
    permissions = [...grant("instagram_basic", "pages_show_list"), { permission: "instagram_content_publish", status: "declined" }];
    const { location } = await connectVia("instagram");
    expect(location).toMatch(/erro=permissao&rede=instagram/);
    expect(detail(location)).toContain("faltam: instagram_content_publish");
    expect(await db.list("net-accounts:dono@x.com")).toEqual([]);
  });

  it("Facebook: guarda a Página (ID, nome e foto), nunca o portfólio; o token é o da Página", async () => {
    permissions = grant(...all);
    pages = [{ id: "pg1", name: "Clipo", access_token: "PAGE_TOKEN_1", tasks: ["CREATE_CONTENT"], picture: { data: { url: "https://scontent.example/clipo.jpg" } }, followers_count: 3 }];
    const { location } = await connectVia("facebook");
    expect(location).toMatch(/conectado=facebook/);
    const accs = await db.list<{ id: string; name: string; avatar: string; sealed: string }>("net-accounts:ana@x.com");
    expect(accs.map((a) => [a.id, a.name, a.avatar])).toEqual([["fb_pg1", "Clipo", "https://scontent.example/clipo.jpg"]]);
    expect(unseal<{ access: string; pageId: string }>(accs[0].sealed)).toMatchObject({ access: "PAGE_TOKEN_1", pageId: "pg1" });
    const accounts = (await (await accountsRoute()).json()).accounts;
    expect(accounts[0]).toMatchObject({ id: "fb_pg1", name: "Clipo", avatar: "https://scontent.example/clipo.jpg" });
  });

  it("Facebook sem pages_manage_posts: não conta como conectado", async () => {
    permissions = grant("pages_show_list", "pages_read_engagement");
    const { location } = await connectVia("facebook");
    expect(location).toMatch(/erro=permissao&rede=facebook/);
    expect(await db.list("net-accounts:ana@x.com")).toEqual([]);
  });

  it("Facebook com Página só de análise (sem criar conteúdo): não conta como conectado; o administrador vê o motivo", async () => {
    await asAdmin();
    pages = [{ id: "pg5", name: "Clipo", access_token: "PT5", tasks: ["ANALYZE"] }];
    const { location } = await connectVia("facebook");
    expect(location).toMatch(/erro=sem_pagina/);
    expect(detail(location)).toContain("Clipo (pg5, tarefas: ANALYZE)");
    expect(await db.list("net-accounts:dono@x.com")).toEqual([]);
  });
});

describe("agendamento automático (navegador fechado)", () => {
  const cron = (auth = "Bearer c") => cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: auth } }));
  const count = (suffix: string) => calls.filter((c) => c.url.pathname.endsWith(suffix)).length;
  const ig = [{ platform: "instagram", accountId: "ig_17840000001" }];
  const at = (ms: number) => vi.spyOn(Date, "now").mockReturnValue(ms);
  const T0 = Date.parse("2026-12-24T12:00:00Z");

  beforeEach(() => {
    process.env.CRON_SECRET = "c";
    delete process.env.SOCIAL_SCHEDULER;
  });

  it("sem agendador funcionando, o Clipo não aceita um horário que ninguém vai cumprir (o administrador vê o motivo)", async () => {
    await connectVia("instagram");
    vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "admin" });
    const r = await publish(ig, { scheduledFor: new Date(Date.now() + 3600_000).toISOString() });
    const j = await r.json();
    expect(r.status).toBe(400);
    expect(j.error).toMatch(/agendamento automático no Instagram ainda não está ativo/);
    expect(j.detail).toMatch(/Cloudflare Worker/);
  });

  it("chamada sem o segredo não liga o agendador", async () => {
    expect((await cron("Bearer errado")).status).toBe(401);
    await connectVia("instagram");
    expect((await publish(ig, { scheduledFor: new Date(Date.now() + 3600_000).toISOString() })).status).toBe(400);
  });

  it("o agendador externo liga o agendamento; na hora marcada (no fuso de Brasília) publica uma vez só, sem ninguém com o Clipo aberto", async () => {
    at(T0);
    await connectVia("instagram");
    expect((await cron()).status).toBe(200); // the Worker beat
    const r = await publish(ig, { scheduledFor: "2026-12-24T18:30:00-03:00" });
    expect(r.status).toBe(200);
    const [post] = await db.list<{ scheduledFor: string }>("net-posts:ana@x.com");
    expect(post.scheduledFor).toBe("2026-12-24T21:30:00.000Z");
    at(Date.parse("2026-12-24T21:25:00Z"));
    await cron();
    expect(count("/media_publish")).toBe(0); // not yet
    at(Date.parse("2026-12-24T21:30:30Z"));
    await Promise.all([cron(), cron()]);
    await cron();
    expect(count("/17840000001/media")).toBe(1);
    expect(count("/media_publish")).toBe(1);
  });

  it("se o agendador parar por mais de 30 minutos, o agendamento volta a ser recusado", async () => {
    at(T0);
    await connectVia("instagram");
    await cron();
    at(T0 + 31 * 60_000);
    expect((await publish(ig, { scheduledFor: new Date(T0 + 3 * 3600_000).toISOString() })).status).toBe(400);
  });

  it("SOCIAL_SCHEDULER=0 desliga mesmo com o agendador chamando", async () => {
    process.env.SOCIAL_SCHEDULER = "0";
    await connectVia("instagram");
    await cron();
    expect((await publish(ig, { scheduledFor: new Date(Date.now() + 3600_000).toISOString() })).status).toBe(400);
  });

  it("limite temporário da Meta: tenta de novo sozinho mais tarde, sem publicar duas vezes", async () => {
    at(T0);
    await connectVia("instagram");
    await cron();
    await publish(ig, { scheduledFor: new Date(T0 + 3600_000).toISOString() });
    mediaRefusals = 1;
    at(T0 + 3600_000 + 1000);
    await cron();
    let [post] = await db.list<{ targets: { state: string; attempts?: number; retryAt?: string; error?: string }[] }>("net-posts:ana@x.com");
    expect(post.targets[0]).toMatchObject({ state: "queued", attempts: 1 });
    expect(post.targets[0].error).toMatch(/Nova tentativa automática em 10 minutos/);
    at(T0 + 3600_000 + 5 * 60_000);
    await cron();
    expect(count("/media_publish")).toBe(0); // waits for retryAt
    at(T0 + 3600_000 + 11 * 60_000);
    await cron();
    await cron();
    [post] = await db.list("net-posts:ana@x.com");
    expect(post.targets[0].state).toBe("published");
    expect(count("/media_publish")).toBe(1);
  });

  it("post atrasado mais de 6 horas (agendador parado) não sai de surpresa: falha com explicação", async () => {
    at(T0);
    await connectVia("instagram");
    await cron();
    await publish(ig, { scheduledFor: new Date(T0 + 3600_000).toISOString() });
    at(T0 + 3600_000 + 7 * 3600_000);
    await cron();
    expect(count("/17840000001/media")).toBe(0);
    const [post] = await db.list<{ targets: { state: string; error?: string }[] }>("net-posts:ana@x.com");
    expect(post.targets[0]).toMatchObject({ state: "failed" });
    expect(post.targets[0].error).toMatch(/agendador do Clipo estava parado/);
  });

  it("Facebook agenda direto no Facebook (sem depender do agendador), com o horário certo", async () => {
    await connectVia("facebook");
    const when = new Date(Date.now() + 2 * 3600_000);
    expect((await publish([{ platform: "facebook", accountId: "fb_pg1" }], { scheduledFor: when.toISOString() })).status).toBe(200);
    const finish = calls.find((c) => c.url.pathname.endsWith("/video_reels") && new URLSearchParams(c.body).get("upload_phase") === "finish")!;
    const q = new URLSearchParams(finish.body);
    expect(q.get("video_state")).toBe("SCHEDULED");
    expect(q.get("scheduled_publish_time")).toBe(String(Math.floor(when.getTime() / 1000)));
    const [post] = await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com");
    expect(post.targets[0].state).toBe("scheduled");
  });
});

describe("agendamento com o Worker gratuito da Cloudflare", () => {
  const ig = [{ platform: "instagram", accountId: "ig_17840000001" }];
  const cron = () => cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
  beforeEach(() => {
    process.env.CRON_SECRET = "c";
    process.env.SOCIAL_SCHEDULER_URL = "https://agendador.example/";
    delete process.env.SOCIAL_SCHEDULER;
  });

  it("o Clipo avisa o horário ao Worker e só aceita o agendamento depois da confirmação", async () => {
    await connectVia("instagram");
    const when = new Date(Date.now() + 3 * 3600_000).toISOString();
    expect((await publish(ig, { scheduledFor: when })).status).toBe(200);
    const reg = calls.find((c) => c.url.hostname === "agendador.example")!;
    expect(reg.url.pathname).toBe("/agendar");
    expect(JSON.parse(reg.body)).toEqual({ at: when });
    expect(reg.body).not.toMatch(/token|caption|Legenda/i); // only a time leaves the Clipo
  });

  it("Worker fora do ar: o agendamento é recusado (nunca fica um post sem quem o envie)", async () => {
    workerUp = false;
    await connectVia("instagram");
    const r = await publish(ig, { scheduledFor: new Date(Date.now() + 3600_000).toISOString() });
    expect(r.status).toBe(400);
    expect(await db.list("net-posts:ana@x.com")).toEqual([]);
  });

  it("a resposta do cron diz ao Worker quando voltar; sem nada pendente, nenhum horário", async () => {
    const T = Date.parse("2026-12-24T12:00:00Z");
    vi.spyOn(Date, "now").mockReturnValue(T);
    await connectVia("instagram");
    await publish(ig, { scheduledFor: "2026-12-24T18:30:00-03:00" });
    expect((await (await cron()).json()).next).toBe("2026-12-24T21:30:00.000Z");
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-24T21:30:10Z"));
    const j = await (await cron()).json();
    expect(j).toMatchObject({ due: 1, next: null });
    expect(calls.filter((c) => c.url.pathname.endsWith("/media_publish"))).toHaveLength(1);
  });

  it("publicar agora não depende do agendador", async () => {
    workerUp = false;
    await connectVia("instagram");
    expect((await publish(ig)).status).toBe(200);
  });
});

describe("vários clientes: cada um só vê e usa as próprias contas", () => {
  const anaPage = { id: "pgA", name: "Loja da Ana", access_token: "TOKEN_ANA", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "1784000000A", username: "ana.loja" } };
  const biaPage = { id: "pgB", name: "Estúdio da Bia", access_token: "TOKEN_BIA", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "1784000000B", username: "bia.estudio" } };
  const as = (who: Session, page: typeof anaPage, asid: string) => {
    vi.mocked(getSession).mockResolvedValue(who);
    pages = [page];
    me = asid;
  };

  beforeEach(async () => {
    as(ana, anaPage, "asid_ana");
    await connectVia("instagram");
    await connectVia("facebook");
    as(bia, biaPage, "asid_bia");
    await connectVia("instagram");
    await connectVia("facebook");
  });

  it("cada cliente tem as próprias contas e os próprios tokens, guardados separados e criptografados", async () => {
    const a = await db.list<{ id: string; sealed: string }>("net-accounts:ana@x.com");
    const b = await db.list<{ id: string; sealed: string }>("net-accounts:bia@x.com");
    expect(a.map((x) => x.id).sort()).toEqual(["fb_pgA", "ig_1784000000A"]);
    expect(b.map((x) => x.id).sort()).toEqual(["fb_pgB", "ig_1784000000B"]);
    expect(a.map((x) => unseal<{ access: string }>(x.sealed).access)).toEqual(["TOKEN_ANA", "TOKEN_ANA"]);
    expect(b.map((x) => unseal<{ access: string }>(x.sealed).access)).toEqual(["TOKEN_BIA", "TOKEN_BIA"]);
  });

  it("a lista de contas de um cliente nunca mostra as do outro", async () => {
    const ids = (await (await accountsRoute()).json()).accounts.map((x: { id: string }) => x.id).sort();
    expect(ids).toEqual(["fb_pgB", "ig_1784000000B"]); // session: Bia
  });

  it("um cliente não publica nem agenda na conta do outro (nenhuma chamada à Meta)", async () => {
    calls = [];
    expect((await publish([{ platform: "instagram", accountId: "ig_1784000000A" }])).status).toBe(400);
    expect((await publish([{ platform: "facebook", accountId: "fb_pgA" }], { scheduledFor: new Date(Date.now() + 2 * 3600_000).toISOString() })).status).toBe(400);
    expect(calls.filter((c) => c.url.hostname.endsWith("facebook.com"))).toHaveLength(0);
  });

  it("mesmo misturando contas, só as próprias recebem o post, com o próprio token", async () => {
    calls = [];
    expect((await publish([{ platform: "instagram", accountId: "ig_1784000000B" }, { platform: "instagram", accountId: "ig_1784000000A" }])).status).toBe(200);
    const created = calls.filter((c) => c.url.pathname.includes("/media") && !c.url.pathname.endsWith("_publish"));
    expect(created.every((c) => !c.url.pathname.includes("1784000000A") && !c.body.includes("TOKEN_ANA"))).toBe(true);
  });

  it("um cliente não vê, não cancela e não desconecta o que é do outro", async () => {
    as(ana, anaPage, "asid_ana");
    await publish([{ platform: "facebook", accountId: "fb_pgA" }], { scheduledFor: new Date(Date.now() + 2 * 3600_000).toISOString() });
    const [anaPost] = await db.list<{ id: string }>("net-posts:ana@x.com");
    vi.mocked(getSession).mockResolvedValue(bia);
    const seen = await (await postsRoute()).json();
    expect(JSON.stringify(seen)).not.toContain(anaPost.id);
    expect((await deletePostRoute(new Request(`http://localhost/api/social/posts?id=${anaPost.id}`, { method: "DELETE" }))).status).toBe(404);
    expect((await disconnectRoute(new Request("http://localhost/api/social/accounts?id=fb_pgA", { method: "DELETE" }))).status).toBe(404);
    expect((await db.list("net-accounts:ana@x.com")).length).toBe(2);
    expect((await db.list("net-posts:ana@x.com")).length).toBe(1);
  });

  it("o pedido de exclusão de dados de um cliente apaga só as contas dele", async () => {
    const f = new FormData();
    const payload = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "asid_bia" })).toString("base64url");
    f.set("signed_request", `${createHmac("sha256", SECRET).update(payload).digest("base64url")}.${payload}`);
    await deletionRoute(new Request("http://localhost/api/social/meta/deletion", { method: "POST", body: f }));
    expect(await db.list("net-accounts:bia@x.com")).toEqual([]);
    expect((await db.list("net-accounts:ana@x.com")).length).toBe(2);
  });
});

describe("Beta: estado real de cada rede na página Conexões", () => {
  const connect = (platform: string) => connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`));

  it("a página recebe o estado de cada rede: YouTube testado, Meta em Beta, TikTok aguardando, outras em breve", async () => {
    const { networks } = await (await accountsRoute()).json();
    expect(networks.youtube).toMatchObject({ stage: "tested", connectable: true });
    expect(networks.instagram).toMatchObject({ stage: "beta", connectable: true });
    expect(networks.instagram.note).toMatch(/Aprovação comercial da Meta e validação com usuários externos pendentes/);
    expect(networks.facebook.stage).toBe("beta");
    expect(networks.tiktok.stage).toBe("review");
    for (const p of ["twitter", "threads", "pinterest"]) expect(networks[p]).toMatchObject({ stage: "soon", connectable: false });
    expect(networks.kwai).toMatchObject({ stage: "unavailable", connectable: false });
  });

  it("redes indisponíveis não abrem login nenhum nem reservam vaga do plano", async () => {
    calls = [];
    for (const p of ["twitter", "threads", "pinterest", "linkedin"]) {
      const r = await connect(p);
      expect(r.status).toBe(409);
      expect((await r.json()).code).toBe("unavailable");
    }
    expect(calls.filter((c) => c.url.hostname === "zernio.com")).toHaveLength(0);
    expect(await db.get("social-pending", "ana@x.com")).toBeNull();
  });

  it("Instagram e Facebook continuam conectando normalmente", async () => {
    expect((await connect("instagram")).status).toBe(200);
    expect((await connect("facebook")).status).toBe(200);
  });
});
