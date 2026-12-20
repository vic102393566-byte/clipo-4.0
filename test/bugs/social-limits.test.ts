import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as adminSocial } from "@/app/api/admin/social/route";
import { DELETE as disconnectRoute, GET as accountsRoute } from "@/app/api/social/accounts/route";
import { GET as connectRoute } from "@/app/api/social/connect/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";
import { buildAudit, type Owner } from "@/lib/social-audit";
import { PENDING_TTL_MS } from "@/lib/social-limits";
import { profileFor, translateZernioError } from "@/lib/zernio";
import { zernioMonthlyUsd } from "@/lib/zernio-pricing";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const bia: Session = { uid: "bia@x.com", email: "bia@x.com", name: "Bia", role: "member" };
const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };

/**
 * Fake integration with one shared workspace: profiles by externalId, accounts per profile,
 * and the provider's own 2-free-accounts rule across ALL profiles (no card on file).
 */
type Acc = { _id: string; platform: string; username: string; profileId: string; createdAt: string; enabled?: boolean };
let profiles: { _id: string; name: string; externalId: string | null }[] = [];
let accounts: Acc[] = [];
let workspaceCardOnFile = false;
let calls: { method: string; path: string }[] = [];

function fakeZernio() {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const path = url.pathname.replace("/api/v1", "");
    calls.push({ method, path: path + url.search });
    await new Promise((r) => setTimeout(r, 3));
    if (path === "/profiles" && method === "GET") {
      const ext = url.searchParams.get("externalId");
      return Response.json({ profiles: ext ? profiles.filter((p) => p.externalId === ext) : profiles });
    }
    if (path === "/profiles" && method === "POST") {
      const body = JSON.parse(String(init!.body));
      const p = { _id: `p${String(profiles.length + 1).padStart(3, "0")}`, name: body.name, externalId: body.externalId };
      profiles.push(p);
      return Response.json({ profile: p });
    }
    if (path === "/accounts" && method === "GET") {
      const pid = url.searchParams.get("profileId");
      return Response.json({ accounts: pid ? accounts.filter((a) => a.profileId === pid) : accounts });
    }
    if (path.startsWith("/accounts/") && method === "DELETE") {
      accounts = accounts.filter((a) => a._id !== path.split("/")[2]);
      return Response.json({ message: "ok" });
    }
    if (path.startsWith("/connect/")) {
      // the provider's rule: a 3rd account in the WHOLE workspace needs a card
      if (!workspaceCardOnFile && accounts.filter((a) => a.enabled !== false).length >= 2)
        return Response.json(
          {
            error: "Add a payment method to connect more than 2 accounts.",
            code: "PAYMENT_REQUIRED",
            reason: "free_tier_exceeded",
            dashboard_url: "https://zernio.com/dashboard/billing?add_payment_method=1",
            details: { free_tier_account_limit: 2, current_account_count: 3, has_payment_method: false },
          },
          { status: 402 },
        );
      return Response.json({ authUrl: `https://www.tiktok.com/oauth?profile=${url.searchParams.get("profileId")}` });
    }
    if (path === "/posts" && method === "POST") return Response.json({ post: { _id: "post_1", status: "scheduled" } }, { status: 201 });
    if (path === "/posts" && method === "GET") return Response.json({ posts: [] });
    return Response.json({}, { status: 404 });
  });
}

// the member's Zernio profile (made when they connect a network through Zernio; reading never creates it)
const profileOf = (s: Session) => profileFor(s.uid);
const addAccount = (profileId: string, platform: string, n: number) =>
  accounts.push({ _id: `acc_${profileId}_${platform}_${n}`, platform, username: `${platform}${n}`, profileId, createdAt: `2026-12-0${n}T10:00:00.000Z` });
const connect = (platform = "tiktok") => connectRoute(new Request(`http://localhost/api/social/connect?platform=${platform}`));
const as = (s: Session) => vi.mocked(getSession).mockResolvedValue(s);

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  env.zernioKey = "zk_test";
  env.adminEmails = ["dono@x.com"];
  profiles = [];
  accounts = [];
  calls = [];
  workspaceCardOnFile = true;
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  await setMemberStatus("bia@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  as(ana);
  fakeZernio();
});
afterEach(() => vi.restoreAllMocks());

