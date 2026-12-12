import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as analyticsRoute } from "@/app/api/social/analytics/route";
import { GET as accountsRoute } from "@/app/api/social/accounts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { GET as postsRoute } from "@/app/api/social/posts/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";
import { socialErrorKind } from "@/lib/social-errors";
import { activateTrial } from "@/lib/trial";
import { translateZernioError } from "@/lib/zernio";

// The bug reported by the first outside users: "Limite temporário da integração do Clipo. Não foi possível
// conectar uma nova rede agora", even for YouTube. Cause: every visit created a profile on the integration's
// single shared workspace, and the listing done before any connection (YouTube included) went through it, so
// when that workspace hit its limit (2 free accounts / profile cap for all of Clipo) every new member was blocked.

const member = (email: string, role: Session["role"] = "member"): Session => ({ uid: email, email, name: email.split("@")[0], role });
const as = (s: Session) => vi.mocked(getSession).mockResolvedValue(s);

/** The integration's workspace with its free tier used up: no new profile, no new account, for anyone. */
let zernioCalls: { method: string; path: string }[] = [];
let workspaceFull = true;
const accountsOf: Record<string, { _id: string; platform: string; username: string; createdAt: string }[]> = {};

function fakeZernio() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (!url.hostname.includes("zernio")) return Response.json({}, { status: 404 });
    const path = url.pathname.replace("/api/v1", "");
    zernioCalls.push({ method, path });
    if (path === "/profiles" && method === "GET") {
      const ext = url.searchParams.get("externalId") ?? "";
      return Response.json({ profiles: accountsOf[ext] ? [{ _id: `prof_${ext}`, name: ext, externalId: ext }] : [] });
    }
    if (path === "/profiles" && method === "POST") {
      if (workspaceFull) return Response.json({ error: { code: "profile_over_limit", message: "The profile is beyond your plan's profile limit" } }, { status: 403 });
      const body = JSON.parse(String(init?.body));
      accountsOf[body.externalId] = [];
      return Response.json({ profile: { _id: `prof_${body.externalId}`, name: body.name, externalId: body.externalId } });
    }
    if (path === "/accounts") {
      const ext = (url.searchParams.get("profileId") ?? "").replace(/^prof_/, "");
      return Response.json({ accounts: accountsOf[ext] ?? [] });
    }
    if (path.startsWith("/connect/")) {
      if (workspaceFull)
        return Response.json(
          { error: "Add a payment method to connect more than 2 accounts.", code: "PAYMENT_REQUIRED", reason: "free_tier_exceeded", details: { free_tier_account_limit: 2, current_account_count: 2, has_payment_method: false } },
          { status: 402 },
        );
      return Response.json({ authUrl: "https://zernio.example/oauth" });
    }
    if (path === "/posts") return Response.json({ posts: [] });
    if (path.startsWith("/analytics")) return Response.json({ posts: [] });
    return Response.json({}, { status: 404 });
  });
}

