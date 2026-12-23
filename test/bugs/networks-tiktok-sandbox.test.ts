import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as accountsRoute, DELETE as disconnectRoute } from "@/app/api/social/accounts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as oauthRoute } from "@/app/api/social/oauth/[platform]/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { GET as sandboxRoute } from "@/app/api/social/tiktok/sandbox/route";
import { GET as creatorRoute } from "@/app/api/social/tiktok/creator/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { advance, freshTokens } from "@/lib/networks/hub";
import { seal, unseal } from "@/lib/networks/secure";
import type { DirectAccount } from "@/lib/networks/types";
import { getSession } from "@/lib/session";

// TikTok Sandbox: a second TikTok app (TIKTOK_SANDBOX_CLIENT_KEY/SECRET) for administrators to test
// before the app review. It must never touch the official app's keys, tokens or the members' accounts.

const OFFICIAL_KEY = "awofficialkey0001";
const SANDBOX_KEY = "sbxsandboxkey0001";
const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin", amr: "google" };
const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member", amr: "google" };

type Call = { url: URL; body: string; auth: string | null };
let calls: Call[] = [];
let n = 0;
let userInfoFail: { status: number; body: unknown } | null = null;
let initBusy = 0;

function fake() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const body = req.body ? await req.text() : "";
    const auth = req.headers.get("authorization");
    calls.push({ url, body, auth });
    if (url.hostname !== "open.tiktokapis.com") {
      if (url.hostname === "cdn.example.com") return new Response(new Uint8Array(10), { headers: { "content-length": "10" } });
      return Response.json({}, { status: 404 });
    }
    const app = new URLSearchParams(body).get("client_key");
    const tag = app === SANDBOX_KEY ? "SBX" : "OFF";
    if (url.pathname === "/v2/oauth/token/") {
      n++;
      return Response.json({ access_token: `${tag}_ACCESS_${n}`, refresh_token: `${tag}_REFRESH_${n}`, expires_in: 7200, refresh_expires_in: 15552000, open_id: tag === "SBX" ? "sbx_open_1" : "off_open_1", scope: "user.info.basic,video.publish,video.upload" });
    }
    if (url.pathname === "/v2/oauth/revoke/") return Response.json({});
    const sandboxToken = auth?.includes("SBX_") ?? false;
    if (url.pathname === "/v2/user/info/") {
      // like TikTok: "username" belongs to user.info.profile, which the app does not request
      if (userInfoFail) return Response.json(userInfoFail.body, { status: userInfoFail.status });
      if ((url.searchParams.get("fields") ?? "").split(",").includes("username"))
        return Response.json({ data: {}, error: { code: "scope_not_authorized", message: "The user did not authorize the scope required for completing this request.", log_id: "LOG123" } }, { status: 401 });
      return Response.json({ data: { user: sandboxToken ? { open_id: "sbx_open_1", display_name: "Teste Sandbox" } : { open_id: "off_open_1", display_name: "Dono" } }, error: { code: "ok" } });
    }
    if (url.pathname === "/v2/post/publish/creator_info/query/")
      return Response.json({ data: { creator_nickname: "Teste", privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], comment_disabled: false, duet_disabled: false, stitch_disabled: false, max_video_post_duration_sec: 600 }, error: { code: "ok" } });
    if (url.pathname === "/v2/post/publish/video/init/") {
      // a busy TikTok (HTTP 429 with no error code) is retried later by the queue
      if (initBusy > 0 && initBusy--) return Response.json({}, { status: 429 });
      return Response.json({ data: { publish_id: "pub_sbx" }, error: { code: "ok" } });
    }
    if (url.pathname === "/v2/post/publish/status/fetch/") return Response.json({ data: { status: "PUBLISH_COMPLETE", publicaly_available_post_id: [1] }, error: { code: "ok" } });
    return Response.json({}, { status: 404 });
  });
}

