import "server-only";
import { cred } from "../credentials";
import { failure, NetworkError, type NetworkProvider, type PublishContext, type TargetResult, type Tokens } from "../types";

// Threads, official (developers.facebook.com/documentation/threads), for the member's own profile.
//  - Its own app id/secret (the "Threads use case" of a Meta app): THREADS_APP_ID, THREADS_APP_SECRET.
//  - OAuth: threads.com/oauth/authorize (threads_basic, threads_content_publish) → code (1 h, single use)
//    → short-lived token (1 h) → long-lived token (60 days, th_exchange_token). A long-lived token can be
//    renewed once it is 24 h old (th_refresh_token): the daily cron does it (keepAlive), so an account that
//    does not publish for two months stays connected.
//  - Video: POST /{user}/threads (media_type=VIDEO, video_url, text) → container IN_PROGRESS | FINISHED |
//    ERROR | EXPIRED | PUBLISHED (Meta: check about once a minute) → POST /{user}/threads_publish. The cron
//    advances the processing step. Up to 5 min, 1 GB, MP4/MOV H.264; text up to 500 characters.
//  - 250 posts per profile per 24 h. No native scheduling: Clipo's queue sends at the time.
//  - Until Meta's App Review approves threads_content_publish, only accounts added as Threads testers
//    of the app can authorize it.

const AUTH = "https://threads.net/oauth/authorize";
const GRAPH = "https://graph.threads.net";
const V = "v1.0";
export const THREADS_SCOPES = ["threads_basic", "threads_content_publish"];
export const THREADS_MAX_SECONDS = 300;
export const THREADS_TEXT_MAX = 500;
const DAY = 86_400_000;

const appId = () => cred("THREADS_APP_ID");
const appSecret = () => cred("THREADS_APP_SECRET");

const STATUS_ERROR: Record<string, string> = {
  FAILED_DOWNLOADING_VIDEO: "O Threads não conseguiu baixar o vídeo. Tente de novo em alguns minutos.",
  FAILED_PROCESSING_AUDIO: "O Threads não aceitou o áudio do vídeo. Exporte de novo e tente outra vez.",
  FAILED_PROCESSING_VIDEO: "O Threads não conseguiu processar o vídeo. Exporte de novo e tente outra vez.",
  INVALID_ASPEC_RATIO: "O formato do vídeo não é aceito pelo Threads.",
  INVALID_BIT_RATE: "A qualidade do vídeo não é aceita pelo Threads. Exporte em qualidade menor.",
  INVALID_DURATION: "O Threads aceita vídeos de até 5 minutos.",
  INVALID_FRAME_RATE: "A taxa de quadros do vídeo não é aceita pelo Threads (23 a 60 fps).",
  INVALID_AUDIO_CHANNELS: "O áudio do vídeo não é aceito pelo Threads (mono ou estéreo).",
  INVALID_AUDIO_CHANNEL_LAYOUT: "O áudio do vídeo não é aceito pelo Threads (mono ou estéreo).",
};

/** Threads user ids are larger than JavaScript numbers: read them as text from the raw JSON. */
export const rawId = (text: string, key: string) => text.match(new RegExp(`"${key}"\\s*:\\s*"?(\\d+)"?`))?.[1] ?? null;

async function call<T>(r: Response): Promise<T> {
  if (!r.ok) throw await failure(r, "Threads");
  return (await r.json()) as T;
}

