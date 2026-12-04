// Spoken language of the clip: picked by the creator, or detected by the
// transcriber. The captions are always written in the language that is heard;
// the default used to be Portuguese for every video, so an English video got
// Portuguese captions (Whisper translated it) over English audio.

export type SpokenLanguage = "auto" | "pt" | "en" | "es" | "fr" | "de" | "it" | "ja" | "ko" | "hi" | "ar" | "ru" | "zh";

export const LANGUAGES: { id: SpokenLanguage; label: string }[] = [
  { id: "auto", label: "Detectar automaticamente" },
  { id: "pt", label: "Português" },
  { id: "en", label: "Inglês" },
  { id: "es", label: "Espanhol" },
  { id: "fr", label: "Francês" },
  { id: "de", label: "Alemão" },
  { id: "it", label: "Italiano" },
  { id: "ja", label: "Japonês" },
  { id: "ko", label: "Coreano" },
  { id: "hi", label: "Hindi" },
  { id: "ar", label: "Árabe" },
  { id: "ru", label: "Russo" },
  { id: "zh", label: "Chinês" },
];

export const languageLabel = (id: string | null | undefined) => LANGUAGES.find((l) => l.id === id)?.label ?? (id ? id.toUpperCase() : "—");

const ISO3: Record<string, string> = {
  por: "pt",
  eng: "en",
  spa: "es",
  fra: "fr",
  fre: "fr",
  deu: "de",
  ger: "de",
  ita: "it",
  jpn: "ja",
  kor: "ko",
  hin: "hi",
  ara: "ar",
  rus: "ru",
  zho: "zh",
  chi: "zh",
};

/** ISO 639-2 code written in the video file → ISO 639-1 ("eng" → "en"); null when unknown. */
export function languageFromTrackCode(code: string | null | undefined): string | null {
  const c = String(code ?? "")
    .toLowerCase()
    .trim();
  if (!c || c === "und" || c === "mul" || c === "zxx") return null;
  if (c.length === 2) return c;
  return ISO3[c] ?? null;
}

const NAMES: Record<string, string> = { portuguese: "pt", english: "en", spanish: "es", french: "fr", german: "de", italian: "it", japanese: "ja", korean: "ko", hindi: "hi", arabic: "ar", russian: "ru", chinese: "zh" };

/** What Whisper reports ("english", "en") → ISO 639-1. */
export function languageFromWhisper(v: unknown): string | null {
  const s = String(v ?? "")
    .toLowerCase()
    .trim();
  if (!s) return null;
  if (s.length === 2) return s;
  return NAMES[s] ?? null;
}

/**
 * The language sent to Whisper: always "auto". A forced language that is not the
 * one spoken makes Whisper TRANSLATE (Portuguese captions over English audio), and
 * neither the creator's pick nor the file's track tag is proof of what is heard.
 * Both remain the *expected* language, compared with the detected one afterwards.
 */
export function transcriptionLanguage(): "auto" {
  return "auto";
}

/** What the creator or the file says should be heard ("auto" = no expectation). */
export function expectedLanguage(chosen: string | undefined, trackLanguage: string | null): string | null {
  if (chosen && chosen !== "auto") return chosen;
  return trackLanguage;
}

/** A notice when the detected language is not the expected one (nothing is translated or forced). */
export function languageNotice(expected: string | null, heard: string | null): string | null {
  if (!expected || !heard || expected.slice(0, 2) === heard.slice(0, 2)) return null;
  return `Você indicou ${languageLabel(expected)}, mas o áudio está em ${languageLabel(heard)}. As legendas foram escritas em ${languageLabel(heard)}, o idioma falado; nada foi traduzido.`;
}