const connect = (platform: string) => connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`));
const profilesCreated = () => zernioCalls.filter((c) => c.method === "POST" && c.path === "/profiles").length;
let ipSeq = 0;
async function trialMember(email: string) {
  const r = await activateTrial(email, { ip: `10.0.0.${++ipSeq}`, via: "email" });
  expect(r).toMatchObject({ ok: true });
  return member(email);
}
/** An official YouTube channel already connected for this member (stored as the OAuth callback does). */
async function connectedYoutube(uid: string, n = 1, from = 0) {
  const { saveDirect } = await import("@/lib/networks/store");
  for (let i = from; i < from + n; i++)
    await saveDirect(uid, "youtube", { externalId: `UC-${uid}-${i}`, username: `${uid}-${i}`, name: "Canal", avatar: null, followers: null }, { access: "a", refresh: "r", expiresAt: Date.now() + 3_600_000 });
}

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  process.env.AUTH_SECRET = "segredo-de-teste-com-tamanho-suficiente-123";
  process.env.SOCIAL_DIRECT = "youtube";
  process.env.YOUTUBE_CLIENT_ID = "cliente.apps.googleusercontent.com";
  process.env.YOUTUBE_CLIENT_SECRET = "segredo-oauth";
  env.zernioKey = "zk_test";
  env.adminEmails = ["dono@x.com"];
  zernioCalls = [];
  workspaceFull = true;
  for (const k of Object.keys(accountsOf)) delete accountsOf[k];
  fakeZernio();
});
afterEach(() => vi.restoreAllMocks());

describe("conexões com a integração parceira esgotada (o erro relatado)", () => {
  it("novo usuário do teste grátis conecta o YouTube pela integração oficial", async () => {
    as(await trialMember("novo@x.com"));
    const r = await connect("youtube");
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j.provider).toBe("official");
    expect(j.url).toContain("accounts.google.com");
    // nothing was asked of the shared workspace
    expect(profilesCreated()).toBe(0);
    expect(zernioCalls.some((c) => c.path.startsWith("/connect/"))).toBe(false);
  });

  it("abrir Início, Agenda e Conexões não cria perfil na integração (não consome a capacidade de todos)", async () => {
    as(await trialMember("visita@x.com"));
    expect((await accountsRoute()).status).toBe(200);
    expect((await analyticsRoute(new Request("http://localhost/api/social/analytics?days=30"))).status).toBe(200);
    expect((await postsRoute()).status).toBe(200);
    expect(profilesCreated()).toBe(0);
  });

  it("rede que depende da integração parceira: mensagem específica, não é o plano, e a vaga do usuário não é gasta", async () => {
    workspaceFull = false; // the profile can be made, the workspace has no free account left
    const ana = member("ana@x.com");
    await setMemberStatus(ana.email, "active", "purchase_approved", { plan: "Plano Criador" });
    as(ana);
    // the connect step returns the provider's 402 for every new account in the workspace
    vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname.replace("/api/v1", "");
      zernioCalls.push({ method: init?.method ?? "GET", path });
      if (path === "/profiles" && (init?.method ?? "GET") === "GET") return Response.json({ profiles: [] });
      if (path === "/profiles") return Response.json({ profile: { _id: "prof_ana", name: "x", externalId: "x" } });
      if (path === "/accounts") return Response.json({ accounts: [] });
      if (path.startsWith("/connect/")) return Response.json({ error: "Add a payment method to connect more than 2 accounts.", code: "PAYMENT_REQUIRED", reason: "free_tier_exceeded" }, { status: 402 });
      return Response.json({}, { status: 404 });
    });
    const r = await connect("instagram");
    const j = await r.json();
    expect(r.status).toBe(503);
    expect(j.code).toBe("provider_capacity");
    expect(j.kind).toBe("cobranca");
    expect(j.error).toMatch(/vagas da integração parceira/);
    expect(j.error).toMatch(/não é o limite do seu plano/);
    expect(j.error).toMatch(/YouTube/);
    expect(j.error).not.toMatch(/payment|card|cartão/i);
    // the slot reserved for this attempt went back: the member's own plan is untouched
    const pending = await db.get<{ list: unknown[] }>("social-pending", ana.uid);
    expect(pending?.list ?? []).toHaveLength(0);
    // and YouTube (official) still connects right after
    expect((await connect("youtube")).status).toBe(200);
  });

  it("se a integração parceira não responde, as contas oficiais continuam listadas e o YouTube conecta", async () => {
    const ana = member("ana@x.com");
    await setMemberStatus(ana.email, "active", "purchase_approved", { plan: "Plano Pro" });
    await db.put("social", ana.uid, { profileId: "prof_ana", uid: ana.uid });
    await connectedYoutube(ana.uid);
    as(ana);
    vi.mocked(globalThis.fetch).mockImplementation(async () => Response.json({ error: "down" }, { status: 503 }));
    const list = await (await accountsRoute()).json();
    expect(list.accounts.map((a: { platform: string }) => a.platform)).toEqual(["youtube"]);
    expect(list.partial).toBe(true); // the screen says the partner did not answer
    expect((await connect("youtube")).status).toBe(200);
  });
});

describe("limites de conexão por usuário e por plano", () => {
  it.each([
    ["teste grátis", 1],
    ["Plano Criador", 1],
    ["Plano Pro", 3],
    ["Plano Agência", 10],
  ])("%s: conecta até %i e recusa a seguinte com o limite do próprio plano", async (plan, limit) => {
    const s = plan === "teste grátis" ? await trialMember("limite@x.com") : member("limite@x.com");
    if (plan !== "teste grátis") await setMemberStatus(s.email, "active", "purchase_approved", { plan });
    as(s);
    await connectedYoutube(s.uid, limit - 1);
    // the last free slot opens the login page
    expect((await connect("youtube")).status).toBe(200);
    // the channel authorized there shows up: the plan is now full
    await connectedYoutube(s.uid, 1, limit - 1);
    const r = await connect("youtube");
    const j = await r.json();
    expect(r.status).toBe(402);
    expect(j.code).toBe("limit");
    expect(j.limit).toBe(limit);
    expect(j.error).toContain(`permite ${limit === 1 ? "1 conta" : `${limit} contas`}`);
  });

  it("usuários do teste grátis não dividem vagas: um cheio não impede o outro", async () => {
    const a = await trialMember("trial-a@x.com");
    const b = await trialMember("trial-b@x.com");
    await connectedYoutube(a.uid, 1);
    as(a);
    expect((await connect("youtube")).status).toBe(402);
    as(b);
    expect((await connect("youtube")).status).toBe(200);
    // B's reservation is B's alone
    expect(await db.get("social-pending", a.uid)).toBeNull();
  });

  it("uma conexão em andamento de um usuário não ocupa a vaga de outro", async () => {
    const a = await trialMember("aba-a@x.com");
    const b = await trialMember("aba-b@x.com");
    as(a);
    expect((await connect("youtube")).status).toBe(200); // A is on Google's login page (slot reserved)
    as(b);
    expect((await connect("youtube")).status).toBe(200);
    as(a);
    const again = await (await connect("youtube")).json();
    expect(again.code).toBe("limit"); // A's own pending connection, not B's
  });

  it("administrador não tem limite e não consome vagas de clientes", async () => {
    const admin = member("dono@x.com", "admin");
    await connectedYoutube(admin.uid, 12);
    as(admin);
    expect((await connect("youtube")).status).toBe(200);
  });
});

describe("cada erro da integração tem sua mensagem", () => {
  it("limite de perfis (403 profile_over_limit) é capacidade do Clipo, não autorização do usuário", () => {
    const e = translateZernioError(403, { error: { code: "profile_over_limit", message: "The profile is beyond your plan's profile limit" } } as never);
    expect(e.code).toBe("provider_capacity");
    expect(e.message).toMatch(/limite de perfis/);
    expect(socialErrorKind(e.code, e.detail)).toBe("cobranca");
  });
  it("vagas gratuitas esgotadas, rede que exige plano pago e cobrança têm textos diferentes", () => {
    const free = translateZernioError(402, { code: "PAYMENT_REQUIRED", reason: "free_tier_exceeded", error: "Add a payment method" });
    const x = translateZernioError(402, { code: "PAYMENT_REQUIRED", reason: "twitter_passthrough", error: "Add a payment method" });
    const bill = translateZernioError(402, { code: "PAYMENT_REQUIRED", error: "Add a payment method" });
    expect(new Set([free.message, x.message, bill.message]).size).toBe(3);
    for (const e of [free, x, bill]) {
      expect(e.status).toBe(503);
      expect(e.message).not.toMatch(/payment|card/i);
    }
  });
  it("credencial recusada e excesso de pedidos seguem com mensagens próprias", () => {
    expect(translateZernioError(401, { error: "bad key" }).code).toBe("provider_auth");
    expect(translateZernioError(429, { error: "slow down" }).code).toBe("rate_limited");
  });
});
