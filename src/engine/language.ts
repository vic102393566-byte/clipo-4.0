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

/** The language to transcribe with: the creator's choice, else the track's own tag, else auto. */
export function transcriptionLanguage(chosen: string | undefined, trackLanguage: string | null): string {
  if (chosen && chosen !== "auto") return chosen;
  return trackLanguage ?? "auto";
}
