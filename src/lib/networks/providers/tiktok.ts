import "server-only";
import { cred } from "../credentials";
import type { TikTokCreator } from "../../tiktok-post";
import { NetworkError, type NetworkProvider, type PublishContext, type TargetResult } from "../types";

// TikTok Content Posting API — Direct Post (developers.tiktok.com), prepared and off until configured.
//  - Login Kit (web): www.tiktok.com/v2/auth/authorize → open.tiktokapis.com/v2/oauth/token/
//    access token 2 h, refresh token 180 days; every refresh returns a new refresh token (store it).
//  - Scopes: user.info.basic, video.publish (direct post), video.upload (status/cancel).
//  - Before posting: creator_info/query (privacy options, limits). Privacy chosen by the creator, no default.
//  - Video: PULL_FROM_URL from a domain/URL prefix verified in the developer portal (no redirects):
//    Clipo serves the export at /api/social/media/<signed token> on its own domain.
//  - Unaudited apps: only SELF_ONLY, up to 5 users / 24 h, accounts must be private. Audit lifts this.
//  - No native scheduling: Clipo's queue sends at the time (cron). ~15 posts/day per creator.

const API = "https://open.tiktokapis.com/v2";

/** Why a Client key value cannot be one (null = looks fine). `name` is the variable, for the owner's diagnosis. */
export function clientKeyProblem(k: string, name = "TIKTOK_CLIENT_KEY"): string | null {
  if (!k) return `${name} vazio neste ambiente`;
  if (/^\d+$/.test(k)) return `${name} tem só números: parece o App ID. Use o Client key do app (ou do sandbox)`;
  if (!/^[A-Za-z0-9_-]+$/.test(k)) return `${name} tem caracteres inválidos`;
  if (k.length < 10 || k.length > 64) return `${name} com ${k.length} caracteres: confira se copiou o Client key inteiro`;
  return null;
}

type TikTokBody<T> = { data?: T; error?: { code?: string; message?: string; log_id?: string } };

const KNOWN: Record<string, string> = {
  unaudited_client_can_only_post_to_private_accounts: "O app do Clipo ainda não foi auditado pelo TikTok: só publica em contas privadas, como “somente eu”.",
  spam_risk_too_many_posts: "O TikTok limitou novas publicações desta conta hoje. Tente amanhã.",
  spam_risk_user_banned_from_posting: "O TikTok bloqueou publicações desta conta.",
  privacy_level_option_mismatch: "Essa opção de privacidade não está disponível para esta conta do TikTok.",
  url_ownership_unverified: "O domínio do vídeo ainda não foi verificado no TikTok.",
  reached_active_user_cap: "O limite diário de usuários do app do Clipo no TikTok foi atingido. Tente amanhã.",
  access_token_invalid: "A autorização do TikTok expirou. Reconecte a conta em Conexões.",
  scope_not_authorized: "Autorize a publicação de vídeos no TikTok e conecte de novo.",
};

/**
 * Error of an answer whose body was already read as JSON: keeps TikTok's own code,
 * message and log_id (never tokens or secrets) so the logs show the exact refusal.
 */
function apiError(r: Response, j: TikTokBody<unknown> | null, step: string): NetworkError {
  const code = j?.error?.code && j.error.code !== "ok" ? j.error.code : undefined;
  const detail = `TikTok ${step} HTTP ${r.status} · ${code ?? "-"} · ${(j?.error?.message ?? "").slice(0, 300)} · ${j?.error?.log_id ?? ""}`;
  if (code && KNOWN[code]) return new NetworkError(KNOWN[code], r.status >= 400 ? r.status : 400, code, detail, code === "access_token_invalid");
  if (r.status === 401 || code === "access_token_invalid") return new NetworkError("A autorização do TikTok expirou. Reconecte a conta em Conexões.", 401, code ?? "reconnect", detail, true);
  if (r.status === 429 || code === "rate_limit_exceeded") return new NetworkError("O TikTok pediu uma pausa. Tente de novo em alguns minutos.", 429, code ?? "rate_limited", detail);
  if (r.status >= 500) return new NetworkError("O TikTok não respondeu agora. Tente de novo em alguns minutos.", 502, code ?? "upstream", detail);
  return new NetworkError("O TikTok recusou a operação. Tente de novo.", r.status >= 400 && r.status < 500 ? r.status : 400, code ?? "rejected", detail);
}

async function call<T>(path: string, token: string, body: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" }, body: JSON.stringify(body), cache: "no-store" });
  const j = (await r.json().catch(() => null)) as TikTokBody<T> | null;
  const code = j?.error?.code;
  if (code && code !== "ok") {
    const detail = `TikTok ${path} HTTP ${r.status} · ${code} · ${(j?.error?.message ?? "").slice(0, 300)} · ${j?.error?.log_id ?? ""}`;
    throw new NetworkError(KNOWN[code] ?? "O TikTok recusou o envio. Tente de novo.", r.status >= 400 ? r.status : 400, code, detail, code === "access_token_invalid");
  }
  // the body was already read: build the error from it, not from the response again
  if (!r.ok || !j) throw apiError(r, j, path);
  return j.data as T;
}

