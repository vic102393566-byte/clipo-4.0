import "server-only";
import { env } from "./env";

// ElevenLabs: narration (text to speech) and original music (Eleven Music).
// Official API, commercial use allowed on paid plans.

const BASE = "https://api.elevenlabs.io";

export class ElevenError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function call(path: string, init: RequestInit = {}) {
  if (!env.elevenKey) throw new ElevenError("A narração com IA não está disponível no momento.", 503);
  const r = await fetch(BASE + path, { ...init, headers: { "xi-api-key": env.elevenKey, "content-type": "application/json", ...(init.headers ?? {}) }, cache: "no-store" });
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    let msg = `ElevenLabs respondeu ${r.status}`;
    try {
      const j = JSON.parse(body) as { detail?: { message?: string; status?: string } | string };
      const d = typeof j.detail === "string" ? j.detail : (j.detail?.message ?? j.detail?.status);
      if (d) msg = d;
    } catch {}
    throw new ElevenError(msg, r.status);
  }
  return r;
}

export type Voice = { id: string; name: string; description: string };

let voiceCache: { at: number; voices: Voice[] } | null = null;

const PT: Record<string, string> = {
  young: "jovem",
  middle_aged: "adulta",
  old: "madura",
  professional: "profissional",
  pleasant: "agradável",
  excited: "animada",
  casual: "descontraída",
  crisp: "nítida",
  calm: "calma",
  confident: "confiante",
  warm: "acolhedora",
  deep: "grave",
  friendly: "simpática",
  energetic: "enérgica",
  narration: "narração",
  conversational: "conversa",
  classy: "elegante",
  hyped: "empolgada",
  upbeat: "animada",
  smooth: "suave",
  raspy: "rouca",
  husky: "rouca",
  soft: "suave",
  chill: "tranquila",
  serious: "séria",
  authoritative: "firme",
  mature: "madura",
  articulate: "articulada",
  sassy: "atrevida",
  intense: "intensa",
  relaxed: "relaxada",
};

let planCache: { at: number; tier: string; used: number; limit: number } | null = null;

/** Plan of the ElevenLabs account (music needs a paid plan). */
export async function accountPlan() {
  if (planCache && Date.now() - planCache.at < 600_000) return planCache;
  const r = await call("/v1/user/subscription");
  const j = (await r.json()) as { tier?: string; character_count?: number; character_limit?: number };
  planCache = { at: Date.now(), tier: j.tier ?? "free", used: j.character_count ?? 0, limit: j.character_limit ?? 0 };
  return planCache;
}

type RawVoice = {
  voice_id: string;
  name: string;
  labels?: Record<string, string>;
  verified_languages?: { language?: string; locale?: string; accent?: string }[];
};

export async function listVoices(): Promise<Voice[]> {
  if (voiceCache && Date.now() - voiceCache.at < 3600_000) return voiceCache.voices;
  const r = await call("/v2/voices?page_size=60&sort=name&sort_direction=asc&include_total_count=false");
  const j = (await r.json()) as { voices?: RawVoice[] };
  const brazilian = (v: RawVoice) =>
    /brazil/i.test(v.labels?.accent ?? "") || (v.verified_languages ?? []).some((l) => /pt-br|brazil/i.test(`${l.locale ?? ""} ${l.accent ?? ""}`));
  const voices = (j.voices ?? [])
    .map((v) => {
      const gender = v.labels?.gender === "male" ? "masculina" : v.labels?.gender === "female" ? "feminina" : "";
      const tags = [v.labels?.age, v.labels?.descriptive ?? v.labels?.description].filter(Boolean).map((x) => PT[x!] ?? x!.replace(/_/g, " "));
      return {
        id: v.voice_id,
        name: v.name.split(" - ")[0],
        description: [brazilian(v) ? "PT-BR" : "", gender, ...tags].filter(Boolean).join(", "),
        br: brazilian(v),
      };
    })
    .sort((a, b) => Number(b.br) - Number(a.br) || a.name.localeCompare(b.name))
    .slice(0, 30)
    .map(({ id, name, description }) => ({ id, name, description }));
  voiceCache = { at: Date.now(), voices };
  return voices;
}

/** Spoken hook, in the language of the text (multilingual model). */
export async function speak(text: string, voiceId: string): Promise<ArrayBuffer> {
  const r = await call(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
      voice_settings: { stability: 0.4, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true },
    }),
  });
  return r.arrayBuffer();
}

/** An original instrumental track. */
export async function compose(prompt: string, seconds: number): Promise<ArrayBuffer> {
  const r = await call(`/v1/music?output_format=mp3_44100_128`, {
    method: "POST",
    body: JSON.stringify({
      prompt: `${prompt}. Instrumental only, no vocals, background music for a short social video.`,
      music_length_ms: Math.round(Math.min(120, Math.max(5, seconds)) * 1000),
      model_id: "music_v2_5",
      force_instrumental: true,
    }),
  });
  return r.arrayBuffer();
}

/** Rough mp3 duration from its byte size at 128 kbps. */
export const mp3Seconds = (bytes: number) => bytes / 16000;
