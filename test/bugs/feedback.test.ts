import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as adminFeedback } from "@/app/api/admin/feedback/route";
import { GET as storageCron } from "@/app/api/cron/storage/route";
import { POST as feedbackRoute } from "@/app/api/feedback/route";
import { db } from "@/lib/db";
import { adjustments, clipContext, durBucket, sanitizeEvent, type StoredFeedback } from "@/lib/feedback";
import type { Session } from "@/lib/jwt";
import { getSession } from "@/lib/session";
import { errorKind, userMessage } from "@/lib/user-error";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const admin: Session = { uid: "dono@x.com", email: "dono@x.com", name: "Dono", role: "admin" };
const post = (events: unknown[]) => feedbackRoute(new Request("http://localhost/api/feedback", { method: "POST", body: JSON.stringify({ events }) }));
const stored = () => db.list<StoredFeedback>("fb-events", 10_000);

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  vi.mocked(getSession).mockResolvedValue(ana);
  process.env.CRON_SECRET = "c";
});

describe("feedback anônimo do motor de edição", () => {
  it("guarda só os campos permitidos: nenhum texto livre, nome de arquivo, e-mail ou id do membro", async () => {
    const r = await post([
      { t: "rating", v: "up", mode: "full", style: "marca-texto", dur: "30-45", title: "Meu segredo", caption: "texto do vídeo", uid: "ana@x.com", file: "casamento.mp4" },
      { t: "export", q: "1080", style: "Impacto Ana!", adj: { trim: true, cuts: 3, words: 2, text: "palavra editada" }, transcript: "olá" },
    ]);
    expect(r.status).toBe(200);
    const all = await stored();
    expect(all).toHaveLength(2);
    const json = JSON.stringify(all);
    for (const leaked of ["Meu segredo", "texto do vídeo", "ana@x.com", "casamento", "palavra editada", "olá", "Impacto Ana"]) expect(json).not.toContain(leaked);
    expect(all.find((e) => e.t === "rating")).toMatchObject({ v: "up", mode: "full", style: "marca-texto", dur: "30-45" });
    expect(all.find((e) => e.t === "export")).toMatchObject({ q: "1080", adj: { trim: true, cuts: 3, words: 2, splits: 0, framing: false } });
  });

  it("eventos desconhecidos ou malformados são descartados", () => {
    expect(sanitizeEvent({ t: "rating", v: "talvez" })).toBeNull();
    expect(sanitizeEvent({ t: "upload", file: "x.mp4" })).toBeNull();
    expect(sanitizeEvent("oi")).toBeNull();
    expect(sanitizeEvent({ t: "error", stage: "export", kind: "stack trace com caminho C:/Users" })).toEqual({ t: "error", stage: "export", kind: "other" });
  });

  it("exige sessão; a conta de demonstração não polui os dados", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect((await post([{ t: "rating", v: "up" }])).status).toBe(401);
    vi.mocked(getSession).mockResolvedValue({ ...ana, role: "demo" });
    expect((await post([{ t: "rating", v: "up" }])).status).toBe(204);
    expect(await stored()).toEqual([]);
  });

  it("limita o volume (20 por envio, 120 por minuto por membro)", async () => {
    const many = Array.from({ length: 50 }, () => ({ t: "review", v: "approved" }));
    await post(many);
    expect(await stored()).toHaveLength(20);
    for (let i = 0; i < 5; i++) await post(many);
    const r = await post(many);
    expect(r.status).toBe(429);
    expect((await stored()).length).toBeLessThanOrEqual(120);
  });

  it("só administradores veem o resumo, que soma avaliações, estilos, ajustes e erros", async () => {
    await post([
      { t: "rating", v: "up", style: "marca-texto" },
      { t: "rating", v: "down", style: "neon" },
      { t: "review", v: "rejected" },
      { t: "export", style: "marca-texto", adj: { trim: true } },
      { t: "export", captions: false, adj: {} },
      { t: "error", stage: "export", kind: "memory" },
    ]);
    expect((await adminFeedback()).status).toBe(403);
    vi.mocked(getSession).mockResolvedValue(admin);
    const s = await (await adminFeedback()).json();
    expect(s.ratings).toEqual({ up: 1, down: 1 });
    expect(s.review.rejected).toBe(1);
    expect(s.exports).toBe(2);
    expect(Object.fromEntries(s.styles)).toEqual({ "marca-texto": 1, "sem-legenda": 1 });
    expect(s.adjustments).toMatchObject({ trim: 1, none: 1 });
    expect(s.errors).toEqual([["export:memory", 1]]);
  });

  it("dados com mais de 180 dias são apagados pela limpeza diária", async () => {
    await db.put("fb-events", "old", { t: "review", v: "approved", day: "2020-01-01", id: "old" });
    await post([{ t: "review", v: "approved" }]);
    const r = await storageCron(new Request("http://localhost/api/cron/storage", { headers: { authorization: "Bearer c" } }));
    expect((await r.json()).feedbackRemoved).toBe(1);
    expect((await stored()).map((e) => e.id)).not.toContain("old");
    expect(await stored()).toHaveLength(1);
  });

  it("contexto do corte: só modo, receita, estilo e faixa de duração; ajustes viram contagens", () => {
    const clip = {
      start: 10,
      end: 50,
      edits: { preset: "dinamico", captionStyle: "marca-texto", captions: true, trimStart: 2, trimEnd: 0, manualCuts: [{ start: 1, end: 2 }], splits: [], wordEdits: { 3: "texto" }, hiddenWords: [4], reframe: "auto", showHookTitle: false },
    } as never;
    expect(clipContext({ settings: { editMode: "full" } } as never, clip)).toEqual({ mode: "full", preset: "dinamico", style: "marca-texto", captions: true, dur: "30-45" });
    expect(adjustments(clip)).toEqual({ trim: true, cuts: 1, splits: 0, words: 2, framing: false, hook: false });
    expect(durBucket(95)).toBe("90+");
  });
});

describe("mensagens de erro em português do Brasil", () => {
  it("erros do navegador em inglês viram explicações em português", () => {
    expect(userMessage(new TypeError("Failed to fetch"), "Falha ao exportar.")).toMatch(/Sem conexão com o servidor/);
    expect(userMessage(new DOMException("The quota has been exceeded.", "QuotaExceededError"), "x")).toMatch(/sem espaço/);
    expect(userMessage(new Error("Array buffer allocation failed"), "x")).toMatch(/sem memória/);
    expect(userMessage(new Error("Unsupported codec avc1.64002A"), "x")).toMatch(/não conseguiu ler esse vídeo/);
  });

  it("mensagens do Clipo em português passam sem mudança; inglês desconhecido vira a mensagem padrão com detalhe", () => {
    expect(userMessage(new Error("O vídeo original não está neste aparelho."), "x")).toBe("O vídeo original não está neste aparelho.");
    expect(userMessage(new Error("Something odd happened"), "Falha ao exportar.")).toBe("Falha ao exportar. (detalhe técnico: Something odd happened)");
    expect(userMessage(null, "Falha ao exportar.")).toBe("Falha ao exportar.");
    expect(errorKind(new TypeError("Failed to fetch"))).toBe("network");
  });
});
