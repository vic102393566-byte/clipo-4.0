import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as cronSocial } from "@/app/api/cron/social/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as oauthRoute } from "@/app/api/social/oauth/[platform]/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { GET as deletionStatus, POST as deletionRoute } from "@/app/api/social/threads/deletion/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { networkStatus } from "@/lib/network-status";
import { diagnose } from "@/lib/networks/diagnose";
import { recheckDirect } from "@/lib/networks/hub";
import { littleText } from "@/lib/networks/providers/linkedin";
import { seal, unseal } from "@/lib/networks/secure";
import { getSession } from "@/lib/session";

const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };
const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
// larger than Number.MAX_SAFE_INTEGER: must survive as text
const TH_USER = "17841400123456789012";
const VIDEO = 3 * 1024 * 1024 + 7;

type Call = { method: string; url: URL; headers: Headers; body: string; size: number; form?: FormData };
let calls: Call[] = [];
let container = "FINISHED";
let media = "succeeded";
let boards: { id: string; name: string }[] = [];

function fake() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const isForm = (req.headers.get("content-type") ?? "").startsWith("multipart/form-data");
    const form = isForm ? await req.clone().formData() : undefined;
    const buf = req.body ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array(0);
    const body = isForm ? "" : new TextDecoder().decode(buf);
    calls.push({ method: req.method, url, headers: req.headers, body, size: buf.length, form });
    const h = url.hostname;
    const p = url.pathname;
    // Threads
    if (h === "graph.threads.net" && p === "/oauth/access_token") return new Response(`{"access_token":"TH_SHORT","user_id":${TH_USER}}`, { headers: { "content-type": "application/json" } });
    if (h === "graph.threads.net" && p === "/access_token") return Response.json({ access_token: "TH_LONG", token_type: "bearer", expires_in: 5183944 });
    if (h === "graph.threads.net" && p === "/refresh_access_token") return Response.json({ access_token: "TH_RENEWED", expires_in: 5183944 });
    if (h === "graph.threads.net" && p === "/v1.0/me") return new Response(`{"id":"${TH_USER}","username":"ana.lima","name":"Ana Lima","threads_profile_picture_url":"https://cdn.threads.test/a.jpg"}`);
    if (h === "graph.threads.net" && p === `/v1.0/${TH_USER}/threads`) return new Response(`{"id":"17900000000000000011"}`);
    if (h === "graph.threads.net" && p === "/v1.0/17900000000000000011") return Response.json(container === "ERROR" ? { status: "ERROR", error_message: "INVALID_DURATION" } : { status: container });
    if (h === "graph.threads.net" && p === `/v1.0/${TH_USER}/threads_publish`) return new Response(`{"id":"18000000000000000001"}`);
    if (h === "graph.threads.net" && p === "/v1.0/18000000000000000001") return Response.json({ permalink: "https://www.threads.com/@ana.lima/post/ABC" });
    // Pinterest
    if (h === "api.pinterest.com" && p === "/v5/oauth/token") {
      const grant = new URLSearchParams(body).get("grant_type");
      return Response.json(grant === "refresh_token" ? { access_token: "PI_RENEWED", refresh_token: "pinr_NEW", expires_in: 2592000, refresh_token_expires_in: 5184000 } : { access_token: "pina_ACCESS", refresh_token: "pinr_FIRST", expires_in: 2592000, refresh_token_expires_in: 5184000, scope: "boards:read,boards:write,pins:read,pins:write,user_accounts:read" });
    }
    if (h === "api.pinterest.com" && p === "/v5/user_account") return Response.json({ id: "549755885175", username: "analima", business_name: "Ana Lima", profile_image: "https://i.pinimg.test/a.jpg", follower_count: 321 });
    if (h === "api.pinterest.com" && p === "/v5/media" && req.method === "POST") return Response.json({ media_id: "12345", media_type: "video", upload_url: "https://pinterest-media-upload.s3.test/", upload_parameters: { key: "uploads/12345", policy: "POLICY", "x-amz-signature": "SIG" } });
    if (h === "pinterest-media-upload.s3.test") return new Response(null, { status: 204 });
    if (h === "api.pinterest.com" && p === "/v5/media/12345") return Response.json({ media_id: "12345", status: media });
    if (h === "api.pinterest.com" && p === "/v5/boards" && req.method === "GET") return Response.json({ items: boards, bookmark: null });
    if (h === "api.pinterest.com" && p === "/v5/boards" && req.method === "POST") {
      boards = [...boards, { id: "777", name: "Clipo" }];
      return Response.json({ id: "777", name: "Clipo" }, { status: 201 });
    }
    if (h === "api.pinterest.com" && p === "/v5/pins") return Response.json({ id: "990011" }, { status: 201 });
    // the stored export
    if (h === "cdn.example.com") return new Response(new Uint8Array(VIDEO), { headers: { "content-length": String(VIDEO), "content-type": "video/mp4" } });
    return Response.json({}, { status: 404 });
  });
}