describe("limite de contas por plano (no servidor)", () => {
  it.each([
    ["Plano Criador", 1],
    ["Plano Pro", 3],
    ["Plano Agência", 10],
  ])("%s (nova assinatura): conecta até %i contas e recusa a seguinte com contagem", async (plan, limit) => {
    await db.del("members", "ana@x.com");
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan });
    const pid = await profileOf(ana);
    for (let i = 1; i < limit; i++) addAccount(pid, "youtube", i);
    expect((await connect()).status).toBe(200);
    addAccount(pid, "tiktok", 9);
    const r = await connect();
    const j = await r.json();
    expect(r.status).toBe(402);
    expect(j.code).toBe("limit");
    expect(j.used).toBe(limit);
    expect(j.error).toMatch(new RegExp(`permite ${limit} ${limit === 1 ? "conta" : "contas"} conectadas?`));
  });

  it("mostra quantas contas usa e quantas ainda pode conectar", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    const j = await (await accountsRoute()).json();
    expect(j).toMatchObject({ plan: "Pro", used: 1, limit: 3, remaining: 2, overLimit: [] });
  });

  it("acima do limite (downgrade ou conexão paralela): as últimas conectadas ficam fora do plano e não publicam", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "youtube", 4);
    addAccount(pid, "tiktok", 1);
    addAccount(pid, "instagram", 2);
    addAccount(pid, "facebook", 3);
    const j = await (await accountsRoute()).json();
    expect(j.accounts.map((a: { platform: string }) => a.platform)).toEqual(["tiktok", "instagram", "facebook", "youtube"]); // order of connection
    expect(j.overLimit).toEqual([`acc_${pid}_youtube_4`]);
    expect(j.remaining).toBe(0);
    const r = await publishRoute(
      new Request("http://localhost/api/social/publish", { method: "POST", body: JSON.stringify({ caption: "x", videoUrl: "https://cdn.example.com/v.mp4", youtubePrivacy: "public", youtubeMadeForKids: false, targets: [{ platform: "youtube", accountId: `acc_${pid}_youtube_4` }] }) }),
    );
    expect(r.status).toBe(402);
    expect((await r.json()).code).toBe("limit");
  });

  it("duas abas pedindo conexão ao mesmo tempo: só uma passa quando resta uma vaga", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    addAccount(pid, "facebook", 2);
    const [a, b] = await Promise.all([connect("youtube"), connect("instagram")]);
    expect([a.status, b.status].sort()).toEqual([200, 402]);
    const refused = a.status === 402 ? a : b;
    expect((await refused.json()).error).toMatch(/conexão em andamento/);
  });

  it("a vaga reservada é liberada quando a conta aparece ou depois de alguns minutos", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    addAccount(pid, "facebook", 2);
    expect((await connect("youtube")).status).toBe(200);
    expect((await connect("youtube")).status).toBe(402); // reserved
    const realNow = Date.now;
    vi.spyOn(Date, "now").mockReturnValue(realNow() + PENDING_TTL_MS + 1000);
    expect((await connect("youtube")).status).toBe(200); // the member gave up: slot freed
  });

  it("administrador não tem limite do Clipo", async () => {
    as(admin);
    const pid = await profileOf(admin);
    for (let i = 1; i <= 6; i++) addAccount(pid, "youtube", i);
    expect((await connect()).status).toBe(200);
  });
});