async function token(creds: { key: string; secret: string }, params: Record<string, string>) {
  const r = await fetch(`${API}/oauth/token/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: creds.key, client_secret: creds.secret, ...params }), cache: "no-store" });
  const j = (await r.json().catch(() => null)) as { access_token?: string; refresh_token?: string; expires_in?: number; refresh_expires_in?: number; open_id?: string; scope?: string; error?: string; error_description?: string } | null;
  if (!r.ok || !j?.access_token) throw new NetworkError("A autorização do TikTok falhou ou expirou. Conecte de novo.", 401, "reconnect", `TikTok token ${r.status} ${j?.error ?? ""} ${j?.error_description ?? ""}`, true);
  return {
    access: j.access_token,
    refresh: j.refresh_token,
    expiresAt: Date.now() + (j.expires_in ?? 7200) * 1000,
    refreshExpiresAt: Date.now() + (j.refresh_expires_in ?? 180 * 86400) * 1000,
    openId: j.open_id,
    scope: j.scope,
  };
}

async function status(ctx: PublishContext, publishId: string): Promise<TargetResult> {
  const s = await call<{ status?: string; fail_reason?: string; publicaly_available_post_id?: (string | number)[] }>("/post/publish/status/fetch/", ctx.tokens.access, { publish_id: publishId });
  if (s.status === "PUBLISH_COMPLETE") {
    const id = s.publicaly_available_post_id?.[0];
    return { state: "published", remoteId: publishId, url: id && ctx.account.username ? `https://www.tiktok.com/@${ctx.account.username}/video/${id}` : null };
  }
  if (s.status === "FAILED") return { state: "failed", remoteId: publishId, error: `O TikTok não publicou o vídeo (${s.fail_reason ?? "motivo não informado"}).` };
  return { state: "processing", remoteId: publishId, pending: publishId };
}

type CreatorInfo = {
  creator_nickname?: string;
  creator_username?: string;
  creator_avatar_url?: string;
  privacy_level_options?: string[];
  comment_disabled?: boolean;
  duet_disabled?: boolean;
  stitch_disabled?: boolean;
  max_video_post_duration_sec?: number;
};

/** codes with which creator_info says this creator cannot post right now */
const CANNOT_POST = new Set(["spam_risk_too_many_posts", "spam_risk_user_banned_from_posting", "reached_active_user_cap", "unaudited_client_can_only_post_to_private_accounts"]);

/** The latest creator info (shown when the publish screen opens and checked again before each post). */
export async function creatorInfo(access: string, accountId: string, fallbackName: string): Promise<TikTokCreator> {
  try {
    const i = await call<CreatorInfo>("/post/publish/creator_info/query/", access, {});
    return {
      accountId,
      nickname: i.creator_nickname || i.creator_username || fallbackName,
      avatar: i.creator_avatar_url ?? null,
      privacyOptions: i.privacy_level_options ?? [],
      comment: i.comment_disabled !== true,
      duet: i.duet_disabled !== true,
      stitch: i.stitch_disabled !== true,
      maxDurationSec: Number(i.max_video_post_duration_sec) || null,
      canPost: true,
    };
  } catch (e) {
    if (e instanceof NetworkError && e.code && CANNOT_POST.has(e.code))
      return { accountId, nickname: fallbackName, avatar: null, privacyOptions: [], comment: false, duet: false, stitch: false, maxDurationSec: null, canPost: false, reason: `${e.message} Tente de novo mais tarde.` };
    throw e;
  }
}

type TikTokApp = { keyVar: string; secretVar: string; label: string; sandbox?: boolean };