async function finish(url: string) {
  const state = new URL(url).searchParams.get("state")!;
  const r = await oauthRoute(new Request(`http://localhost/api/social/oauth/tiktok?code=abc&state=${encodeURIComponent(state)}`), { params: Promise.resolve({ platform: "tiktok" }) });
  return r.headers.get("location") ?? "";
}
const connectSandbox = async () => finish(((await (await sandboxRoute(new Request("http://localhost/api/social/tiktok/sandbox"))).json()) as { url: string }).url);
const connectOfficial = async () => finish(((await (await connectRoute(new Request("http://localhost/api/social/connect?platform=tiktok"))).json()) as { url: string }).url);
const accounts = () => db.list<DirectAccount>("net-accounts:dono@x.com");
const publish = (accountId: string, tiktokPrivacy: string) =>
  publishRoute(new Request("http://localhost/api/social/publish", { method: "POST", body: JSON.stringify({ caption: "Legenda", title: "Corte", videoUrl: "https://cdn.example.com/v.mp4", clipId: "c1", projectId: "p_proj00001", targets: [{ platform: "tiktok", accountId }], tiktokPrivacy, tiktok: { comment: false, duet: false, stitch: false, yourBrand: false, branded: false } }) }));

const publishAt = (accountId: string, tiktokPrivacy: string, scheduledFor: string) =>
  publishRoute(new Request("http://localhost/api/social/publish", { method: "POST", body: JSON.stringify({ caption: "Legenda", title: "Corte", videoUrl: "https://cdn.example.com/v.mp4", clipId: "c1", projectId: "p_proj00001", targets: [{ platform: "tiktok", accountId }], tiktokPrivacy, scheduledFor, tiktok: { comment: false, duet: false, stitch: false, yourBrand: false, branded: false } }) }));

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  userInfoFail = null;
  initBusy = 0;
  Object.assign(process.env, {
    AUTH_SECRET: "segredo-de-teste-com-tamanho-suficiente-123",
    SOCIAL_DIRECT: "tiktok",
    TIKTOK_CLIENT_KEY: OFFICIAL_KEY,
    TIKTOK_CLIENT_SECRET: "official-secret",
    TIKTOK_SANDBOX_CLIENT_KEY: SANDBOX_KEY,
    TIKTOK_SANDBOX_CLIENT_SECRET: "sandbox-secret",
  });
  delete process.env.VERCEL_ENV;
  env.zernioKey = "";
  env.adminEmails = ["dono@x.com"];
  calls = [];
  n = 0;
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(admin);
  fake();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of ["SOCIAL_DIRECT", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_SANDBOX_CLIENT_KEY", "TIKTOK_SANDBOX_CLIENT_SECRET", "VERCEL_ENV", "SOCIAL_SCHEDULER"]) delete process.env[k];
});

describe("TikTok Sandbox: quem pode usar", () => {
  it("pede ao user/info só campos de user.info.basic e conclui a conexão", async () => {
    expect(await connectSandbox()).toMatch(/conectado=tiktok/);
    const info = calls.find((c) => c.url.pathname === "/v2/user/info/")!;
    expect(info.url.searchParams.get("fields")!.split(",").sort()).toEqual(["avatar_url", "display_name", "open_id"]);
    const [acc] = await accounts();
    expect(acc).toMatchObject({ id: "tts_sbx_open_1", name: "Teste Sandbox" });
  });

  it("erro do TikTok no user/info mostra código, mensagem e log_id ao administrador, sem token nem segredo", async () => {
    userInfoFail = { status: 401, body: { data: {}, error: { code: "scope_not_authorized", message: "The user did not authorize the scope required for completing this request.", log_id: "LOG999" } } };
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(" ")));
    const loc = decodeURIComponent(await connectSandbox());
    expect(loc).toMatch(/erro=/);
    for (const text of [loc, errors.join("\n")]) {
      expect(text).toContain("/user/info/");
      expect(text).toContain("scope_not_authorized");
      expect(text).toContain("LOG999");
      expect(text).not.toMatch(/SBX_ACCESS|SBX_REFRESH|sandbox-secret|official-secret/);
    }
    expect(await accounts()).toEqual([]);
  });

  it("só administradores veem e abrem o Sandbox", async () => {
    expect(await (await accountsRoute()).json()).toMatchObject({ tiktokSandbox: true, tiktokOfficial: true });
    process.env.SOCIAL_DIRECT = "youtube";
    expect(await (await accountsRoute()).json()).toMatchObject({ tiktokSandbox: true, tiktokOfficial: false });
    // the sandbox login page does not depend on any other network being on
    expect((await sandboxRoute(new Request("http://localhost/api/social/tiktok/sandbox"))).status).toBe(200);
    process.env.SOCIAL_DIRECT = "tiktok";
    vi.mocked(getSession).mockResolvedValue(ana);
    expect((await (await accountsRoute()).json()).tiktokSandbox).toBeUndefined();
    expect((await sandboxRoute(new Request("http://localhost/api/social/tiktok/sandbox"))).status).toBe(403);
  });

  it("nunca em Production, mesmo com as variáveis presentes", async () => {
    process.env.VERCEL_ENV = "production";
    expect((await (await accountsRoute()).json()).tiktokSandbox).toBeUndefined();
    expect((await sandboxRoute(new Request("http://localhost/api/social/tiktok/sandbox"))).status).toBe(409);
  });

  it("sem as variáveis do Sandbox, fica desligado e o TikTok oficial segue igual", async () => {
    delete process.env.TIKTOK_SANDBOX_CLIENT_KEY;
    expect((await sandboxRoute(new Request("http://localhost/api/social/tiktok/sandbox"))).status).toBe(409);
    expect(await connectOfficial()).toMatch(/conectado=tiktok/);
    expect((await accounts()).map((a) => a.id)).toEqual(["tt_off_open_1"]);
  });
});

