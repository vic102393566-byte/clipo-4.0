import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { POST as copyRoute } from "@/app/api/ai/copy/route";
import { env } from "@/lib/env";
import { setMemberStatus } from "@/lib/members";
import { cleanHashtags, cleanText, entitiesOf, keywordsOf, ruleCopy, shapeAiCopy, subjectOf } from "@/lib/post-copy";
import { perPlatformTexts } from "@/lib/zernio";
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
    for (const t of c.hashtags) expect(`${TEXT} reserva emergencia`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "")).toContain(t);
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
    expect(keywordsOf("então tipo assim a gente vai falar de investimento investimento renda", 2)).toEqual(["investimento", "renda"]);
  });

  it("resposta da IA passa pelo mesmo filtro", () => {
    const fb = ruleCopy({ title: "t", text: TEXT });
    const c = shapeAiCopy({ title: "Isso vai viralizar", caption: "Guarde 6 meses. Resultado garantido!", hashtags: ["viral", "reserva", "fyp"], cta: "Curta e siga", titles: [] }, fb, "Groq");
    expect(c.source).toBe("ia");
    // the AI's grounded tag first, then the clip's own names and words; no generic tag survives
    expect(c.hashtags[0]).toBe("reserva");
    expect(c.hashtags).not.toContain("viral");
    expect(c.hashtags).not.toContain("fyp");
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
    // no key names or configuration details for the creator
    expect(j.note).toMatch(/palavras do corte/);
    expect(j.note).not.toMatch(/chave|groq|configur/i);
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

const MINE =
  "Hoje eu entrei no Minecraft hardcore e achei diamante logo na primeira caverna. No Minecraft, diamante assim tão cedo é muito raro. O Creeper explodiu bem do meu lado e eu quase perdi tudo.";

describe("assunto do corte: nomes, jogos e temas", () => {
  it("reconhece Minecraft e põe o jogo no título e nas hashtags", () => {
    const s = subjectOf("Achei diamante logo de cara", MINE);
    expect(s.topic).toBe("Minecraft");
    const c = ruleCopy({ title: "Achei diamante logo de cara", text: MINE, category: "gaming" });
    expect(c.variants.youtube.title).toMatch(/Minecraft/);
    expect(c.hashtags[0]).toBe("minecraft");
    expect(c.hashtags).toContain("diamante");
    expect(c.hashtags).toContain("games");
  });

  it("não inventa: sem jogo citado, nenhuma hashtag de jogo", () => {
    const c = ruleCopy({ title: "Reserva", text: TEXT, category: "edutainment" });
    expect(c.subject.entities).toEqual(["Tesouro Selic"]);
    expect(c.hashtags).not.toContain("minecraft");
    expect(c.hashtags).not.toContain("games");
  });

  it("nomes próprios repetidos no meio da frase viram assunto (pessoas, canais)", () => {
    expect(entitiesOf("Ontem o Casimiro falou do jogo. Depois o Casimiro riu muito. A Maria só ouviu.")).toEqual(["Casimiro"]);
  });

  it("cada rede tem um texto diferente, no tamanho dela", () => {
    const c = ruleCopy({ title: "Achei diamante logo de cara", text: MINE, category: "gaming" });
    const v = c.variants;
    expect(v.youtube.hashtags.length).toBeLessThanOrEqual(3);
    expect(v.facebook.hashtags.length).toBeLessThanOrEqual(3);
    expect(v.tiktok.hashtags.length).toBeLessThanOrEqual(5);
    expect(new Set([v.youtube.caption, v.tiktok.caption, v.instagram.caption]).size).toBe(3);
    expect(v.instagram.caption).toMatch(/comentários/);
    expect(v.tiktok.caption.split("\n\n")[0].length).toBeLessThanOrEqual(150);
  });

  it("corte sem fala (só música ou sem legenda) ainda gera texto pelo título", () => {
    const c = ruleCopy({ title: "Gol de bicicleta no Brasileirão", text: "" });
    expect(c.title).toMatch(/Brasileirão/);
    expect(c.hashtags).toContain("brasileirao");
    expect(c.variants.tiktok.caption.length).toBeGreaterThan(5);
  });

  it("idioma dos textos: inglês fica em inglês; o assunto vale em qualquer idioma", () => {
    const c = ruleCopy({ title: "Found diamonds", text: "I found diamonds in Minecraft on day one. Minecraft caves are wild.", language: "en", category: "gaming" });
    expect(c.language).toBe("en");
    expect(c.cta).toMatch(/comments/);
    expect(c.hashtags).toContain("gaming");
  });

  it("IA: hashtag sem relação com o corte é descartada", () => {
    const fb = ruleCopy({ title: "Achei diamante", text: MINE, category: "gaming" });
    const c = shapeAiCopy({ title: "Diamante no Minecraft", caption: "Sorte demais.", hashtags: ["minecraft", "fortnite", "receitas", "minecrafthardcore"], cta: "", titles: [], tiktok: { title: "t", caption: "Diamante! #minecraft #fyp", hashtags: ["minecraft", "valorant"] } }, fb, "Groq", MINE);
    expect(c.hashtags).toContain("minecraft");
    expect(c.hashtags).toContain("minecrafthardcore");
    expect(c.hashtags).not.toContain("fortnite");
    expect(c.hashtags).not.toContain("receitas");
    expect(c.variants.tiktok.hashtags).not.toContain("valorant");
    // tags written inside the AI text are replaced by the grounded list (no "#fyp")
    expect(c.variants.tiktok.caption).not.toMatch(/#fyp/);
    expect(c.variants.facebook.title).toBe("Diamante no Minecraft");
  });
});

describe("rota /api/ai/copy: IA com regras como reserva", () => {
  beforeEach(async () => {
    (db as unknown as { reset(): void }).reset();
    env.groqKey = "";
    env.anthropicKey = "";
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  });

  it("usa a Groq gratuita com categoria, assunto e idioma no pedido; Facebook tem texto próprio", async () => {
    env.groqKey = "gk_test";
    let sent: { messages: { content: string }[]; temperature: number } | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      sent = JSON.parse(String(init?.body));
      const v = (t: string) => ({ title: t, caption: "Achei diamante no Minecraft hardcore.", hashtags: ["minecraft", "diamante"] });
      return Response.json({ choices: [{ message: { content: JSON.stringify({ titles: ["Diamante no 1º dia?"], title: "Diamante no Minecraft", caption: "c", hashtags: ["minecraft"], cta: "Você já achou?", youtube: v("YT Minecraft"), tiktok: v("TT"), instagram: v("IG"), facebook: v("FB Minecraft") }) } }] });
    });
    const r = await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Achei diamante", text: MINE, category: "gaming", language: "pt" }) }));
    const j = await r.json();
    expect(j.source).toBe("ia");
    expect(j.variants.facebook.title).toBe("FB Minecraft");
    expect(j.variants.youtube.title).toBe("YT Minecraft");
    const prompt = sent!.messages.map((m) => m.content).join("\n");
    expect(prompt).toMatch(/Assunto principal detectado: Minecraft/);
    expect(prompt).toMatch(/gaming/);
    expect(prompt).toMatch(/Português/i);
  });

  it("gerar de novo pede títulos diferentes, com mais variação", async () => {
    env.groqKey = "gk_test";
    let sent: { messages: { content: string }[]; temperature: number } | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      sent = JSON.parse(String(init?.body));
      return Response.json({ choices: [{ message: { content: "{}" } }] });
    });
    await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Achei diamante", text: MINE, avoid: ["Título velho"] }) }));
    expect(sent!.temperature).toBeGreaterThan(0.5);
    expect(sent!.messages[1].content).toMatch(/Título velho/);
  });

  it("corte sem fala: responde pelo título, sem erro", async () => {
    const r = await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Gol no Brasileirão", text: "" }) }));
    expect(r.status).toBe(200);
    expect((await r.json()).hashtags).toContain("brasileirao");
  });
});

describe("texto próprio por rede na publicação", () => {
  it("só as redes publicadas, com limites", () => {
    const out = perPlatformTexts({ youtube: { title: "x".repeat(150), caption: "yt" }, tiktok: { title: "t", caption: "tt" }, evil: { caption: "z" } }, ["youtube", "tiktok"]);
    expect(Object.keys(out)).toEqual(["youtube", "tiktok"]);
    expect(out.youtube!.title.length).toBe(100);
    expect(perPlatformTexts("lixo", ["youtube"])).toEqual({});
  });
});
