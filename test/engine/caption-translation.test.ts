import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { POST as copyRoute } from "@/app/api/ai/copy/route";
import { languageNotice, languageSummary, needsTranslation, translationNotice } from "@/engine/language";
import { reapplyTranslation, revertTranslation, translateProject } from "@/engine/translate";
import type { Word } from "@/engine/types";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";

const words = (text: string, start = 0): Word[] => text.split(" ").map((w, i) => ({ w, s: start + i * 0.4, e: start + i * 0.4 + 0.35 }) as Word);

const PT: Record<string, string> = {
  "I found diamonds on day one.": "Achei diamantes no primeiro dia.",
  "The caves are wild.": "As cavernas são insanas.",
  "Diamonds on day one": "Diamantes no primeiro dia",
  "You won't believe this cave": "Você não vai acreditar nesta caverna",
};

function project() {
  return {
    words: [...words("I found diamonds on day one."), ...words("The caves are wild.", 4)],
    detectedLanguage: "en",
    clips: [
      { id: "c1", title: "Diamonds on day one", hookLine: "You won't believe this cave", edits: { hookTitle: "You won't believe this cave" } as { captionLanguage?: string; hookTitle?: string } },
    ],
  } as Parameters<typeof translateProject>[0];
}

const ok = vi.fn(async (lines: string[]) => ({ ok: true, provider: "Groq (gratuito)", lines: lines.map((l) => PT[l] ?? `PT:${l}`) }));

describe("legendas, títulos e ganchos no idioma escolhido (áudio original preservado)", () => {
  it("vídeo em inglês com português escolhido: tudo traduzido e marcado como tradução", async () => {
    const p = project();
    expect(needsTranslation("pt", "en")).toBe(true);
    const r = await translateProject(p, "pt", ok);
    expect(r.ok).toBe(true);
    expect(p.captionTranslation!.segments.map((s) => s.text)).toEqual(["Achei diamantes no primeiro dia.", "As cavernas são insanas."]);
    expect(p.clips[0]).toMatchObject({ title: "Diamantes no primeiro dia", hookLine: "Você não vai acreditar nesta caverna", edits: { captionLanguage: "pt", hookTitle: "Você não vai acreditar nesta caverna" } });
    // the transcript (and the audio) stay in English
    expect(p.words[0].w).toBe("I");
    const s = languageSummary({ ...p, transcriptSource: "whisper" });
    expect(s).toMatchObject({ audio: { language: "en" }, transcript: "en", captions: { language: "pt", translated: true }, copy: "pt" });
    expect(translationNotice("pt", "en", { ok: true })).toMatch(/traduzidos de Inglês para Português.*áudio original em Inglês foi mantido/);
  });

  it("falha na tradução: nada muda e o aviso diz que NÃO foi traduzido", async () => {
    const p = project();
    const before = structuredClone(p);
    let n = 0;
    const flaky = vi.fn(async (lines: string[]) => (++n === 2 ? { ok: false, error: "Muitas traduções agora. Tente em alguns minutos." } : { ok: true, lines: lines.map((l) => `PT:${l}`) }));
    const r = await translateProject(p, "pt", flaky);
    expect(r).toEqual({ ok: false, error: "Muitas traduções agora. Tente em alguns minutos." });
    expect(p).toEqual(before); // all or nothing
    const note = translationNotice("pt", "en", r);
    expect(note).toMatch(/não foi concluída/);
    expect(note).toMatch(/ficaram em Inglês/);
    expect(note).not.toMatch(/traduzidos de/);
    expect(languageSummary({ ...p, transcriptSource: "whisper" }).captions).toEqual({ language: "en", translated: false });
  });

  it("resposta incompleta do tradutor (linhas faltando ou vazias) conta como falha", async () => {
    const short = vi.fn(async (lines: string[]) => ({ ok: true, lines: lines.slice(1) }));
    expect((await translateProject(project(), "pt", short)).ok).toBe(false);
    const blank = vi.fn(async (lines: string[]) => ({ ok: true, lines: lines.map(() => " ") }));
    expect((await translateProject(project(), "pt", blank)).ok).toBe(false);
  });

  it("áudio já no idioma escolhido: nada a traduzir", async () => {
    expect(needsTranslation("pt", "pt")).toBe(false);
    expect(needsTranslation(undefined, "en")).toBe(false);
    expect(needsTranslation("", "en")).toBe(false);
    const p = { ...project(), detectedLanguage: "pt" };
    expect((await translateProject(p, "pt", ok)).ok).toBe(false);
  });

  it("voltar ao original e reaplicar sem nova chamada; títulos editados pelo criador são respeitados", async () => {
    const p = project();
    await translateProject(p, "pt", ok);
    p.clips[0].title = "Meu título";
    revertTranslation(p);
    expect(p.clips[0]).toMatchObject({ title: "Meu título", hookLine: "You won't believe this cave", edits: { captionLanguage: undefined } });
    const calls = ok.mock.calls.length;
    reapplyTranslation(p);
    expect(ok.mock.calls.length).toBe(calls);
    expect(p.clips[0]).toMatchObject({ title: "Meu título", hookLine: "Você não vai acreditar nesta caverna", edits: { captionLanguage: "pt" } });
  });

  it("aviso de idioma esperado diferente não diz que houve tradução", () => {
    expect(languageNotice("pt", "en")).toMatch(/áudio estaria em Português, mas ele está em Inglês/);
    expect(languageNotice("pt", "en")).toMatch(/nada foi traduzido nessa etapa/);
  });
});

describe("descrição no idioma escolhido", () => {
  beforeEach(async () => {
    (db as unknown as { reset(): void }).reset();
    env.groqKey = "";
    env.anthropicKey = "";
    await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
    vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  });

  it("sem IA e texto em inglês com português pedido: o aviso diz que o texto ficou em inglês", async () => {
    const r = await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Diamonds", text: "I found diamonds on day one.", language: "pt", source: "en" }) }));
    const j = await r.json();
    expect(j.note).toMatch(/não está disponível agora para escrever em Português/);
    expect(j.note).toMatch(/em Inglês/);
    expect(j.translated).toBe(false);
  });

  it("com IA: pede para escrever em português traduzindo o sentido da fala em inglês", async () => {
    env.groqKey = "gk_test";
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("boom", { status: 500 }));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await copyRoute(new Request("http://localhost/api/ai/copy", { method: "POST", body: JSON.stringify({ title: "Diamonds", text: "I found diamonds on day one.", language: "pt", source: "en" }) }));
    const sent = JSON.parse(String((spy.mock.calls[0][1] as RequestInit).body));
    const all = JSON.stringify(sent.messages);
    expect(all).toMatch(/Escreva tudo em Português \(pt\)/);
    expect(all).toMatch(/em Inglês; escreva em Português, traduzindo o sentido/);
    spy.mockRestore();
  });
});
