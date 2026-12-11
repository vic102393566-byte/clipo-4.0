import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { tick, type AgendaEnv } from "../../infra/cloudflare-agendador/worker.js";

// The free scheduler: wakes every 5 minutes, but calls the Clipo (and wakes its database)
// only when a post is due, plus a check every 2 hours.

const T0 = Date.parse("2026-12-24T12:00:00Z");
let store: Map<string, string>;
let calls: { url: string; headers: Headers }[];
let reply: () => Response;

const env = (): AgendaEnv => ({
  CLIPO_URL: "https://clipo.example",
  CRON_SECRET: "s3",
  AGENDA: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) },
});
const state = () => JSON.parse(store.get("estado") ?? "{}") as { next?: number | null; last?: number; reg?: number };
const register = (at: string, auth = "Bearer s3") =>
  worker.fetch(new Request("https://agendador.example/agendar", { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify({ at }) }), env());

beforeEach(() => {
  store = new Map();
  calls = [];
  reply = () => Response.json({ due: 0, next: null });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    calls.push({ url: req.url, headers: req.headers });
    return reply();
  });
});
afterEach(() => vi.restoreAllMocks());

describe("agendador gratuito (Cloudflare Worker)", () => {
  it("primeira vez: confere o Clipo com o segredo e guarda o próximo horário", async () => {
    reply = () => Response.json({ due: 0, next: "2026-12-24T18:00:00.000Z" });
    expect(await tick(env(), T0)).toMatchObject({ called: true, ok: true });
    expect(calls[0].url).toBe("https://clipo.example/api/cron/social");
    expect(calls[0].headers.get("authorization")).toBe("Bearer s3");
    expect(state()).toMatchObject({ last: T0, next: Date.parse("2026-12-24T18:00:00Z") });
  });

  it("sem post vencendo, não chama o Clipo (o banco dorme); a cada 2 h confere", async () => {
    store.set("estado", JSON.stringify({ last: T0, next: null }));
    for (let m = 5; m < 120; m += 5) expect((await tick(env(), T0 + m * 60_000)).called).toBe(false);
    expect(calls).toHaveLength(0);
    expect((await tick(env(), T0 + 120 * 60_000)).called).toBe(true);
    // 2 h checks + nothing due: 12 calls a day instead of 288
  });

  it("o Clipo registra um horário; o Worker chama 1 minuto antes, não antes disso", async () => {
    store.set("estado", JSON.stringify({ last: T0, next: null }));
    const r = await register("2026-12-24T12:30:00Z");
    expect(await r.json()).toMatchObject({ ok: true, next: "2026-12-24T12:30:00.000Z" });
    expect((await tick(env(), T0 + 25 * 60_000)).called).toBe(false);
    expect((await tick(env(), T0 + 29 * 60_000)).called).toBe(true);
  });

  it("vários horários: fica o mais próximo", async () => {
    await register("2026-12-25T10:00:00Z");
    await register("2026-12-24T15:00:00Z");
    await register("2026-12-26T10:00:00Z");
    expect(state().next).toBe(Date.parse("2026-12-24T15:00:00Z"));
  });

  it("registro sem o segredo é recusado", async () => {
    expect((await register("2026-12-24T15:00:00Z", "Bearer errado")).status).toBe(401);
    expect(store.size).toBe(0);
  });

  it("Clipo fora do ar: tenta de novo no próximo ciclo, sem perder o horário", async () => {
    store.set("estado", JSON.stringify({ last: T0 - 3600_000, next: T0 }));
    reply = () => new Response("erro", { status: 500 });
    expect(await tick(env(), T0)).toMatchObject({ called: true, ok: false, status: 500 });
    expect(state().next).toBe(T0);
    reply = () => Response.json({ due: 1, next: null });
    expect(await tick(env(), T0 + 5 * 60_000)).toMatchObject({ called: true, ok: true });
  });

  it("horário registrado enquanto o Worker chamava o Clipo não se perde", async () => {
    store.set("estado", JSON.stringify({ last: T0 - 3600_000, next: T0 }));
    reply = () => {
      // the Clipo answered "nothing else" but a member scheduled meanwhile
      store.set("estado", JSON.stringify({ ...state(), next: T0 + 3600_000, reg: T0 + 1000 }));
      return Response.json({ due: 1, next: null });
    };
    await tick(env(), T0);
    expect(state().next).toBe(T0 + 3600_000);
  });

  it("Preview protegida da Vercel: envia o cabeçalho de bypass só quando configurado", async () => {
    await tick({ ...env(), VERCEL_BYPASS: "bp" }, T0);
    expect(calls[0].headers.get("x-vercel-protection-bypass")).toBe("bp");
  });
});
