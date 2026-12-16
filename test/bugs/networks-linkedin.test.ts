import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as checkRoute } from "@/app/api/admin/social-check/route";
import { GET as cronSocial } from "@/app/api/cron/social/route";
import { GET as accountsRoute } from "@/app/api/social/accounts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as oauthRoute } from "@/app/api/social/oauth/[platform]/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { cleanCredential } from "@/lib/networks/credentials";
import { diagnose, probeGoogleRedirect } from "@/lib/networks/diagnose";
import { clientKeyProblem } from "@/lib/networks/providers/tiktok";
import { unseal } from "@/lib/networks/secure";
import { getSession } from "@/lib/session";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };
const VIDEO = 10 * 1024 * 1024 + 123; // three parts of up to 4 MB

type Call = { method: string; url: URL; headers: Headers; body: string; size: number };
let calls: Call[] = [];
let videoStatus = "AVAILABLE";

function fake() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const buf = req.body ? new Uint8Array(await req.arrayBuffer()) : new Uint8Array(0);
    const body = url.hostname === "upload.linkedin.test" ? "" : new TextDecoder().decode(buf);
    calls.push({ method: req.method, url, headers: req.headers, body, size: buf.length });
    const h = url.hostname;
    if (h === "www.linkedin.com" && url.pathname === "/oauth/v2/accessToken") return Response.json({ access_token: "LI_ACCESS", expires_in: 5184000, scope: "openid,profile,w_member_social" });
    if (h === "api.linkedin.com" && url.pathname === "/v2/userinfo") return Response.json({ sub: "abc123", name: "Ana Lima", picture: "https://media.licdn.com/a.jpg" });
    if (h === "api.linkedin.com" && url.pathname === "/rest/videos" && url.searchParams.get("action") === "initializeUpload") {
      const size = JSON.parse(body).initializeUploadRequest.fileSizeBytes as number;
      const parts = [];
      for (let first = 0, i = 0; first < size; first += 4194304, i++) parts.push({ uploadUrl: `https://upload.linkedin.test/part/${i}`, firstByte: first, lastByte: Math.min(size, first + 4194304) - 1 });
      return Response.json({ value: { video: "urn:li:video:V1", uploadToken: "", uploadUrlsExpireAt: Date.now() + 86400_000, uploadInstructions: parts } });
    }
    if (h === "upload.linkedin.test") return new Response(null, { status: 200, headers: { etag: `etag-${url.pathname.split("/").pop()}` } });
    if (h === "api.linkedin.com" && url.searchParams.get("action") === "finalizeUpload") return new Response(null, { status: 200 });
    if (h === "api.linkedin.com" && url.pathname.startsWith("/rest/videos/")) return Response.json({ id: "urn:li:video:V1", status: videoStatus });
    if (h === "api.linkedin.com" && url.pathname === "/rest/posts") return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:777" } });
    if (h === "cdn.example.com") return new Response(new Uint8Array(VIDEO), { headers: { "content-length": String(VIDEO), "content-type": "video/mp4" } });
    return Response.json({}, { status: 404 });
  });
}

async function connectVia(platform: string) {
  const { url } = (await (await connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`))).json()) as { url: string };
  const state = new URL(url).searchParams.get("state")!;
  const r = await oauthRoute(new Request(`http://localhost/api/social/oauth/${platform}?code=abc&state=${encodeURIComponent(state)}`), { params: Promise.resolve({ platform }) });
  return { authorize: new URL(url), location: r.headers.get("location") ?? "" };
}
const publish = (extra: Record<string, unknown> = {}) =>
  publishRoute(
    new Request("http://localhost/api/social/publish", {
      method: "POST",
      body: JSON.stringify({ caption: "Legenda do corte", title: "Corte", videoUrl: "https://cdn.example.com/v.mp4", clipId: "c1", projectId: "p_proj00001", targets: [{ platform: "linkedin", accountId: "li_abc123" }], ...extra }),
    }),
  );

const ENV = ["SOCIAL_DIRECT", "LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "SOCIAL_SCHEDULER", "CRON_SECRET", "SOCIAL_OAUTH_ORIGIN", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "META_APP_ID", "META_APP_SECRET"];
beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  Object.assign(process.env, { AUTH_SECRET: "segredo-de-teste-com-tamanho-suficiente-123", SOCIAL_DIRECT: "linkedin", LINKEDIN_CLIENT_ID: "86li", LINKEDIN_CLIENT_SECRET: "li-secret" });
  env.zernioKey = "";
  calls = [];
  videoStatus = "AVAILABLE";
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(ana);
  fake();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ENV) delete process.env[k];
});