describe("erros da integração x limite do Clipo", () => {
  it("limite gratuito da Zernio: não é o plano do cliente, sem pedir cartão nem mostrar inglês", async () => {
    workspaceCardOnFile = false;
    // the owner's own test account and another customer's already fill the 2 free slots
    as(admin);
    addAccount(await profileOf(admin), "youtube", 1);
    as(bia);
    addAccount(await profileOf(bia), "tiktok", 2);
    as(ana);
    const r = await connect();
    const j = await r.json();
    expect(r.status).toBe(503);
    expect(j.code).toBe("provider_capacity");
    expect(j.error).toMatch(/não é o limite do seu plano/);
    expect(JSON.stringify(j)).not.toMatch(/payment|cart[ãa]o|Zernio|dashboard/i);
    expect(j.detail).toBeUndefined(); // raw provider text only for admins
  });

  it("o administrador vê o detalhe técnico do mesmo erro", async () => {
    workspaceCardOnFile = false;
    as(admin);
    const pid = await profileOf(admin);
    addAccount(pid, "youtube", 1);
    addAccount(pid, "tiktok", 2);
    const j = await (await connect()).json();
    expect(j.code).toBe("provider_capacity");
    expect(j.detail).toMatch(/402 · PAYMENT_REQUIRED · free_tier_exceeded/);
  });

  it.each([
    [401, "provider_auth", /indisponível/],
    [429, "rate_limited", /Aguarde/],
    [500, "upstream", /não responderam/],
    [400, "rejected", /Não foi possível concluir/],
  ])("HTTP %i vira mensagem em português (%s)", (status, code, msg) => {
    const e = translateZernioError(status, { error: "Something went wrong in English" });
    expect(e.code).toBe(code);
    expect(e.message).toMatch(msg);
    expect(e.message).not.toMatch(/English/);
    expect(e.detail).toMatch(/English/);
  });
});

describe("isolamento entre clientes", () => {
  it("cada cliente vê só as próprias contas, não desconecta nem publica nas de outro", async () => {
    const anaPid = await profileOf(ana);
    addAccount(anaPid, "tiktok", 1);
    as(bia);
    const biaPid = await profileOf(bia);
    expect(biaPid).not.toBe(anaPid);
    expect((await (await accountsRoute()).json()).accounts).toEqual([]);
    const del = await disconnectRoute(new Request(`http://localhost/api/social/accounts?id=acc_${anaPid}_tiktok_1`, { method: "DELETE" }));
    expect(del.status).toBe(404);
    expect(accounts).toHaveLength(1);
    const pub = await publishRoute(
      new Request("http://localhost/api/social/publish", {
        method: "POST",
        body: JSON.stringify({ caption: "x", videoUrl: "https://cdn.example.com/v.mp4", tiktokPrivacy: "SELF_ONLY", targets: [{ platform: "tiktok", accountId: `acc_${anaPid}_tiktok_1` }] }),
      }),
    );
    expect(pub.status).toBe(400);
    expect(calls.some((c) => c.method === "POST" && c.path === "/posts")).toBe(false);
  });

  it("desconectar no Clipo remove a conexão na integração (libera a vaga)", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    const r = await disconnectRoute(new Request(`http://localhost/api/social/accounts?id=acc_${pid}_tiktok_1`, { method: "DELETE" }));
    expect(r.status).toBe(200);
    expect(calls.some((c) => c.method === "DELETE" && c.path === `/accounts/acc_${pid}_tiktok_1`)).toBe(true);
    expect(accounts).toHaveLength(0);
  });

  it("perfis duplicados do mesmo cliente: todas as instâncias escolhem o mais antigo", async () => {
    const { userFolder } = await import("@/lib/folders");
    const ext = `clipo_${userFolder("ana@x.com")}`;
    profiles.push({ _id: "p900", name: "dup novo", externalId: ext }, { _id: "p100", name: "original", externalId: ext });
    expect(await profileOf(ana)).toBe("p100");
  });
});

describe("TikTok: privacidade escolhida pelo criador", () => {
  it("sem escolha de privacidade não publica (nunca público por padrão)", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    const r = await publishRoute(
      new Request("http://localhost/api/social/publish", { method: "POST", body: JSON.stringify({ caption: "x", videoUrl: "https://cdn.example.com/v.mp4", targets: [{ platform: "tiktok", accountId: `acc_${pid}_tiktok_1` }] }) }),
    );
    expect(r.status).toBe(400);
    expect((await r.json()).code).toBe("tiktok_privacy");
  });
});

