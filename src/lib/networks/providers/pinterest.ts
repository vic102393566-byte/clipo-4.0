import "server-only";
import { cred } from "../credentials";
import { failure, NetworkError, type NetworkProvider, type PublishContext, type TargetResult, type Tokens } from "../types";

// Pinterest, official (API v5, github.com/pinterest/api-description), for the member's own account.
//  - OAuth: www.pinterest.com/oauth/ (boards:read, boards:write, pins:read, pins:write, user_accounts:read)
//    → POST /v5/oauth/token with HTTP Basic (app id : app secret). Access token 30 days; refresh token
//    60 days, renewed on every refresh ("continuous refresh", default for apps created since 25/09/2025):
//    the daily cron renews it (keepAlive), so an account that does not publish stays connected.
//  - Video Pin: POST /v5/media (media_type "video") → multipart POST of the file to upload_url with every
//    upload_parameter → GET /v5/media/{id} until "succeeded" (registered | processing | succeeded | failed)
//    → POST /v5/pins with media_source { source_type: "video_id", media_id, cover_image_key_frame_time }.
//    Title up to 100 characters, description up to 800.
//  - The Pin goes to the member's "Clipo" board (created on the first publication when missing), so it never
//    lands on an unrelated board.
//  - Trial access (before Pinterest grants Standard access): 1,000 calls/day and, for apps registered from
//    14/09/2026, only accounts Pinterest authorized. PINTEREST_API_URL can point to the sandbox for tests.
//  - No native scheduling for organic Pins: Clipo's queue sends at the time.

const AUTH = "https://www.pinterest.com/oauth/";
const TOKEN = "https://api.pinterest.com/v5/oauth/token";
const api = () => (process.env.PINTEREST_API_URL || "https://api.pinterest.com/v5").replace(/\/+$/, "");
export const PINTEREST_SCOPES = ["boards:read", "boards:write", "pins:read", "pins:write", "user_accounts:read"];
export const PINTEREST_BOARD = "Clipo";
/** the whole file goes in one form upload: keep it bounded (Clipo's exports are far smaller) */
export const PINTEREST_MAX_BYTES = 1024 * 1024 * 1024;
const DAY = 86_400_000;

const appId = () => cred("PINTEREST_APP_ID");
const appSecret = () => cred("PINTEREST_APP_SECRET");
const basic = () => `Basic ${Buffer.from(`${appId()}:${appSecret()}`).toString("base64")}`;
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

type TokenAnswer = { access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; scope?: string; message?: string; code?: number };

const toTokens = (j: TokenAnswer, prev?: Tokens): Tokens => ({
  ...(prev ?? {}),
  access: j.access_token!,
  refresh: j.refresh_token ?? prev?.refresh,
  expiresAt: Date.now() + (j.expires_in ?? 30 * 86400) * 1000,
  refreshExpiresAt: j.refresh_token_expires_in ? Date.now() + j.refresh_token_expires_in * 1000 : prev?.refreshExpiresAt,
});