describe("LinkedIn oficial (perfil do membro)", () => {
  it("conecta com OpenID + Share on LinkedIn e guarda o token criptografado", async () => {
    const { authorize, location } = await connectVia("linkedin");
    expect(authorize.origin + authorize.pathname).toBe("https://www.linkedin.com/oauth/v2/authorization");
    expect(authorize.searchParams.get("scope")).toBe("openid profile w_member_social");
    expect(authorize.searchParams.get("redirect_uri")).toBe("http://localhost/api/social/oauth/linkedin");
    expect(location).toMatch(/conectado=linkedin/);
    const [acc] = await db.list<{ id: string; sealed: string; name: string }>("net-accounts:ana@x.com");
    expect(acc).toMatchObject({ id: "li_abc123", name: "Ana Lima" });
    expect(acc.sealed).not.toContain("LI_ACCESS");
    expect(unseal<{ access: string }>(acc.sealed).access).toBe("LI_ACCESS");
    expect((await (await accountsRoute()).json()).accounts.map((a: { id: string }) => a.id)).toEqual(["li_abc123"]);
  });

  it("publica vídeo: envia as partes indicadas pelo LinkedIn, finaliza com os ETags e cria o post no perfil", async () => {
    await connectVia("linkedin");
    const r = await publish();
    expect(r.status).toBe(200);
    const init = calls.find((c) => c.url.searchParams.get("action") === "initializeUpload")!;
    expect(JSON.parse(init.body).initializeUploadRequest).toMatchObject({ owner: "urn:li:person:abc123", fileSizeBytes: VIDEO });
    expect(init.headers.get("linkedin-version")).toMatch(/^\d{6}$/);
    expect(init.headers.get("x-restli-protocol-version")).toBe("2.0.0");
    const parts = calls.filter((c) => c.url.hostname === "upload.linkedin.test");
    expect(parts.map((p) => p.size)).toEqual([4194304, 4194304, VIDEO - 2 * 4194304]);
    expect(parts.every((p) => p.method === "PUT" && !p.headers.get("authorization"))).toBe(true); // the member token never leaves to the upload URLs
    const fin = calls.find((c) => c.url.searchParams.get("action") === "finalizeUpload")!;
    expect(JSON.parse(fin.body).finalizeUploadRequest).toEqual({ video: "urn:li:video:V1", uploadToken: "", uploadedPartIds: ["etag-0", "etag-1", "etag-2"] });
    const post = JSON.parse(calls.find((c) => c.url.pathname === "/rest/posts")!.body);
    expect(post).toMatchObject({ author: "urn:li:person:abc123", commentary: "Legenda do corte", visibility: "PUBLIC", lifecycleState: "PUBLISHED", content: { media: { id: "urn:li:video:V1", title: "Corte" } } });
    const [saved] = await db.list<{ targets: { state: string; url: string }[] }>("net-posts:ana@x.com");
    expect(saved.targets[0]).toMatchObject({ state: "published", url: "https://www.linkedin.com/feed/update/urn:li:share:777/" });
  });

  it("vídeo ainda processando: o post só é criado quando o LinkedIn diz AVAILABLE (cron)", async () => {
    await connectVia("linkedin");
    videoStatus = "PROCESSING";
    expect((await publish()).status).toBe(200);
    expect(calls.some((c) => c.url.pathname === "/rest/posts")).toBe(false);
    expect((await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com"))[0].targets[0].state).toBe("processing");
    videoStatus = "AVAILABLE";
    process.env.CRON_SECRET = "c";
    await cronSocial(new Request("http://localhost/api/cron/social", { headers: { authorization: "Bearer c" } }));
    expect((await db.list<{ targets: { state: string }[] }>("net-posts:ana@x.com"))[0].targets[0].state).toBe("published");
  });

  it("sem LinkedIn em SOCIAL_DIRECT, a conexão segue pela Zernio (nada muda para quem já usa)", async () => {
    process.env.SOCIAL_DIRECT = "";
    const r = await connectRoute(new Request("http://localhost/api/social/connect?platform=linkedin"));
    expect(r.status).toBe(503); // no Zernio key in this test: the official login is not offered either
    expect(calls.some((c) => c.url.hostname === "www.linkedin.com")).toBe(false);
  });
});

describe("credenciais coladas com espaço, quebra de linha ou aspas", () => {
  // the TikTok cases connect as administrator (the official app awaits approval)
  beforeEach(() => vi.mocked(getSession).mockResolvedValue({ ...ana, role: "admin" }));

  it("são limpas antes de ir para a rede", () => {
    expect(cleanCredential(" awabc123def456\n")).toBe("awabc123def456");
    expect(cleanCredential('"awabc123def456"')).toBe("awabc123def456");
    expect(cleanCredential("aw​abc")).toBe("awabc");
    expect(cleanCredential(undefined)).toBe("");
  });

  it("o TikTok recebe o client_key limpo no login", async () => {
    Object.assign(process.env, { SOCIAL_DIRECT: "tiktok", TIKTOK_CLIENT_KEY: " awtestclientkey01\r\n", TIKTOK_CLIENT_SECRET: "'tt-secret'" });
    const { url } = await (await connectRoute(new Request("http://localhost/api/social/connect?platform=tiktok"))).json();
    expect(new URL(url).searchParams.get("client_key")).toBe("awtestclientkey01");
  });

  it("App ID numérico no lugar do Client key: erro de configuração claro, sem abrir a página do TikTok", async () => {
    expect(clientKeyProblem("7412345678901234567")).toMatch(/App ID/);
    expect(clientKeyProblem("awtestclientkey01")).toBeNull();
    Object.assign(process.env, { SOCIAL_DIRECT: "tiktok", TIKTOK_CLIENT_KEY: "7412345678901234567", TIKTOK_CLIENT_SECRET: "s" });
    const r = await connectRoute(new Request("http://localhost/api/social/connect?platform=tiktok"));
    const j = await r.json();
    expect(r.status).toBe(503);
    expect(j.kind).toBe("configuracao");
    expect(JSON.stringify(j)).not.toMatch(/7412345678901234567/);
  });
});

describe("diagnóstico das integrações (administrador)", () => {
  const net = (handler: (url: URL, body: string) => Response) =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(String(input), init);
      return handler(new URL(req.url), req.body ? await req.text() : "");
    }) as typeof fetch;

  it("somente administradores", async () => {
    const r = await checkRoute(new Request("http://localhost/api/admin/social-check"));
    expect(r.status).toBe(403);
  });

  it("aponta URI não cadastrada no Google, par inválido no TikTok e confirma Meta/LinkedIn, sem devolver segredos", async () => {
    Object.assign(process.env, {
      SOCIAL_OAUTH_ORIGIN: "https://clipo.example/",
      YOUTUBE_CLIENT_ID: "123-abc.apps.googleusercontent.com",
      YOUTUBE_CLIENT_SECRET: "GOCSPX-segredo",
      TIKTOK_CLIENT_KEY: "awtestclientkey01 ",
      TIKTOK_CLIENT_SECRET: "tt-segredo",
      META_APP_ID: "1234",
      META_APP_SECRET: "meta-segredo",
    });
    const mismatch = Buffer.from("\n\x15redirect_uri_mismatch").toString("base64url");
    const f = net((url) => {
      if (url.hostname === "accounts.google.com") return new Response(null, { status: 302, headers: { location: `https://accounts.google.com/signin/oauth/error?authError=${mismatch}&client_id=x` } });
      if (url.hostname === "oauth2.googleapis.com") return Response.json({ error: "invalid_grant" }, { status: 400 });
      if (url.hostname === "open.tiktokapis.com") return Response.json({ error: "invalid_client", error_description: "x" }, { status: 401 });
      if (url.hostname === "graph.facebook.com") return Response.json({ access_token: "1234|app" });
      if (url.hostname === "www.linkedin.com") return Response.json({ error: "invalid_request", error_description: "code inválido" }, { status: 400 });
      return Response.json({ error_message: "Invalid authorization code" }, { status: 400 });
    });
    const d = await diagnose("http://localhost", f);
    expect(d.origin).toBe("https://clipo.example");
    const by = Object.fromEntries(d.reports.map((r) => [r.platform, r]));
    expect(by.youtube.redirectUri).toBe("https://clipo.example/api/social/oauth/youtube");
    expect(by.youtube.checks.find((c) => c.name.startsWith("URI"))).toMatchObject({ state: "erro" });
    expect(by.youtube.checks.find((c) => c.name.startsWith("Client ID"))).toMatchObject({ state: "ok" });
    expect(by.tiktok.checks.find((c) => c.name === "Client key + Client secret")).toMatchObject({ state: "erro" });
    expect(by.tiktok.checks.find((c) => c.name === "TIKTOK_CLIENT_KEY")).toMatchObject({ state: "aviso" }); // trailing space noticed
    expect(by.facebook.checks[0]).toMatchObject({ state: "ok" });
    expect(by.linkedin.checks[0]).toMatchObject({ state: "ok" });
    // Instagram now rides on the Meta app: without the configuration id (Facebook Login for Business) it cannot connect
    expect(by.instagram.checks.find((c) => c.name.startsWith("ID da configuração"))).toMatchObject({ state: "erro" });
    const text = JSON.stringify(d);
    for (const s of ["GOCSPX-segredo", "tt-segredo", "meta-segredo", "li-secret", "awtestclientkey01"]) expect(text).not.toContain(s);
  });

  it("URI aceita pelo Google", async () => {
    const f = net(() => new Response(null, { status: 302, headers: { location: "https://accounts.google.com/v3/signin/identifier?x=1" } }));
    expect(await probeGoogleRedirect("id", "https://clipo.example/api/social/oauth/youtube", f)).toMatchObject({ state: "ok" });
  });

  it("rede fora do ar vira pendência, não erro do painel", async () => {
    Object.assign(process.env, { META_APP_ID: "1", META_APP_SECRET: "2" });
    const d = await diagnose("http://localhost", (async () => {
      throw new Error("offline");
    }) as typeof fetch);
    expect(d.reports.find((r) => r.platform === "facebook")!.checks.at(-1)!.state).toBe("pendente");
  });

  it("o administrador recebe o relatório pela rota", async () => {
    vi.mocked(getSession).mockResolvedValue(admin);
    const r = await checkRoute(new Request("http://localhost/api/admin/social-check"));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.reports.map((x: { platform: string }) => x.platform)).toEqual(["youtube", "instagram", "facebook", "tiktok", "linkedin", "threads", "pinterest"]);
  });
});