describe("custo da Zernio (tabela pública)", () => {
  it.each([
    [0, 0],
    [2, 0],
    [3, 6],
    [10, 48],
    [20, 78],
    [100, 318],
    [1000, 1218],
  ])("%i contas = US$ %i/mês (exemplos da página de preços)", (n, usd) => {
    expect(zernioMonthlyUsd(n)).toBe(usd);
  });
});

describe("auditoria do workspace (administrador, somente leitura)", () => {
  const owners = new Map<string, Owner>([
    ["aaaa", { email: "ana@x.com", role: "member", plan: "Criador", limit: 2, status: "active" }],
    ["bbbb", { email: "dono@x.com", role: "admin", plan: "administrador", limit: null, status: "admin" }],
    ["cccc", { email: "ex@x.com", role: "member", plan: "Criador", limit: 2, status: "canceled" }],
  ]);
  const acc = (id: string, profileId: string | null, extra: Partial<{ enabled: boolean; needsReconnection: boolean }> = {}) => ({
    id,
    platform: "youtube",
    username: id,
    profileId,
    enabled: true,
    needsReconnection: false,
    connectedAt: null,
    ...extra,
  });

  it("aponta contas de teste, do administrador, órfãs, de cancelados e duplicadas, sem mexer em nada", () => {
    const report = buildAudit(
      {
        profiles: [
          { id: "def", name: "Default", externalId: null, accounts: 0 },
          { id: "pa", name: "Clipo aaaa", externalId: "clipo_aaaa", accounts: 0 },
          { id: "pa2", name: "Clipo aaaa", externalId: "clipo_aaaa", accounts: 0 },
          { id: "pb", name: "Clipo bbbb", externalId: "clipo_bbbb", accounts: 0 },
          { id: "pc", name: "Clipo cccc", externalId: "clipo_cccc", accounts: 0 },
          { id: "pz", name: "Clipo zzzz", externalId: "clipo_zzzz", accounts: 0 },
        ],
        accounts: [acc("t1", "def"), acc("a1", "pa"), acc("b1", "pb"), acc("c1", "pc"), acc("z1", "pz"), acc("x1", "pa", { enabled: false }), acc("r1", "pa", { needsReconnection: true })],
      },
      owners,
    );
    expect(report.workspace).toMatchObject({ billable: 6, disabled: 1, needsReconnection: 1, overFree: true });
    expect(report.cost.usdMonth).toBe(24);
    const flags = (id: string) => report.profiles.find((p) => p.id === id)!.flags.join(" | ");
    expect(flags("def")).toMatch(/fora dos perfis do Clipo/);
    expect(flags("pb")).toMatch(/administrador/);
    expect(flags("pc")).toMatch(/canceled/);
    expect(flags("pz")).toMatch(/órfã/);
    expect(flags("pa")).toMatch(/duplicado/);
    expect(flags("pa")).toMatch(/reconectar/);
    expect(report.findings[0]).toMatch(/2 gratuitas|de 2 gratuitas/);
  });

  it("rota só para administradores e só leitura (nenhum DELETE)", async () => {
    expect((await adminSocial()).status).toBe(403);
    as(admin);
    await profileOf(admin);
    calls = [];
    const r = await adminSocial();
    expect(r.status).toBe(200);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });
});