describe("TikTok Sandbox: isolado do app oficial", () => {
  it("conecta com a chave do Sandbox, no mesmo endereço de retorno, e grava conta separada", async () => {
    const r = await sandboxRoute(new Request("http://localhost/api/social/tiktok/sandbox"));
    const authorize = new URL(((await r.json()) as { url: string }).url);
    expect(authorize.searchParams.get("client_key")).toBe(SANDBOX_KEY);
    expect(authorize.searchParams.get("redirect_uri")).toBe("http://localhost/api/social/oauth/tiktok");
    expect(await finish(authorize.toString())).toMatch(/conectado=tiktok/);
    const exchange = calls.find((c) => c.url.pathname === "/v2/oauth/token/")!;
    expect(new URLSearchParams(exchange.body).get("client_key")).toBe(SANDBOX_KEY);
    const [acc] = await accounts();
    expect(acc).toMatchObject({ id: "tts_sbx_open_1", platform: "tiktok", sandbox: true });
    expect(unseal<{ access: string }>(acc.sealed).access).toMatch(/^SBX_ACCESS_/);
    expect(await db.get("net-owner", "tiktok-sandbox:sbx_open_1")).toMatchObject({ uid: "dono@x.com" });
    expect(await db.get("net-owner", "tiktok:sbx_open_1")).toBeNull();
    const listed = (await (await accountsRoute()).json()).accounts as { id: string; sandbox?: boolean }[];
    expect(listed.find((a) => a.id === "tts_sbx_open_1")?.sandbox).toBe(true);
  });

  it("a conta oficial já conectada não muda (tokens, dono e id) quando o Sandbox é conectado e desconectado", async () => {
    await connectOfficial();
    const before = (await accounts()).find((a) => a.id === "tt_off_open_1")!;
    await connectSandbox();
    const both = await accounts();
    expect(both.map((a) => a.id).sort()).toEqual(["tt_off_open_1", "tts_sbx_open_1"]);
    expect(both.find((a) => a.id === "tt_off_open_1")).toEqual(before);
    expect(await db.get("net-owner", "tiktok:off_open_1")).toMatchObject({ uid: "dono@x.com" });

    calls = [];
    const del = await disconnectRoute(new Request("http://localhost/api/social/accounts?id=tts_sbx_open_1", { method: "DELETE" }));
    expect(del.status).toBe(200);
    const revoke = calls.find((c) => c.url.pathname === "/v2/oauth/revoke/")!;
    expect(new URLSearchParams(revoke.body).get("client_key")).toBe(SANDBOX_KEY);
    expect((await accounts()).map((a) => a.id)).toEqual(["tt_off_open_1"]);
    expect((await accounts())[0]).toEqual(before);
    expect(await db.get("net-owner", "tiktok:off_open_1")).toMatchObject({ uid: "dono@x.com" });
  });

  it("renova o token do Sandbox com a chave do Sandbox e o oficial com a chave oficial", async () => {
    await connectOfficial();
    await connectSandbox();
    for (const a of await accounts()) await db.put("net-accounts:dono@x.com", a.id, { ...a, sealed: seal({ ...unseal<object>(a.sealed), expiresAt: Date.now() - 1 }) });
    calls = [];
    for (const a of await accounts()) await freshTokens(a);
    const keys = calls.filter((c) => c.url.pathname === "/v2/oauth/token/").map((c) => new URLSearchParams(c.body));
    expect(keys.map((p) => `${p.get("client_key")}:${p.get("refresh_token")?.slice(0, 3)}`).sort()).toEqual([`${OFFICIAL_KEY}:OFF`, `${SANDBOX_KEY}:SBX`]);
  });
});

