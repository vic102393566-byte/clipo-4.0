import "server-only";
import { cred } from "../credentials";
import { failure, NetworkError, type NetworkProvider, type PublishContext, type TargetResult, type Tokens } from "../types";

// LinkedIn, official (learn.microsoft.com/linkedin), for the member's own profile.
//  - Self-serve products: "Sign In with LinkedIn using OpenID Connect" (openid, profile)
//    + "Share on LinkedIn" (w_member_social). No App Review for these two.
//  - OAuth 2.0 authorization code; access token valid 60 days. Programmatic refresh
//    tokens exist only for some partners: when it expires the member reconnects.
//  - Video: Videos API initializeUpload → PUT each part (byte ranges given by LinkedIn,
//    ETag of each part) → finalizeUpload → wait AVAILABLE → Posts API (author = person URN).
//    MP4, 3 s to 30 min. The post id comes in the x-restli-id header.
//  - No native scheduling: Clipo's queue sends at the time (cron), like Instagram and TikTok.
//  - Versioned API: LinkedIn-Version YYYYMM, each version lives at least one year
//    (LINKEDIN_API_VERSION overrides the default when it gets old).

const AUTH = "https://www.linkedin.com/oauth/v2/authorization";
const TOKEN = "https://www.linkedin.com/oauth/v2/accessToken";
const API = "https://api.linkedin.com";
export const LINKEDIN_SCOPES = ["openid", "profile", "w_member_social"];

/** LinkedIn's video limits (Videos API): MP4, 3 s to 30 min, 75 KB to 500 MB. */
export const LINKEDIN_MAX_BYTES = 500 * 1024 * 1024;

/**
 * The Posts API reads `commentary` as "little text": | { } @ [ ] ( ) < > # \ * _ ~ are reserved and must be
 * escaped even outside a template, or LinkedIn refuses the post or drops part of the text. A "#" that starts a
 * word stays as it is (a plain hashtag is valid little text and stays clickable).
 */