async function connectVia(platform: string) {
  const res = await connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`));
  const { url } = (await res.json()) as { url: string };
  const state = new URL(url).searchParams.get("state")!;
  const r = await oauthRoute(new Request(`http://localhost/api/social/oauth/${platform}?code=abc&state=${encodeURIComponent(state)}`), { params: Promise.resolve({ platform }) });
  return { authorize: new URL(url), location: r.headers.get("location") ?? "" };
}
const publish = (target: { platform: string; accountId: string }, extra: Record<string, unknown> = {}) =>
  publishRoute(new Request("http://localhost/api/social/publish", { method: "POST", body: JSON.stringify({ caption: "Legenda do corte", title: "Corte", videoUrl: "https://cdn.example.com/v.mp4", clipId: "c1", projectId: "p_proj00001", targets: [target], ...extra }) }));
const posts = () => db.list<{ targets: { state: string; url?: string | null; error?: string | null }[] }>("net-posts:dono@x.com");
const cron = () => {
  process.env.CRON_SECRET = "c";
  return cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
};
const signed = (payload: object, secret: string) => {
  const b = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${createHmac("sha256", secret).update(b).digest("base64url")}.${b}`;
};

const ENV = ["SOCIAL_DIRECT", "SOCIAL_DIRECT_EXTRA", "THREADS_APP_ID", "THREADS_APP_SECRET", "PINTEREST_APP_ID", "PINTEREST_APP_SECRET", "CRON_SECRET", "SOCIAL_SCHEDULER", "SOCIAL_OAUTH_ORIGIN"];
beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  Object.assign(process.env, { AUTH_SECRET: "segredo-de-teste-com-tamanho-suficiente-123", SOCIAL_DIRECT: "threads,pinterest", THREADS_APP_ID: "th-app", THREADS_APP_SECRET: "th-secret", PINTEREST_APP_ID: "pi-app", PINTEREST_APP_SECRET: "pi-secret" });
  env.zernioKey = "";
  calls = [];
  container = "FINISHED";
  media = "succeeded";
  boards = [{ id: "100", name: "Receitas" }];
  await setMemberStatus("dono@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(admin);
  fake();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ENV) delete process.env[k];
});

describe("Threads oficial", () => {
  it("conecta (código → token longo de 60 dias), guarda o id grande sem perder dígitos e o token criptografado", async () => {
    const { authorize, location } = await connectVia("threads");
    expect(authorize.origin + authorize.pathname).toBe("https://threads.net/oauth/authorize");
    expect(authorize.searchParams.get("scope")).toBe("threads_basic,threads_content_publish");
    expect(authorize.searchParams.get("redirect_uri")).toBe("http://localhost/api/social/oauth/threads");
    expect(location).toMatch(/conectado=threads/);
    const long = calls.find((c) => c.url.pathname === "/access_token")!;
    expect(long.url.searchParams.get("grant_type")).toBe("th_exchange_token");
    const [acc] = await db.list<{ id: string; sealed: string; username: string }>("net-accounts:dono@x.com");
    expect(acc).toMatchObject({ id: `th_${TH_USER}`, username: "ana.lima" });
    expect(acc.sealed).not.toContain("TH_LONG");
    expect(unseal<{ access: string; expiresAt: number }>(acc.sealed)).toMatchObject({ access: "TH_LONG" });
    // the app secret never travels in the browser's URL
    expect(authorize.toString()).not.toContain("th-secret");
  });

  it("enquanto o app aguarda a aprovação da Meta, só o administrador conecta", async () => {
    expect(networkStatus("threads", { direct: true, admin: false })).toMatchObject({ stage: "review", connectable: false });
    expect(networkStatus("threads", { direct: false, admin: true })).toMatchObject({ stage: "soon", connectable: false });
    vi.mocked(getSession).mockResolvedValue(ana);
    const r = await connectRoute(new Request("http://localhost/api/social/connect?platform=threads"));
    expect(r.status).toBe(409);
    expect(calls.some((c) => c.url.hostname.includes("threads"))).toBe(false);
  });

  it("publica vídeo: cria o contêiner com o link do vídeo e a legenda (até 500 caracteres) e publica quando fica pronto", async () => {
    await connectVia("threads");
    container = "IN_PROGRESS";
    expect((await publish({ platform: "threads", accountId: `th_${TH_USER}` }, { caption: "x".repeat(600) })).status).toBe(200);
    const made = calls.find((c) => c.url.pathname === `/v1.0/${TH_USER}/threads`)!;
    const form = new URLSearchParams(made.body);
    expect(form.get("media_type")).toBe("VIDEO");
    expect(form.get("video_url")).toMatch(/^https:\/\/cdn\.example\.com\//);
    expect(form.get("text")).toHaveLength(500);
    expect((await posts())[0].targets[0].state).toBe("processing");
    expect(calls.some((c) => c.url.pathname.endsWith("/threads_publish"))).toBe(false);
    container = "FINISHED";
    await cron();
    expect(new URLSearchParams(calls.find((c) => c.url.pathname.endsWith("/threads_publish"))!.body).get("creation_id")).toBe("17900000000000000011");
    expect((await posts())[0].targets[0]).toMatchObject({ state: "published", url: "https://www.threads.com/@ana.lima/post/ABC" });
  });

  it("vídeo recusado pelo Threads: a falha aparece em português, sem publicar", async () => {
    await connectVia("threads");
    container = "ERROR";
    await publish({ platform: "threads", accountId: `th_${TH_USER}` });
    await cron();
    expect((await posts())[0].targets[0]).toMatchObject({ state: "failed", error: "O Threads aceita vídeos de até 5 minutos." });
    expect(calls.some((c) => c.url.pathname.endsWith("/threads_publish"))).toBe(false);
  });

  it("corte com mais de 5 minutos não é enviado", async () => {
    await connectVia("threads");
    const r = await publish({ platform: "threads", accountId: `th_${TH_USER}` }, { durationSec: 301 });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toBe("O Threads aceita vídeos de até 5 minutos. Encurte o corte e publique de novo.");
    expect(calls.some((c) => c.url.pathname === `/v1.0/${TH_USER}/threads`)).toBe(false);
  });

  it("o cron diário renova o token perto de vencer, mesmo sem publicações", async () => {
    await connectVia("threads");
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:dono@x.com");
    await db.put("net-accounts:dono@x.com", acc.id, { ...acc, sealed: seal({ access: "TH_LONG", expiresAt: Date.now() + 3 * 86_400_000 }) });
    const out = await recheckDirect();
    expect(out.checked).toBe(1);
    const [after] = await db.list<{ sealed: string }>("net-accounts:dono@x.com");
    expect(unseal<{ access: string }>(after.sealed).access).toBe("TH_RENEWED");
    expect(calls.find((c) => c.url.pathname === "/refresh_access_token")!.url.searchParams.get("grant_type")).toBe("th_refresh_token");
  });

  it("exclusão de dados pedida pela Meta apaga a conta e os tokens; pedido com assinatura errada é recusado", async () => {
    await connectVia("threads");
    const bad = new FormData();
    bad.set("signed_request", signed({ algorithm: "HMAC-SHA256", user_id: TH_USER }, "outro-segredo"));
    expect((await deletionRoute(new Request("http://localhost/api/social/threads/deletion", { method: "POST", body: bad }))).status).toBe(400);
    expect(await db.list("net-accounts:dono@x.com")).toHaveLength(1);
    const ok = new FormData();
    ok.set("signed_request", signed({ algorithm: "HMAC-SHA256", user_id: TH_USER }, "th-secret"));
    const r = await deletionRoute(new Request("http://localhost/api/social/threads/deletion", { method: "POST", body: ok }));
    const j = (await r.json()) as { url: string; confirmation_code: string };
    expect(j.confirmation_code).toMatch(/^[0-9a-f]{18}$/);
    expect(await db.list("net-accounts:dono@x.com")).toHaveLength(0);
    const page = await deletionStatus(new Request(j.url));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("1 conta(s)");
  });
});

describe("Pinterest oficial", () => {
  it("conecta com os escopos de Pins e quadros; o segredo do app só vai no cabeçalho Basic do servidor", async () => {
    const { authorize, location } = await connectVia("pinterest");
    expect(authorize.origin + authorize.pathname).toBe("https://www.pinterest.com/oauth/");
    expect(authorize.searchParams.get("scope")).toBe("boards:read,boards:write,pins:read,pins:write,user_accounts:read");
    expect(authorize.toString()).not.toContain("pi-secret");
    expect(location).toMatch(/conectado=pinterest/);
    const tok = calls.find((c) => c.url.pathname === "/v5/oauth/token")!;
    expect(tok.headers.get("authorization")).toBe(`Basic ${Buffer.from("pi-app:pi-secret").toString("base64")}`);
    const [acc] = await db.list<{ id: string; sealed: string; followers: number }>("net-accounts:dono@x.com");
    expect(acc).toMatchObject({ id: "pi_549755885175", followers: 321 });
    expect(acc.sealed).not.toContain("pina_ACCESS");
    expect(unseal<{ refresh: string }>(acc.sealed).refresh).toBe("pinr_FIRST");
  });

  it("publica Pin em vídeo: registra a mídia, envia o arquivo com os parâmetros, cria o quadro Clipo e o Pin", async () => {
    await connectVia("pinterest");
    expect((await publish({ platform: "pinterest", accountId: "pi_549755885175" }, { caption: "y".repeat(900) })).status).toBe(200);
    expect(JSON.parse(calls.find((c) => c.url.pathname === "/v5/media" && c.method === "POST")!.body)).toEqual({ media_type: "video" });
    const up = calls.find((c) => c.url.hostname === "pinterest-media-upload.s3.test")!;
    expect(up.form!.get("key")).toBe("uploads/12345");
    expect(up.form!.get("x-amz-signature")).toBe("SIG");
    expect((up.form!.get("file") as Blob).size).toBe(VIDEO);
    expect(up.headers.get("authorization")).toBeNull(); // the member token never goes to the storage
    expect(JSON.parse(calls.find((c) => c.url.pathname === "/v5/boards" && c.method === "POST")!.body)).toMatchObject({ name: "Clipo", privacy: "PUBLIC" });
    const pin = JSON.parse(calls.find((c) => c.url.pathname === "/v5/pins")!.body);
    expect(pin).toMatchObject({ board_id: "777", title: "Corte", media_source: { source_type: "video_id", media_id: "12345" } });
    expect(pin.description).toHaveLength(800);
    expect((await posts())[0].targets[0]).toMatchObject({ state: "published", url: "https://www.pinterest.com/pin/990011/" });
  });

  it("vídeo ainda processando: o Pin sai pelo cron, no quadro Clipo que já existe", async () => {
    boards = [{ id: "100", name: "Receitas" }, { id: "555", name: "clipo" }];
    await connectVia("pinterest");
    media = "processing";
    await publish({ platform: "pinterest", accountId: "pi_549755885175" });
    expect(calls.some((c) => c.url.pathname === "/v5/pins")).toBe(false);
    expect((await posts())[0].targets[0].state).toBe("processing");
    media = "succeeded";
    await cron();
    expect(JSON.parse(calls.find((c) => c.url.pathname === "/v5/pins")!.body).board_id).toBe("555");
    expect(calls.some((c) => c.url.pathname === "/v5/boards" && c.method === "POST")).toBe(false);
    expect((await posts())[0].targets[0].state).toBe("published");
  });

  it("falha no processamento do Pinterest vira erro claro, sem Pin", async () => {
    await connectVia("pinterest");
    media = "failed";
    const r = await publish({ platform: "pinterest", accountId: "pi_549755885175" });
    expect(r.status).toBe(502);
    expect((await r.json()).error).toBe("O Pinterest não conseguiu processar o vídeo. Exporte de novo e tente outra vez.");
    expect(calls.some((c) => c.url.pathname === "/v5/pins")).toBe(false);
  });

  it("o cron renova o token antes de vencer e guarda o novo refresh token (renovação contínua)", async () => {
    await connectVia("pinterest");
    const [acc] = await db.list<{ id: string; sealed: string }>("net-accounts:dono@x.com");
    await db.put("net-accounts:dono@x.com", acc.id, { ...acc, sealed: seal({ access: "pina_ACCESS", refresh: "pinr_FIRST", expiresAt: Date.now() + 86_400_000 }) });
    await recheckDirect();
    const [after] = await db.list<{ sealed: string }>("net-accounts:dono@x.com");
    expect(unseal<{ access: string; refresh: string }>(after.sealed)).toMatchObject({ access: "PI_RENEWED", refresh: "pinr_NEW" });
  });

  it("agendamento: o envio fica na fila do Clipo e sai na hora pelo cron", async () => {
    await connectVia("pinterest");
    process.env.CRON_SECRET = "c";
    process.env.SOCIAL_SCHEDULER = "1"; // the external scheduler is running
    const when = new Date(Date.now() + 2 * 3600_000).toISOString();
    const r = await publish({ platform: "pinterest", accountId: "pi_549755885175" }, { scheduledFor: when });
    expect(r.status).toBe(200);
    expect(calls.some((c) => c.url.pathname === "/v5/media")).toBe(false);
    expect((await posts())[0].targets[0].state).toBe("queued");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 3600_000 + 60_000 });
    try {
      await cron();
    } finally {
      vi.useRealTimers();
    }
    expect(calls.some((c) => c.url.pathname === "/v5/pins")).toBe(true);
    expect((await posts())[0].targets[0].state).toBe("published");
  });
});

describe("diagnóstico do administrador", () => {
  it("confere as credenciais do Threads e do Pinterest com um código falso, sem devolver segredos", async () => {
    vi.restoreAllMocks();
    const f = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.startsWith("https://graph.threads.net/oauth/access_token")) return Response.json({ error: { message: "Invalid code", type: "OAuthException" } }, { status: 400 });
      if (u.startsWith("https://api.pinterest.com/v5/oauth/token")) return Response.json({ code: 1, message: "Invalid authorization code" }, { status: 400 });
      return Response.json({}, { status: 404 });
    }) as unknown as typeof fetch;
    const d = await diagnose("https://clipo.test", f);
    const th = d.reports.find((r) => r.platform === "threads")!;
    const pi = d.reports.find((r) => r.platform === "pinterest")!;
    expect(th.redirectUri).toBe("https://clipo.test/api/social/oauth/threads");
    expect(th.checks[0].state).toBe("ok");
    expect(pi.checks[0].state).toBe("ok");
    expect(JSON.stringify(d)).not.toMatch(/th-secret|pi-secret/);
  });
});

describe("LinkedIn: legenda no formato little text", () => {
  it("escapa os caracteres reservados e mantém as hashtags clicáveis", () => {
    expect(littleText("Corte (parte 1) com @ana e #dica #2026 em [beta] *novo* ~ok~ a_b {x} <y> | \\")).toBe(
      "Corte \\(parte 1\\) com \\@ana e #dica #2026 em \\[beta\\] \\*novo\\* \\~ok\\~ a\\_b \\{x\\} \\<y\\> \\| \\\\",
    );
    expect(littleText("preço# e ## e # sozinho")).toBe("preço\\# e \\#\\# e \\# sozinho");
    expect(littleText("Texto comum, sem nada reservado!")).toBe("Texto comum, sem nada reservado!");
  });
});

describe("ativação pelo SOCIAL_DIRECT_EXTRA (sem mexer na variável das redes que já funcionam)", () => {
  it("liga só LinkedIn, Threads e Pinterest; nunca liga nem desliga YouTube, Meta ou TikTok", async () => {
    const { directList } = await import("@/lib/networks/credentials");
    expect([...directList({ SOCIAL_DIRECT: "youtube,tiktok,facebook,instagram", SOCIAL_DIRECT_EXTRA: "linkedin, threads;pinterest" })].sort()).toEqual(["facebook", "instagram", "linkedin", "pinterest", "threads", "tiktok", "youtube"]);
    expect([...directList({ SOCIAL_DIRECT: "", SOCIAL_DIRECT_EXTRA: "youtube,instagram,facebook,tiktok,threads" })]).toEqual(["threads"]);
    expect([...directList({ SOCIAL_DIRECT: "youtube" })]).toEqual(["youtube"]);
  });

  it("com o EXTRA e as credenciais, o Threads conecta (administrador) sem estar no SOCIAL_DIRECT", async () => {
    Object.assign(process.env, { SOCIAL_DIRECT: "youtube", SOCIAL_DIRECT_EXTRA: "threads" });
    const { location } = await connectVia("threads");
    expect(location).toMatch(/conectado=threads/);
    delete process.env.SOCIAL_DIRECT_EXTRA;
  });

  it("com o EXTRA mas sem credenciais, nada muda: a rede segue “Em breve” e não abre login", async () => {
    Object.assign(process.env, { SOCIAL_DIRECT: "", SOCIAL_DIRECT_EXTRA: "linkedin,threads,pinterest" });
    delete process.env.THREADS_APP_ID;
    const r = await connectRoute(new Request("http://localhost/api/social/connect?platform=threads"));
    expect(r.status).toBe(409);
    expect(calls).toHaveLength(0);
    delete process.env.SOCIAL_DIRECT_EXTRA;
  });
});