describe("TikTok Sandbox: publicação", () => {
  it("só publica como “Somente eu”; outra privacidade é recusada antes de enviar", async () => {
    await connectSandbox();
    calls = [];
    const r = await publish("tts_sbx_open_1", "PUBLIC_TO_EVERYONE");
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/Somente eu/);
    expect(calls.some((c) => c.url.pathname === "/v2/post/publish/video/init/")).toBe(false);
  });

  it("a tela recebe só “Somente eu” para a conta do Sandbox, mesmo que o TikTok liste outras opções", async () => {
    await connectSandbox();
    const r = await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=tts_sbx_open_1"));
    const [info] = ((await r.json()) as { creators: { privacyOptions: string[]; sandbox?: boolean }[] }).creators;
    expect(info.privacyOptions).toEqual(["SELF_ONLY"]);
    expect(info.sandbox).toBe(true);
  });

  it("agendado com outra privacidade é recusado na criação: nada entra na fila", async () => {
    process.env.SOCIAL_SCHEDULER = "1";
    await connectSandbox();
    calls = [];
    const when = new Date(Date.now() + 3 * 3600_000).toISOString();
    for (const privacy of ["PUBLIC_TO_EVERYONE", "FOLLOWER_OF_CREATOR", "MUTUAL_FOLLOW_FRIENDS"]) {
      const r = await publishAt("tts_sbx_open_1", privacy, when);
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatch(/Somente eu/);
    }
    expect(await db.list("net-posts:dono@x.com")).toEqual([]);
    expect(calls.some((c) => c.url.pathname.startsWith("/v2/post/"))).toBe(false);
  });

  it("agendado como “Somente eu”: a escolha fica salva e vai no envio e na nova tentativa", async () => {
    process.env.SOCIAL_SCHEDULER = "1";
    await connectSandbox();
    const at = Date.now() + 3 * 3600_000;
    const r = await publishAt("tts_sbx_open_1", "SELF_ONLY", new Date(at).toISOString());
    expect(r.status).toBe(200);
    const [post] = await db.list<{ tiktokPrivacy?: string; targets: { state: string }[] }>("net-posts:dono@x.com");
    expect(post.tiktokPrivacy).toBe("SELF_ONLY");
    expect(post.targets[0].state).toBe("queued");
    calls = [];
    initBusy = 1;
    await advance("dono@x.com", undefined, at + 1000); // TikTok busy: retried later
    const [later] = await db.list<{ tiktokPrivacy?: string; targets: { state: string; retryAt?: string }[] }>("net-posts:dono@x.com");
    expect(later.tiktokPrivacy).toBe("SELF_ONLY");
    expect(later.targets[0]).toMatchObject({ state: "queued" });
    await advance("dono@x.com", undefined, Date.parse(later.targets[0].retryAt!) + 1000);
    const inits = calls.filter((c) => c.url.pathname === "/v2/post/publish/video/init/");
    expect(inits).toHaveLength(2);
    for (const c of inits) expect(JSON.parse(c.body).post_info.privacy_level).toBe("SELF_ONLY");
  });

  it("com “Somente eu”, envia com o token do Sandbox", async () => {
    await connectSandbox();
    calls = [];
    const r = await publish("tts_sbx_open_1", "SELF_ONLY");
    expect(r.status).toBe(200);
    const init = calls.find((c) => c.url.pathname === "/v2/post/publish/video/init/")!;
    expect(init.auth).toMatch(/^Bearer SBX_ACCESS_/);
    expect(JSON.parse(init.body).post_info.privacy_level).toBe("SELF_ONLY");
  });
});