describe("conexão do TikTok depois da atualização (correções)", () => {
  it("plano cheio: reconectar uma conta que precisa de nova autorização é permitido", async () => {
    const pid = await profileOf(ana);
    addAccount(pid, "youtube", 1);
    addAccount(pid, "tiktok", 2);
    addAccount(pid, "instagram", 3);
    (accounts[1] as Acc & { needsReconnection?: boolean }).needsReconnection = true;
    const r = await connect("tiktok");
    expect(r.status).toBe(200);
    expect((await r.json()).reconnect).toBe(true);
    // a healthy network at the limit still cannot add another account
    const yt = await connect("youtube");
    expect(yt.status).toBe(402);
    expect((await yt.json()).kind).toBe("plano");
  });

  it("falha ao abrir o login (capacidade da integração) devolve a vaga: a nova tentativa mostra o erro real, não 'em andamento'", async () => {
    workspaceCardOnFile = false;
    as(bia);
    const other = await profileOf(bia);
    addAccount(other, "youtube", 1);
    addAccount(other, "instagram", 2);
    as(ana);
    const pid = await profileOf(ana);
    addAccount(pid, "youtube", 3);
    accounts[2].enabled = false; // ana: 1 account of her plan's 2 (the provider's workspace is the one full)
    for (let i = 0; i < 3; i++) {
      const r = await connect("tiktok");
      const j = await r.json();
      expect(r.status).toBe(503);
      expect(j.code).toBe("provider_capacity");
      expect(j.kind).toBe("cobranca"); // Clipo's provider billing, never the member's plan or payment
      expect(j.error).toMatch(/não é o limite do seu plano/);
    }
    expect(await db.get<{ list: unknown[] }>("social-pending", "ana@x.com").then((d) => d?.list ?? [])).toEqual([]);
  });

  it("mesmo canal conectado pela Zernio e pela integração oficial conta uma vez no limite", async () => {
    const { distinctAccounts } = await import("@/lib/social-limits");
    const list = [
      { id: "z1", platform: "youtube", username: "@AnaCanal" },
      { id: "yt_UC1", platform: "youtube", username: "anacanal" },
      { id: "z2", platform: "tiktok", username: "" },
      { id: "z3", platform: "tiktok", username: "" },
    ];
    expect(distinctAccounts(list).map((a) => a.id)).toEqual(["z1", "z2", "z3"]);
    const { allowedIds } = await import("@/lib/social-limits");
    // Criador (2): the channel on both providers uses one slot; the first TikTok fits, the second does not
    expect([...allowedIds(list, 2)]).toEqual(["z1", "yt_UC1", "z2"]);
    expect(allowedIds(list, null).size).toBe(4);
  });

  it("YouTube e Instagram nas duas integrações aparecem uma vez, mesmo quando a Zernio usa o nome do canal", async () => {
    const { displayAccounts, distinctAccounts, allowedIds } = await import("@/lib/social-limits");
    const list = [
      { id: "z_yt", platform: "youtube", username: "Ana Canal", name: "Ana Canal", healthy: true },
      { id: "z_ig", platform: "instagram", username: "ana.ig", name: "Ana", healthy: true },
      { id: "z_tt", platform: "tiktok", username: "anatt", name: "Ana TT", healthy: true },
      { id: "yt_UC1", platform: "youtube", username: "anacanal", name: "Ana Canal", healthy: true, provider: "official" },
      { id: "ig_178", platform: "instagram", username: "ana.ig", name: "Ana", healthy: true, provider: "official" },
    ];
    const shown = displayAccounts(list);
    expect(shown.map((a) => a.id)).toEqual(["yt_UC1", "ig_178", "z_tt"]);
    expect(shown[0].alsoIds).toEqual(["z_yt"]);
    expect(shown[1].alsoIds).toEqual(["z_ig"]);
    expect(distinctAccounts(list)).toHaveLength(3);
    // nothing is dropped: every entry of an allowed account keeps working (scheduled posts on the Zernio id)
    expect([...allowedIds(list, 2)].sort()).toEqual(["ig_178", "yt_UC1", "z_ig", "z_yt"]);
    // official entry needing reconnection: the working Zernio entry is shown instead
    const broken = displayAccounts(list.map((a) => (a.id === "yt_UC1" ? { ...a, healthy: false } : a)));
    expect(broken[0]).toMatchObject({ id: "z_yt", alsoIds: ["yt_UC1"] });
    // two different channels of the same provider with the same name are never merged
    expect(displayAccounts([{ id: "z1", platform: "youtube", username: "", name: "Cortes" }, { id: "z2", platform: "youtube", username: "", name: "Cortes" }])).toHaveLength(2);
  });
});