export function littleText(text: string) {
  return text.replace(/[|{}@[\]()<>#\\*_~]/g, (c, i: number, all: string) => (c === "#" && /[\p{L}\p{N}_]/u.test(all[i + 1] ?? "") && !/[\p{L}\p{N}_]/u.test(all[i - 1] ?? "") ? c : `\\${c}`));
}

const clientId = () => cred("LINKEDIN_CLIENT_ID");
const clientSecret = () => cred("LINKEDIN_CLIENT_SECRET");
export const linkedinVersion = () => (process.env.LINKEDIN_API_VERSION || "202611").trim();

const rest = (token: string, json = true): Record<string, string> => ({
  authorization: `Bearer ${token}`,
  "x-restli-protocol-version": "2.0.0",
  "linkedin-version": linkedinVersion(),
  ...(json ? { "content-type": "application/json" } : {}),
});

async function restJson<T>(path: string, token: string, body: unknown): Promise<{ data: T; headers: Headers }> {
  const r = await fetch(`${API}${path}`, { method: "POST", headers: rest(token), body: JSON.stringify(body), cache: "no-store" });
  if (!r.ok) throw await failure(r, "LinkedIn");
  const text = await r.text();
  return { data: (text ? JSON.parse(text) : {}) as T, headers: r.headers };
}

/** Reads exactly `n` bytes from the stream (keeps what is left over for the next part). */
function byteReader(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  let rest: Uint8Array = new Uint8Array(0);
  return {
    async take(n: number) {
      const out = new Uint8Array(n);
      let filled = 0;
      while (filled < n) {
        if (!rest.length) {
          const { done, value } = await reader.read();
          if (done) break;
          rest = value;
        }
        const k = Math.min(n - filled, rest.length);
        out.set(rest.subarray(0, k), filled);
        rest = rest.subarray(k);
        filled += k;
      }
      if (filled < n) throw new NetworkError("O vídeo exportado terminou antes do esperado. Exporte de novo.", 400, "media");
      return out;
    },
    cancel: () => reader.cancel().catch(() => {}),
  };
}

type Init = { value: { video: string; uploadToken?: string; uploadInstructions: { uploadUrl: string; firstByte: number; lastByte: number }[] } };

async function postIfReady(ctx: PublishContext, video: string): Promise<TargetResult> {
  const r = await fetch(`${API}/rest/videos/${encodeURIComponent(video)}`, { headers: rest(ctx.tokens.access, false), cache: "no-store" });
  if (!r.ok) throw await failure(r, "LinkedIn");
  const v = (await r.json()) as { status?: string; processingFailureReason?: string };
  if (v.status === "PROCESSING_FAILED") return { state: "failed", remoteId: video, error: `O LinkedIn não processou o vídeo (${v.processingFailureReason ?? "motivo não informado"}).` };
  if (v.status !== "AVAILABLE") return { state: "processing", remoteId: video, pending: video };
  const { headers } = await restJson("/rest/posts", ctx.tokens.access, {
    author: ctx.account.meta?.urn ?? `urn:li:person:${ctx.account.externalId}`,
    commentary: littleText(ctx.caption.slice(0, 3000)),
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    content: { media: { title: (ctx.title || "Clipo").slice(0, 200), id: video } },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  });
  const id = headers.get("x-restli-id");
  return { state: "published", remoteId: id ?? video, url: id ? `https://www.linkedin.com/feed/update/${id}/` : null };
}

export const linkedin: NetworkProvider = {
  platform: "linkedin",
  label: "LinkedIn",
  scheduling: "queue",
  configured: () => Boolean(clientId() && clientSecret()),

  authorizeUrl({ state, redirectUri }) {
    const q = new URLSearchParams({ response_type: "code", client_id: clientId(), redirect_uri: redirectUri, state, scope: LINKEDIN_SCOPES.join(" ") });
    return `${AUTH}?${q}`;
  },

  async exchange({ code, redirectUri }): Promise<Tokens> {
    const r = await fetch(TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: clientId(), client_secret: clientSecret(), redirect_uri: redirectUri }),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number; scope?: string; error?: string; error_description?: string } | null;
    if (!r.ok || !j?.access_token) throw new NetworkError("A autorização do LinkedIn falhou ou expirou. Conecte de novo.", 401, "reconnect", `LinkedIn token ${r.status} ${j?.error ?? ""} ${j?.error_description ?? ""}`, true);
    if (j.scope && !j.scope.split(/[\s,]+/).includes("w_member_social")) throw new NetworkError("Para publicar, autorize o Clipo a compartilhar no LinkedIn.", 400, "scope");
    return {
      access: j.access_token,
      refresh: j.refresh_token,
      expiresAt: Date.now() + (j.expires_in ?? 60 * 86400) * 1000,
      refreshExpiresAt: j.refresh_token_expires_in ? Date.now() + j.refresh_token_expires_in * 1000 : undefined,
    };
  },

  async identities(t) {
    const r = await fetch(`${API}/v2/userinfo`, { headers: { authorization: `Bearer ${t.access}` }, cache: "no-store" });
    const u = (await r.json().catch(() => null)) as { sub?: string; name?: string; given_name?: string; picture?: string } | null;
    if (!r.ok || !u?.sub) throw await failure(r, "LinkedIn");
    return [{ externalId: u.sub, username: u.name ?? "", name: u.name ?? u.given_name ?? "LinkedIn", avatar: u.picture ?? null, followers: null, meta: { urn: `urn:li:person:${u.sub}` } }];
  },

  async refresh(t) {
    if (!t.refresh) throw new NetworkError("A autorização do LinkedIn venceu (vale 60 dias). Reconecte a conta em Conexões.", 401, "reconnect", undefined, true);
    const r = await fetch(TOKEN, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: clientId(), client_secret: clientSecret() }),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number; refresh_token?: string } | null;
    if (!r.ok || !j?.access_token) throw new NetworkError("Reconecte o LinkedIn em Conexões.", 401, "reconnect", `LinkedIn refresh ${r.status}`, true);
    return { ...t, access: j.access_token, refresh: j.refresh_token ?? t.refresh, expiresAt: Date.now() + (j.expires_in ?? 60 * 86400) * 1000 };
  },

  async publish(ctx) {
    const file = await ctx.media.open();
    if (file.size > LINKEDIN_MAX_BYTES) {
      await file.body.cancel().catch(() => {});
      return { state: "failed", error: "O LinkedIn aceita vídeos de até 500 MB. Exporte o corte em qualidade menor e tente de novo." };
    }
    const parts = byteReader(file.body);
    try {
      const { data } = await restJson<Init>("/rest/videos?action=initializeUpload", ctx.tokens.access, {
        initializeUploadRequest: { owner: ctx.account.meta?.urn ?? `urn:li:person:${ctx.account.externalId}`, fileSizeBytes: file.size, uploadCaptions: false, uploadThumbnail: false },
      });
      const { video, uploadInstructions, uploadToken = "" } = data.value;
      const etags: string[] = [];
      for (const part of [...uploadInstructions].sort((a, b) => a.firstByte - b.firstByte)) {
        const bytes = await parts.take(part.lastByte - part.firstByte + 1);
        const put = await fetch(part.uploadUrl, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: bytes, cache: "no-store" });
        if (!put.ok) throw await failure(put, "LinkedIn");
        const etag = put.headers.get("etag");
        if (!etag) throw new NetworkError("O LinkedIn não confirmou o envio do vídeo. Tente de novo.", 502, "upstream");
        etags.push(etag);
      }
      await restJson("/rest/videos?action=finalizeUpload", ctx.tokens.access, { finalizeUploadRequest: { video, uploadToken, uploadedPartIds: etags } });
      // LinkedIn processes the video for a while: the post is created when it is AVAILABLE
      return await postIfReady(ctx, video).catch(() => ({ state: "processing" as const, remoteId: video, pending: video }));
    } finally {
      await parts.cancel();
    }
  },

  advance: (ctx, pending) => postIfReady(ctx, pending),
};