function makeTikTok(app: TikTokApp): NetworkProvider {
  const key = () => cred(app.keyVar);
  const secret = () => cred(app.secretVar);
  const creds = () => ({ key: key(), secret: secret() });
  return {
  platform: "tiktok",
  label: app.label,
  scheduling: "queue",
  configured: () => Boolean(key() && secret()),
  missing: () => [app.keyVar, app.secretVar].filter((v) => !cred(v)),

  authorizeUrl({ state, redirectUri }) {
    // the TikTok login page answers "client_key" for a wrong key: catch the usual mix-ups here
    const problem = clientKeyProblem(key(), app.keyVar);
    if (problem) throw new NetworkError("A conexão com o TikTok está em configuração. Tente mais tarde.", 503, "not_configured", problem);
    const q = new URLSearchParams({ client_key: key(), scope: "user.info.basic,video.publish,video.upload", response_type: "code", redirect_uri: redirectUri, state });
    return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
  },

  async exchange({ code, redirectUri }) {
    const t = await token(creds(), { grant_type: "authorization_code", code, redirect_uri: redirectUri });
    if (t.scope && !t.scope.includes("video.publish")) throw new NetworkError("Para publicar, autorize a publicação de vídeos no TikTok.", 400, "scope");
    return t;
  },

  async identities(t) {
    // only fields of user.info.basic: "username" needs user.info.profile, which the app does not ask for (TikTok answers 401)
    const r = await fetch(`${API}/user/info/?fields=open_id,avatar_url,display_name`, { headers: { authorization: `Bearer ${t.access}` }, cache: "no-store" });
    const j = (await r.json().catch(() => null)) as TikTokBody<{ user?: { open_id: string; avatar_url?: string; display_name?: string } }> | null;
    const u = j?.data?.user;
    if (!r.ok || !u?.open_id || (j?.error?.code && j.error.code !== "ok")) throw apiError(r, j, "/user/info/");
    return [{ externalId: u.open_id, username: "", name: u.display_name || "TikTok", avatar: u.avatar_url ?? null, followers: null }];
  },

  async refresh(t) {
    if (!t.refresh) throw new NetworkError("Reconecte o TikTok em Conexões.", 401, "reconnect", undefined, true);
    // the answer carries a NEW refresh token: the old one stops working
    return { ...t, ...(await token(creds(), { grant_type: "refresh_token", refresh_token: t.refresh })) };
  },

  async revoke(t) {
    await fetch(`${API}/oauth/revoke/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: key(), client_secret: secret(), token: t.access }), cache: "no-store" }).catch(() => null);
  },

  async publish(ctx) {
    // checked again right before sending: the account may have changed since the screen was opened
    const info = await creatorInfo(ctx.tokens.access, ctx.account.id, ctx.account.name);
    if (!info.canPost) throw new NetworkError(info.reason ?? "O TikTok não permite novas publicações desta conta agora.", 429, "cannot_post");
    const privacy = ctx.tiktokPrivacy;
    // Sandbox apps can only post privately: refuse anything else before calling TikTok
    if (app.sandbox && privacy !== "SELF_ONLY")
      throw new NetworkError("No Sandbox do TikTok, os vídeos só podem ser publicados como “Somente eu”.", 400, "privacy_level_option_mismatch");
    if (!privacy || !info.privacyOptions.includes(privacy))
      throw new NetworkError("Escolha uma opção de privacidade disponível para esta conta do TikTok.", 400, "privacy_level_option_mismatch");
    if (info.maxDurationSec && ctx.durationSec && ctx.durationSec > info.maxDurationSec + 0.5)
      throw new NetworkError(`O TikTok aceita vídeos de até ${info.maxDurationSec} s nesta conta. Encurte o corte.`, 400, "duration");
    const o = ctx.tiktok;
    if (o?.branded && privacy === "SELF_ONLY") throw new NetworkError("A visibilidade de conteúdo de marca não pode ser privada.", 400, "branded_private");
    const init = await call<{ publish_id: string }>("/post/publish/video/init/", ctx.tokens.access, {
      post_info: {
        title: ctx.caption.slice(0, 2200),
        privacy_level: privacy,
        // the creator turns each interaction on by hand (none by default); off whenever the account disables it.
        // Posts made before these choices existed keep the account's own settings.
        disable_comment: o ? !o.comment || !info.comment : !info.comment,
        disable_duet: o ? !o.duet || !info.duet : !info.duet,
        disable_stitch: o ? !o.stitch || !info.stitch : !info.stitch,
        // commercial content disclosure: "Your brand" (Promotional content) and "Branded content" (Paid partnership)
        brand_organic_toggle: o?.yourBrand === true,
        brand_content_toggle: o?.branded === true,
      },
      source_info: { source: "PULL_FROM_URL", video_url: ctx.media.url },
    });
    return status(ctx, init.publish_id).catch(() => ({ state: "processing" as const, remoteId: init.publish_id, pending: init.publish_id }));
  },

  advance: (ctx, pending) => status(ctx, pending),
  };
}

/** The official TikTok app (TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET): unchanged. */
export const tiktok: NetworkProvider = makeTikTok({ keyVar: "TIKTOK_CLIENT_KEY", secretVar: "TIKTOK_CLIENT_SECRET", label: "TikTok" });

/**
 * The TikTok Sandbox app (TIKTOK_SANDBOX_CLIENT_KEY / TIKTOK_SANDBOX_CLIENT_SECRET): administrators only,
 * never in Production, posts only as SELF_ONLY. Its accounts use SANDBOX_PREFIX and their own tokens.
 */
export const tiktokSandbox: NetworkProvider = makeTikTok({ keyVar: "TIKTOK_SANDBOX_CLIENT_KEY", secretVar: "TIKTOK_SANDBOX_CLIENT_SECRET", label: "TikTok (Sandbox)", sandbox: true });
