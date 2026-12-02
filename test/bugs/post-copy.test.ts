import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { POST as copyRoute } from "@/app/api/ai/copy/route";
import { env } from "@/lib/env";
import { setMemberStatus } from "@/lib/members";
import { cleanHashtags, cleanText, keywordsOf, ruleCopy, shapeAiCopy } from "@/lib/post-copy";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";

const TEXT =
  "Você sabia que a reserva de emergência precisa cobrir seis meses de gastos? A reserva fica no Tesouro Selic ou num CDB de liquidez diária. Sem reserva, qualquer imprevisto vira dívida no cartão.";

describe("descrição e hashtags sem IA (regras gratuitas)", () => {
  it("hashtags saem das palavras ditas no corte", () => {
    const c = ruleCopy({ title: "Reserva de emergência: quanto guardar", text: TEXT });
    expect(c.source).toBe("regras");
    expect(c.hashtags.length).toBeGreaterThanOrEqual(3);
    expect(c.hashtags).toContain("reserva");
    for (const t of c.hashtags) expect(`${TEXT} reserva emergencia`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")).toContain(t);
  });

  it("nunca gera hashtags genéricas de viralização", () => {
    expect(cleanHashtags(["#viral", "fyp", "ForYou", "#Finanças Pessoais", "explore", "reserva"], 5)).toEqual(["financaspessoais", "reserva"]);
  });

  it("remove promessas falsas de viralização", () => {
    expect(cleanText("Dica de ouro. Esse vídeo vai viralizar! Salve para depois.", 300)).toBe("Dica de ouro. Salve para depois.");
    expect(cleanText("Resultado garantido em 7 dias.", 300)).toBe("");
  });

  it("textos por rede respeitam os limites (YouTube: título ≤ 100, até 3 hashtags)", () => {
    const c = ruleCopy({ title: "x".repeat(150), text: TEXT });
    expect(c.variants.youtube.title.length).toBeLessThanOrEqual(100);
    expect(c.variants.youtube.hashtags.length).toBeLessThanOrEqual(3);
    expect(c.variants.tiktok.caption).toMatch(/#/);
  });

  it("CTA ligado à conversa, no idioma do vídeo, nunca 'curta e siga'", () => {
    expect(ruleCopy({ title: "t", text: TEXT }).cta).toMatch(/comentários/);
    expect(ruleCopy({ title: "t", text: "Money is not the goal.", language: "en" }).cta).toMatch(/comments/);
    expect(ruleCopy({ title: "t", text: TEXT }).cta).not.toMatch(/curta|siga/i);
  });

  it("palavras-chave ignoram palavras vazias", () => {
    expect(keywordsOf("então tipo assim a gente vai falar de investimento investimento", 2)).toEqual(["investimento", "falar"]);
  });

  it("resposta da IA passa pelo mesmo filtro", () => {
    const fb = ruleCopy({ title: "t", text: TEXT });
    const c = shapeAiCopy({ title: "Isso vai viralizar", caption: "Guarde 6 meses. Resultado garantido!", hashtags: ["viral", "reserva", "fyp"], cta: "Curta e siga", titles: [] }, fb, "Groq");
    expect(c.source).toBe("ia");
    expect(c.hashtags).toEqual(["reserva"]);
    expect(c.caption).toBe("Guarde 6 meses.");
    expect(c.title).toBe(fb.title); // the promise was removed, the fallback title stays
  });
});

describe("rota /api/ai/copy", () => {
  beforeEach(async () => {
    (db as unknown as { reset(): void }).reset();
    env.groqKey = "";
    env.anthropicKey = "";
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  });

  it("sem chave de IA, responde 200 com texto pelas regras (antes: erro 'IA não configurada')", async () => {
    const r = await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Reserva", text: TEXT }) }));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.source).toBe("regras");
    expect(j.note).toMatch(/sem IA/);
    expect(j.variants.instagram.caption.length).toBeGreaterThan(10);
  });

  it("IA fora do ar: cai para as regras, sem deixar o criador sem texto", async () => {
    env.groqKey = "gk_test";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("boom", { status: 500 }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Reserva", text: TEXT }) }));
    expect(r.status).toBe(200);
    expect((await r.json()).source).toBe("regras");
  });
});