async function token(body: Record<string, string>): Promise<{ r: Response; j: TokenAnswer }> {
  const r = await fetch(TOKEN, { method: "POST", headers: { authorization: basic(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), cache: "no-store" });
  return { r, j: ((await r.json().catch(() => ({}))) ?? {}) as TokenAnswer };
}

async function getJson<T>(path: string, access: string): Promise<T> {
  const r = await fetch(`${api()}${path}`, { headers: bearer(access), cache: "no-store" });
  if (!r.ok) throw await failure(r, "Pinterest");
  return (await r.json()) as T;
}

async function postJson<T>(path: string, access: string, body: unknown): Promise<T> {
  const r = await fetch(`${api()}${path}`, { method: "POST", headers: { ...bearer(access), "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  if (!r.ok) throw await failure(r, "Pinterest");
  return (await r.json()) as T;
}

/** The member's "Clipo" board: found by name (any case), otherwise created. */
export async function clipoBoard(access: string): Promise<string> {
  let bookmark = "";
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({ page_size: "100", ...(bookmark ? { bookmark } : {}) });
    const list = await getJson<{ items?: { id: string; name?: string }[]; bookmark?: string | null }>(`/boards?${q}`, access);
    const found = list.items?.find((b) => (b.name ?? "").trim().toLowerCase() === PINTEREST_BOARD.toLowerCase());
    if (found) return found.id;
    if (!list.bookmark) break;
    bookmark = list.bookmark;
  }
  const made = await postJson<{ id: string }>("/boards", access, { name: PINTEREST_BOARD, description: "Vídeos publicados pelo Clipo", privacy: "PUBLIC" });
  return made.id;
}

async function createPin(ctx: PublishContext, mediaId: string): Promise<TargetResult> {
  const board = await clipoBoard(ctx.tokens.access);
  const pin = await postJson<{ id?: string }>("/pins", ctx.tokens.access, {
    board_id: board,
    title: [...(ctx.title || "Clipo")].slice(0, 100).join(""),
    description: [...ctx.caption].slice(0, 800).join(""),
    media_source: { source_type: "video_id", media_id: mediaId, cover_image_key_frame_time: 1 },
  });
  return { state: "published", remoteId: pin.id ?? mediaId, url: pin.id ? `https://www.pinterest.com/pin/${pin.id}/` : null };
}

async function finish(ctx: PublishContext, mediaId: string): Promise<TargetResult> {
  const m = await getJson<{ status?: string }>(`/media/${encodeURIComponent(mediaId)}`, ctx.tokens.access);
  if (m.status === "failed") return { state: "failed", remoteId: mediaId, error: "O Pinterest não conseguiu processar o vídeo. Exporte de novo e tente outra vez." };
  if (m.status !== "succeeded") return { state: "processing", remoteId: mediaId, pending: mediaId };
  return createPin(ctx, mediaId);
}

export const pinterest: NetworkProvider = {
  platform: "pinterest",
  label: "Pinterest",
  scheduling: "queue",
  keepAlive: true,
  refreshAheadMs: 5 * DAY,
  configured: () => Boolean(appId() && appSecret()),
  missing: () => [!appId() && "PINTEREST_APP_ID", !appSecret() && "PINTEREST_APP_SECRET"].filter(Boolean) as string[],

  authorizeUrl({ state, redirectUri }) {
    const q = new URLSearchParams({ client_id: appId(), redirect_uri: redirectUri, response_type: "code", scope: PINTEREST_SCOPES.join(","), state });
    return `${AUTH}?${q}`;
  },

  async exchange({ code, redirectUri }) {
    const { r, j } = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    if (!r.ok || !j.access_token) {
      const redirect = /redirect/i.test(j.message ?? "");
      throw new NetworkError(
        redirect ? "O endereço de retorno do Clipo não está cadastrado no app do Pinterest." : "A autorização do Pinterest falhou ou expirou. Conecte de novo.",
        redirect ? 400 : 401,
        redirect ? "redirect_mismatch" : "reconnect",
        `Pinterest token ${r.status} ${j.code ?? ""} ${j.message ?? ""}`,
        !redirect,
      );
    }
    if (j.scope && !j.scope.split(/[\s,]+/).includes("pins:write")) throw new NetworkError("Para publicar, autorize o Clipo a criar Pins no Pinterest.", 400, "scope");
    return toTokens(j);
  },

  async identities(t) {
    const u = await getJson<{ id?: string; username?: string; business_name?: string; profile_image?: string; follower_count?: number | null }>("/user_account", t.access);
    const externalId = u.id || u.username;
    if (!externalId) throw new NetworkError("O Pinterest não informou a conta autorizada. Conecte de novo.", 502, "upstream");
    return [{ externalId, username: u.username ?? "", name: u.business_name || u.username || "Pinterest", avatar: u.profile_image ?? null, followers: typeof u.follower_count === "number" ? u.follower_count : null }];
  },

  async refresh(t) {
    if (!t.refresh) throw new NetworkError("A autorização do Pinterest venceu. Reconecte a conta em Conexões.", 401, "reconnect", undefined, true);
    const { r, j } = await token({ grant_type: "refresh_token", refresh_token: t.refresh });
    if (!r.ok || !j.access_token) {
      if (r.status === 400 || r.status === 401) throw new NetworkError("A autorização do Pinterest venceu. Reconecte a conta em Conexões.", 401, "reconnect", `Pinterest refresh ${r.status} ${j.message ?? ""}`, true);
      throw new NetworkError("O Pinterest não respondeu agora. Tente de novo em alguns minutos.", 502, "upstream", `Pinterest refresh ${r.status}`);
    }
    return toTokens(j, t);
  },

  async publish(ctx) {
    const file = await ctx.media.open();
    if (file.size > PINTEREST_MAX_BYTES) {
      await file.body.cancel().catch(() => {});
      return { state: "failed", error: "O vídeo é grande demais para o Pinterest. Exporte o corte em qualidade menor." };
    }
    const reg = await postJson<{ media_id?: string; upload_url?: string; upload_parameters?: Record<string, string> }>("/media", ctx.tokens.access, { media_type: "video" });
    if (!reg.media_id || !reg.upload_url) {
      await file.body.cancel().catch(() => {});
      throw new NetworkError("O Pinterest não liberou o envio do vídeo. Tente de novo.", 502, "upstream");
    }
    // the upload form: every parameter Pinterest gave, then the file last (storage rule)
    const form = new FormData();
    for (const [k, v] of Object.entries(reg.upload_parameters ?? {})) form.append(k, v);
    form.append("file", await new Response(file.body).blob(), "clipo.mp4");
    const up = await fetch(reg.upload_url, { method: "POST", body: form, cache: "no-store" });
    if (!up.ok) throw await failure(up, "Pinterest");
    // Pinterest processes the video for a while: the Pin is created when the media "succeeded" (cron)
    return await finish(ctx, reg.media_id).catch(() => ({ state: "processing" as const, remoteId: reg.media_id, pending: reg.media_id }));
  },

  advance: (ctx, pending) => finish(ctx, pending),
};
