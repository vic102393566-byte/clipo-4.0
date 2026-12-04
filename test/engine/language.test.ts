import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { POST as transcribeRoute } from "@/app/api/transcribe/route";
import { expectedLanguage, languageFromTrackCode, languageFromWhisper, languageNotice, transcriptionLanguage } from "@/engine/language";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";

describe("idioma do áudio", () => {
  it("códigos das faixas do arquivo viram idiomas", () => {
    expect(languageFromTrackCode("eng")).toBe("en");
    expect(languageFromTrackCode("por")).toBe("pt");
    expect(languageFromTrackCode("spa")).toBe("es");
    expect(languageFromTrackCode("und")).toBeNull();
    expect(languageFromTrackCode("")).toBeNull();
  });

  it("o que o Whisper detecta vira código curto", () => {
    expect(languageFromWhisper("english")).toBe("en");
    expect(languageFromWhisper("Portuguese")).toBe("pt");
    expect(languageFromWhisper("es")).toBe("es");
    expect(languageFromWhisper(undefined)).toBeNull();
  });

  it("nunca força o Whisper: a escolha do criador e a etiqueta da faixa são só o idioma esperado", () => {
    expect(transcriptionLanguage()).toBe("auto");
    expect(expectedLanguage("pt", "en")).toBe("pt");
    expect(expectedLanguage("auto", "en")).toBe("en");
    expect(expectedLanguage("auto", null)).toBeNull();
  });

  it("avisa quando o áudio não está no idioma indicado", () => {
    expect(languageNotice("pt", "en")).toMatch(/Inglês/);
    expect(languageNotice("pt", "pt")).toBeNull();
    expect(languageNotice(null, "en")).toBeNull();
  });
});

describe("transcrição: 'auto' não força português (causa das legendas em PT com áudio em EN)", () => {
  let sent: FormData | null = null;
  beforeEach(async () => {
    (db as unknown as { reset(): void }).reset();
    env.groqKey = "gk_test";
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
    sent = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => {
      sent = init?.body as FormData;
      return Response.json({ text: "Hello there", language: "english", words: [{ word: "Hello", start: 0, end: 0.4 }], segments: [{ text: "Hello there.", start: 0, end: 1 }] });
    });
  });

  const req = (language: string) => {
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(32_044)], { type: "audio/wav" }), "a.wav");
    fd.append("language", language);
    return new Request("http://localhost/api/transcribe", { method: "POST", body: fd });
  };

  it("sem idioma escolhido, o servidor deixa o Whisper detectar e devolve o idioma", async () => {
    const r = await transcribeRoute(req("auto"));
    expect(r.status).toBe(200);
    expect(sent!.has("language")).toBe(false);
    expect((await r.json()).language).toBe("en");
  });

  it("idioma escolhido é enviado como está", async () => {
    await transcribeRoute(req("en"));
    expect(sent!.get("language")).toBe("en");
  });

  it("valor inválido não é repassado ao provedor", async () => {
    await transcribeRoute(req("português; drop"));
    expect(sent!.has("language")).toBe(false);
  });
});

describe("tradução de legendas: só com IA gratuita", () => {
  beforeEach(async () => {
    (db as unknown as { reset(): void }).reset();
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  });
  const post = (body: unknown) => new Request("http://localhost/api/ai/translate", { method: "POST", body: JSON.stringify(body) });

  it("sem serviço gratuito configurado, informa que está indisponível", async () => {
    env.groqKey = "";
    const { GET, POST } = await import("@/app/api/ai/translate/route");
    expect((await (await GET()).json()).available).toBe(false);
    const r = await POST(post({ lines: ["Olá"], target: "en" }));
    expect(r.status).toBe(503);
  });

  it("com Groq, traduz frase a frase e nunca chama outro provedor", async () => {
    env.groqKey = "gk_test";
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (u) => {
      calls.push(String(u));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ lines: ["The bank charges a fee.", "Nobody notices."] }) } }] });
    });
    const { POST } = await import("@/app/api/ai/translate/route");
    const r = await POST(post({ lines: ["O banco cobra uma taxa.", "Ninguém percebe."], target: "en", source: "pt" }));
    expect(r.status).toBe(200);
    expect((await r.json()).lines).toEqual(["The bank charges a fee.", "Nobody notices."]);
    expect(calls.every((c) => c.includes("groq"))).toBe(true);
  });

  it("idioma de destino inválido é recusado", async () => {
    env.groqKey = "gk_test";
    const { POST } = await import("@/app/api/ai/translate/route");
    expect((await POST(post({ lines: ["Olá"], target: "xx" }))).status).toBe(400);
  });
});
