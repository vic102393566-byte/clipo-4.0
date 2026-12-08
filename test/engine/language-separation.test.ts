import { describe, expect, it } from "vitest";
import { languageNotice, languageSummary } from "@/engine/language";
import { ruleCopy } from "@/lib/post-copy";

describe("quatro idiomas separados: áudio, transcrição, legendas e textos", () => {
  it("vídeo em inglês: áudio preservado em inglês, legenda traduzida para português", () => {
    const s = languageSummary({
      detectedLanguage: "en",
      transcriptSource: "whisper",
      captionTranslation: { language: "pt" },
      clips: [{ edits: { captionLanguage: "pt" } }],
    });
    expect(s.audio.language).toBe("en");
    expect(s.transcript).toBe("en");
    expect(s.captions).toEqual({ language: "pt", translated: true });
    // titles follow the captions by default; the publish screen can pick another
    expect(s.copy).toBe("pt");
  });

  it("legenda sem tradução fica no idioma falado", () => {
    const s = languageSummary({ detectedLanguage: "en", transcriptSource: "local", clips: [{ edits: {} }] });
    expect(s.captions).toEqual({ language: "en", translated: false });
  });

  it("idioma de legenda escolhido sem tradução pronta não finge tradução", () => {
    const s = languageSummary({ detectedLanguage: "en", transcriptSource: "whisper", clips: [{ edits: { captionLanguage: "es" } }] });
    expect(s.captions).toEqual({ language: "en", translated: false });
  });

  it("várias faixas de áudio: mostra a faixa escolhida e o idioma dela", () => {
    const s = languageSummary({ detectedLanguage: "en", transcriptSource: "whisper", audio: { tracks: 3, chosen: 0, language: "en" } });
    expect(s.audio).toEqual({ language: "en", track: { chosen: 0, total: 3 } });
  });

  it("sem transcrição (só cortes pelas pausas) não é tratado como idioma", () => {
    expect(languageSummary({ detectedLanguage: "pt", transcriptSource: "none" }).transcript).toBeNull();
  });

  it("faixa dublada ausente não vira falha de transcrição: só um aviso quando o idioma ouvido difere", () => {
    expect(languageNotice("pt", "en")).toMatch(/nada foi traduzido nessa etapa/);
    expect(languageNotice("en", "en")).toBeNull();
  });

  it("textos de publicação no idioma pedido, independente do áudio", () => {
    const text = "I found diamonds in Minecraft on day one. Minecraft caves are wild.";
    expect(ruleCopy({ title: "Diamonds", text, language: "en" }).cta).toMatch(/comments/);
    expect(ruleCopy({ title: "Diamantes", text, language: "pt" }).cta).toMatch(/comentários/);
    expect(ruleCopy({ title: "Diamantes", text, language: "es" }).cta).toMatch(/comentarios/);
  });
});