describe("tipos de erro das conexões", () => {
  it("plano, autorização, configuração, capacidade e cobrança são distintos", async () => {
    const { socialErrorKind } = await import("@/lib/social-errors");
    expect(socialErrorKind("limit")).toBe("plano");
    expect(socialErrorKind("reconnect")).toBe("autorizacao");
    expect(socialErrorKind("forbidden")).toBe("autorizacao");
    expect(socialErrorKind("provider_auth")).toBe("configuracao");
    expect(socialErrorKind("not_configured")).toBe("configuracao");
    expect(socialErrorKind("url_ownership_unverified")).toBe("configuracao");
    expect(socialErrorKind("quota")).toBe("capacidade");
    expect(socialErrorKind("rate_limited")).toBe("capacidade");
    expect(socialErrorKind("provider_capacity", "HTTP 402 · PAYMENT_REQUIRED · free_tier_exceeded · Add a payment method")).toBe("cobranca");
    expect(socialErrorKind("provider_capacity", "HTTP 403 · enterprise_required")).toBe("capacidade");
    expect(socialErrorKind("upstream")).toBe("rede");
  });
});

describe("novos limites x assinantes atuais (no servidor)", () => {
  // a member saved before this version: paid history, no planTerms mark
  const legacyMember = async (plan: string) => {
    const at = "2026-11-01T12:00:00.000Z";
    await db.put("members", "ana@x.com", { email: "ana@x.com", plan, status: "active", source: "cakto", createdAt: at, updatedAt: at, history: [{ at, event: "purchase_approved", status: "active" }] });
  };

  it("assinante anterior do Criador continua com 2 contas, também depois de renovar", async () => {
    await legacyMember("Plano Criador");
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    expect(await (await accountsRoute()).json()).toMatchObject({ plan: "Criador", used: 1, limit: 2, remaining: 1, overLimit: [] });
    await setMemberStatus("ana@x.com", "active", "subscription_renewed", { plan: "Plano Criador" });
    expect((await connect("youtube")).status).toBe(200);
  });

  it("assinante anterior que muda para o Pro fica com 5 contas", async () => {
    await legacyMember("Plano Criador");
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    expect((await (await accountsRoute()).json()).limit).toBe(5);
  });

  it("nova assinante do Criador com 2 contas já conectadas: nenhuma é desconectada, a segunda só não publica", async () => {
    await db.del("members", "ana@x.com");
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    const pid = await profileOf(ana);
    addAccount(pid, "tiktok", 1);
    addAccount(pid, "youtube", 2);
    const j = await (await accountsRoute()).json();
    expect(j.accounts).toHaveLength(2);
    expect(j.overLimit).toEqual([`acc_${pid}_youtube_2`]);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("depois de cancelar, uma nova compra segue os limites atuais", async () => {
    await legacyMember("Plano Pro");
    await setMemberStatus("ana@x.com", "canceled", "subscription_canceled");
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
    expect((await (await accountsRoute()).json()).limit).toBe(3);
  });
});

describe("teste grátis com os novos limites", () => {
  it("24 horas, 2 horas de vídeo e 1 conta conectada", async () => {
    const { TRIAL_MS, TRIAL_SECONDS } = await import("@/lib/trial");
    expect(TRIAL_MS).toBe(24 * 3_600_000);
    expect(TRIAL_SECONDS).toBe(2 * 3600);
    const at = new Date().toISOString();
    await db.put("members", "ana@x.com", { email: "ana@x.com", plan: "Teste grátis", status: "trial", source: "trial", accessUntil: new Date(Date.now() + TRIAL_MS).toISOString(), createdAt: at, updatedAt: at, history: [{ at, event: "trial_started", status: "trial" }] });
    const pid = await profileOf(ana);
    expect(await (await accountsRoute()).json()).toMatchObject({ plan: "Criador (teste)", used: 0, limit: 1, remaining: 1 });
    expect((await connect("tiktok")).status).toBe(200);
    addAccount(pid, "tiktok", 1);
    expect((await connect("youtube")).status).toBe(402);
  });
});