const longLived = async (short: string): Promise<{ access_token?: string; expires_in?: number }> => {
  const q = new URLSearchParams({ grant_type: "th_exchange_token", client_secret: appSecret(), access_token: short });
  const r = await fetch(`${GRAPH}/access_token?${q}`, { cache: "no-store" });
  return (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
};

async function finish(ctx: PublishContext, container: string): Promise<TargetResult> {
  const token = encodeURIComponent(ctx.tokens.access);
  const s = await call<{ status?: string; error_message?: string }>(await fetch(`${GRAPH}/${V}/${container}?fields=status,error_message&access_token=${token}`, { cache: "no-store" }));
  if (s.status === "IN_PROGRESS" || !s.status) return { state: "processing", remoteId: container, pending: container };
  if (s.status === "ERROR") return { state: "failed", remoteId: container, error: STATUS_ERROR[s.error_message ?? ""] ?? `O Threads não processou o vídeo (${s.error_message ?? "motivo não informado"}).` };
  if (s.status === "EXPIRED") return { state: "failed", remoteId: container, error: "O envio ao Threads expirou antes de ser publicado. Publique de novo." };
  // FINISHED (or PUBLISHED: publishing the same container again returns the existing post, never a duplicate)
  const r = await fetch(`${GRAPH}/${V}/${ctx.account.externalId}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: container, access_token: ctx.tokens.access }), cache: "no-store" });
  if (!r.ok) throw await failure(r, "Threads");
  const id = rawId(await r.text(), "id");
  if (!id) return { state: "published", remoteId: container, url: null };
  const link = await fetch(`${GRAPH}/${V}/${id}?fields=permalink&access_token=${token}`, { cache: "no-store" })
    .then((x) => (x.ok ? (x.json() as Promise<{ permalink?: string }>) : {}))
    .catch(() => ({}) as { permalink?: string });
  return { state: "published", remoteId: id, url: (link as { permalink?: string }).permalink ?? null };
}

export const threads: NetworkProvider = {
  platform: "threads",
  label: "Threads",
  scheduling: "queue",
  keepAlive: true,
  // renew well before the 60 days (a token can only be renewed while still valid)
  refreshAheadMs: 10 * DAY,
  configured: () => Boolean(appId() && appSecret()),
  missing: () => [!appId() && "THREADS_APP_ID", !appSecret() && "THREADS_APP_SECRET"].filter(Boolean) as string[],

  authorizeUrl({ state, redirectUri }) {
    const q = new URLSearchParams({ client_id: appId(), redirect_uri: redirectUri, response_type: "code", scope: THREADS_SCOPES.join(","), state });
    return `${AUTH}?${q}`;
  },

  async exchange({ code, redirectUri }): Promise<Tokens> {
    const r = await fetch(`${GRAPH}/oauth/access_token`, {
      method: "POST",
      body: new URLSearchParams({ client_id: appId(), client_secret: appSecret(), grant_type: "authorization_code", redirect_uri: redirectUri, code: code.replace(/#_$/, "") }),
      cache: "no-store",
    });
    const text = await r.text();
    let short: { access_token?: string; error?: { message?: string } | string } = {};
    try {
      short = JSON.parse(text);
    } catch {}
    if (!r.ok || !short.access_token) {
      const msg = typeof short.error === "object" ? (short.error?.message ?? "") : String(short.error ?? "");
      const redirect = /redirect/i.test(msg);
      throw new NetworkError(
        redirect ? "O endereço de retorno do Clipo não está cadastrado no app do Threads." : "A autorização do Threads falhou ou expirou. Conecte de novo.",
        redirect ? 400 : 401,
        redirect ? "redirect_mismatch" : "reconnect",
        `Threads token ${r.status} ${text.slice(0, 300)}`,
        !redirect,
      );
    }
    const long = await longLived(short.access_token);
    if (!long.access_token) throw new NetworkError("O Threads não liberou o acesso prolongado. Conecte de novo.", 401, "reconnect", "Threads th_exchange_token sem access_token", true);
    return { access: long.access_token, expiresAt: Date.now() + (long.expires_in ?? 60 * 86400) * 1000, threadsUser: rawId(text, "user_id") ?? undefined };
  },

  async identities(t) {
    const r = await fetch(`${GRAPH}/${V}/me?fields=id,username,name,threads_profile_picture_url&access_token=${encodeURIComponent(t.access)}`, { cache: "no-store" });
    if (!r.ok) throw await failure(r, "Threads");
    const text = await r.text();
    const u = JSON.parse(text) as { username?: string; name?: string; threads_profile_picture_url?: string };
    const id = rawId(text, "id");
    if (!id) throw new NetworkError("O Threads não informou o perfil autorizado. Conecte de novo.", 502, "upstream");
    return [{ externalId: id, username: u.username ?? "", name: u.name || u.username || "Threads", avatar: u.threads_profile_picture_url ?? null, followers: null }];
  },

  async refresh(t) {
    const q = new URLSearchParams({ grant_type: "th_refresh_token", access_token: t.access });
    const r = await fetch(`${GRAPH}/refresh_access_token?${q}`, { cache: "no-store" });
    const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
    if (!r.ok || !j?.access_token) {
      // only an expired or revoked authorization needs the member; anything else is tried again later
      if (r.status === 400 || r.status === 401 || r.status === 403) throw new NetworkError("A autorização do Threads venceu. Reconecte a conta em Conexões.", 401, "reconnect", `Threads refresh ${r.status}`, true);
      throw new NetworkError("O Threads não respondeu agora. Tente de novo em alguns minutos.", 502, "upstream", `Threads refresh ${r.status}`);
    }
    return { ...t, access: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 60 * 86400) * 1000 };
  },

  async publish(ctx) {
    if (ctx.durationSec && ctx.durationSec > THREADS_MAX_SECONDS) return { state: "failed", error: "O Threads aceita vídeos de até 5 minutos. Encurte o corte e publique de novo." };
    const body = new URLSearchParams({ media_type: "VIDEO", video_url: ctx.media.url, text: [...ctx.caption].slice(0, THREADS_TEXT_MAX).join(""), access_token: ctx.tokens.access });
    const r = await fetch(`${GRAPH}/${V}/${ctx.account.externalId}/threads`, { method: "POST", body, cache: "no-store" });
    if (!r.ok) throw await failure(r, "Threads");
    const container = rawId(await r.text(), "id");
    if (!container) throw new NetworkError("O Threads não confirmou o envio do vídeo. Tente de novo.", 502, "upstream");
    // Meta processes the video for a while (about 30 s or more): the cron publishes when it is FINISHED
    return { state: "processing", remoteId: container, pending: container };
  },

  advance: (ctx, pending) => finish(ctx, pending),
};
