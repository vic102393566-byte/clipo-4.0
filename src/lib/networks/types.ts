import type { TikTokPostOptions } from "../tiktok-post";
// Shared vocabulary of the official integrations (YouTube, Instagram, Facebook, TikTok, LinkedIn, Threads, Pinterest).
// Zernio stays as the alternative provider behind the same hub (lib/networks/hub.ts).

export type DirectPlatform = "youtube" | "instagram" | "facebook" | "tiktok" | "linkedin" | "threads" | "pinterest";
export const DIRECT_PLATFORMS: DirectPlatform[] = ["youtube", "instagram", "facebook", "tiktok", "linkedin", "threads", "pinterest"];

/** Account ids of official integrations carry a prefix, so the hub knows who handles them. */
export const PREFIX: Record<DirectPlatform, string> = { youtube: "yt_", instagram: "ig_", facebook: "fb_", tiktok: "tt_", linkedin: "li_", threads: "th_", pinterest: "pi_" };
/**
 * TikTok Sandbox (developer test app, administrators only): its accounts are TikTok accounts with
 * their own prefix, tokens and owner index, so they never mix with the official app's.
 */
export const SANDBOX_PREFIX = "tts_";
export const isSandboxId = (id: string) => id.startsWith(SANDBOX_PREFIX);
export const platformOfId = (id: string): DirectPlatform | null =>
  isSandboxId(id) ? "tiktok" : ((Object.keys(PREFIX) as DirectPlatform[]).find((p) => id.startsWith(PREFIX[p])) ?? null);

export type Tokens = { access: string; refresh?: string; expiresAt?: number; refreshExpiresAt?: number; [k: string]: unknown };

/** One identity the member authorized (a channel, a Page, an Instagram or TikTok account). */
export type Identity = {
  externalId: string;
  username: string;
  name: string;
  avatar: string | null;
  followers: number | null;
  /** per-identity extras (e.g. the Page token of a Facebook Page) */
  tokens?: Tokens;
  meta?: Record<string, string>;
};

export type DirectAccount = Identity & {
  id: string;
  platform: DirectPlatform;
  uid: string;
  connectedAt: string;
  /** encrypted Tokens (lib/networks/secure.ts) */
  sealed: string;
  needsReconnection?: boolean;
  /** when the network refused the authorization (data is deleted a few days later) */
  reconnectSince?: string;
  /** last daily check that the authorization is still valid and the channel data is current (YouTube policy) */
  checkedAt?: string;
  /** connected through the TikTok Sandbox app (id starts with SANDBOX_PREFIX) */
  sandbox?: boolean;
};

export type MediaSource = {
  /** a URL the network can download (signed, time-limited) */
  url: string;
  /** opens the bytes on our side (for networks that do not download by URL) */
  open: () => Promise<{ body: ReadableStream<Uint8Array>; size: number; type: string }>;
};

export type PublishContext = {
  account: DirectAccount;
  tokens: Tokens;
  media: MediaSource;
  title: string;
  caption: string;
  /** ISO instant, null = now */
  scheduledFor: string | null;
  tiktokPrivacy?: string;
  /** TikTok interactions and commercial disclosure chosen by the creator (absent on posts made before them) */
  tiktok?: TikTokPostOptions;
  /** length of the exported video, when known */
  durationSec?: number;
  /** "public" | "unlisted" | "private", chosen by the creator */
  youtubePrivacy?: string;
  /** the creator's "made for kids" declaration */
  youtubeMadeForKids?: boolean;
};

export type TargetState = "queued" | "processing" | "scheduled" | "published" | "failed";

export type TargetResult = {
  state: TargetState;
  remoteId?: string;
  url?: string | null;
  error?: string | null;
  /** network work id still being processed (container, publish id) */
  pending?: string;
};

export type NetworkProvider = {
  platform: DirectPlatform;
  label: string;
  /** credentials present in this environment */
  configured(): boolean;
  /** names of the variables still missing in this deployment (for the owner's diagnosis) */
  missing?(): string[];
  /** "native": the network holds the schedule; "queue": Clipo must send at the time (needs the cron) */
  scheduling: "native" | "queue";
  /** latest scheduling distance the network accepts, if any */
  maxScheduleDays?: number;
  usesPkce?: boolean;
  /** refresh this long before expiry (Instagram tokens cannot be refreshed once expired) */
  refreshAheadMs?: number;
  /** tokens die when unused (Threads, Pinterest): the daily cron renews them within refreshAheadMs of expiry */
  keepAlive?: boolean;
  authorizeUrl(p: { state: string; redirectUri: string; challenge?: string }): string;
  exchange(p: { code: string; redirectUri: string; verifier?: string }): Promise<Tokens>;
  identities(tokens: Tokens): Promise<Identity[]>;
  refresh?(tokens: Tokens): Promise<Tokens>;
  revoke?(tokens: Tokens): Promise<void>;
  publish(ctx: PublishContext): Promise<TargetResult>;
  /** next step of an asynchronous publication (polling) */
  advance?(ctx: PublishContext, pending: string): Promise<TargetResult>;
};

export class NetworkError extends Error {
  constructor(
    message: string,
    public status = 502,
    public code = "network",
    /** raw provider text, for administrators only */
    public detail?: string,
    /** the stored authorization is no longer valid: the member must reconnect */
    public reconnect = false,
  ) {
    super(message);
  }
}

/** Reads a JSON error answer of any network and keeps it short for the administrator. */
export async function failure(r: Response, label: string): Promise<NetworkError> {
  const text = (await r.text().catch(() => "")).slice(0, 400);
  const detail = `${label} HTTP ${r.status} · ${text}`;
  if (r.status === 401) return new NetworkError(`A autorização do ${label} expirou. Reconecte a conta em Conexões.`, 401, "reconnect", detail, true);
  if (r.status === 429) return new NetworkError(`O ${label} pediu uma pausa. Tente de novo em alguns minutos.`, 429, "rate_limited", detail);
  if (r.status === 403 && /quota/i.test(text)) return new NetworkError(`O limite diário de envios ao ${label} foi atingido. Tente de novo amanhã.`, 429, "quota", detail);
  if (r.status === 403) return new NetworkError(`O ${label} não permitiu essa operação. Reconecte a conta e tente de novo.`, 403, "forbidden", detail);
  if (r.status >= 500) return new NetworkError(`O ${label} não respondeu agora. Tente de novo em alguns minutos.`, 502, "upstream", detail);
  return new NetworkError(`O ${label} recusou o envio. Confira o vídeo e tente de novo.`, r.status >= 400 && r.status < 500 ? r.status : 502, "rejected", detail);
}
