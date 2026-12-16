// Central place for configuration. Every integration is optional:
// when a key is missing the app falls back to a local behaviour.

import { parseAdminEmails } from "./admin-emails";
import { cleanCredential } from "./networks/credentials";

export const env = {
  googleClientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "",
  demoMode: process.env.NEXT_PUBLIC_DEMO_MODE === "1",
  // tolerant of commas/semicolons/spaces/newlines and quotes — see admin-emails.ts
  adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
  caktoSecret: process.env.CAKTO_WEBHOOK_SECRET ?? "",
  checkout: {
    criador: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_URL ?? "",
    pro: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_PRO ?? "",
    agencia: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_AGENCIA ?? "",
  },
  caktoCheckoutUrl: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_URL ?? "",
  supportWhatsapp: process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? "",
  groqKey: process.env.GROQ_API_KEY ?? "",
  openaiKey: process.env.OPENAI_API_KEY ?? "",
  anthropicKey: process.env.ANTHROPIC_API_KEY ?? "",
  claudeModel: process.env.CLAUDE_MODEL ?? "claude-opus-5-5",
  youtubeKey: process.env.YOUTUBE_API_KEY ?? "",
  zernioKey: process.env.ZERNIO_API_KEY ?? "",
  elevenKey: process.env.ELEVENLABS_API_KEY ?? "",
  blobToken: process.env.BLOB_READ_WRITE_TOKEN ?? "",
  // Cloudflare R2 (private bucket); see lib/r2.ts. Takes priority over Vercel Blob.
  r2: Boolean(process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET_NAME && (process.env.R2_ENDPOINT || process.env.R2_ACCOUNT_ID)),
  resendKey: process.env.RESEND_API_KEY ?? "",
  emailFrom: process.env.EMAIL_FROM ?? "", // e.g. "Clipo <acesso@seudominio.com>" (domain verified on Resend)
  databaseUrl: process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? "",
  graceDays: Number(process.env.ACCESS_GRACE_DAYS ?? 3),
};

function officialStatus() {
  const on = new Set((process.env.SOCIAL_DIRECT ?? "").split(/[,;\s]+/).map((s) => s.trim().toLowerCase()));
  const has = (...k: string[]) => k.every((x) => Boolean(cleanCredential(process.env[x])));
  const row = (id: string, creds: boolean) => ({ enabled: on.has(id) && creds, credentials: creds });
  return {
    youtube: row("youtube", Boolean((process.env.YOUTUBE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) && (process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET))),
    // current model: the Meta app + an Instagram login configuration; legacy: the Instagram Login app
    instagram: row("instagram", has("INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET") || (has("META_APP_ID", "META_APP_SECRET") && (has("META_IG_CONFIG_ID") || has("META_LOGIN_CONFIG_ID")))),
    facebook: row("facebook", has("META_APP_ID", "META_APP_SECRET")),
    tiktok: row("tiktok", has("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET")),
    linkedin: row("linkedin", has("LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET")),
    threads: row("threads", has("THREADS_APP_ID", "THREADS_APP_SECRET")),
    pinterest: row("pinterest", has("PINTEREST_APP_ID", "PINTEREST_APP_SECRET")),
    // the real state (heartbeat of the external cron) is in Admin → diagnóstico
    scheduler: has("CRON_SECRET") && process.env.SOCIAL_SCHEDULER !== "0",
  };
}

export function integrationStatus() {
  // text AI: the free Groq tier is used first when both exist
  const ai = env.groqKey ? "Groq · gpt-oss-120b (gratuito)" : env.anthropicKey ? `Claude (${env.claudeModel})` : null;
  return {
    google: Boolean(env.googleClientId),
    database: Boolean(env.databaseUrl),
    cakto: Boolean(env.caktoSecret),
    transcription: Boolean(env.groqKey || env.openaiKey),
    transcriptionProvider: env.groqKey ? "Groq Whisper" : env.openaiKey ? "OpenAI Whisper" : null,
    ai: Boolean(ai),
    aiProvider: ai,
    youtube: Boolean(env.youtubeKey),
    social: Boolean(env.zernioKey),
    voice: Boolean(env.elevenKey),
    storage: Boolean(env.blobToken || env.r2),
    storageProvider: env.r2 ? "Cloudflare R2" : env.blobToken ? "Vercel Blob" : null,
    // "Importar do Google Drive" (Picker, scope drive.file): client id + public browser key + project number
    drivePicker: Boolean(env.googleClientId && process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY && process.env.NEXT_PUBLIC_GOOGLE_APP_ID),
    translation: Boolean(env.groqKey),
    // official integrations (lib/networks): on = listed in SOCIAL_DIRECT and credentials present
    official: officialStatus(),
    email: Boolean(env.resendKey),
    demoMode: env.demoMode,
  };
}

export type IntegrationStatus = ReturnType<typeof integrationStatus>;
