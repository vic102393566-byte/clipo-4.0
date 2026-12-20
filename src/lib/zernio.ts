import "server-only";
import { db } from "./db";
import { env } from "./env";
import { userFolder } from "./folders";
import { contas } from "./plans";
import { commercialContent, type TikTokCreator, type TikTokPostOptions } from "./tiktok-post";

// Zernio (formerly Late): one API key, every network's official OAuth.
// Each Clipo member gets their own Zernio profile, so accounts never mix.

const BASE = "https://zernio.com/api/v1";

export const SOCIAL_PLATFORMS = ["tiktok", "instagram", "youtube", "facebook", "linkedin", "twitter", "threads", "pinterest"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export const isSocialPlatform = (p: string): p is SocialPlatform => (SOCIAL_PLATFORMS as readonly string[]).includes(p);

export class ZernioError extends Error {
  constructor(
    message: string,
    public status: number,
    /** "limit" = the member's Clipo plan; "provider_capacity" = Clipo's own integration account (never the member's fault) */
    public code?: string,
    /** raw provider text, for administrators only */
    public detail?: string,
  ) {
    super(message);
  }
}

/** Shown when Clipo's integration account itself cannot take another connection (billing/capacity on our side). */
export const PROVIDER_CAPACITY_MSG =
  "Não foi possível conectar uma nova rede agora por uma limitação temporária do Clipo — não é o limite do seu plano. Nossa equipe já foi avisada; tente de novo mais tarde. As contas já conectadas continuam funcionando.";

/**
 * One message per real cause on Clipo's integration account (never the member's plan). The integration
 * partner's free tier is one pool for the whole Clipo workspace (2 connected accounts), shared by every
 * member: when it is used up, its networks cannot take new connections until the owner adds capacity.
 */
export const PROVIDER_MESSAGES = {
  free_tier_exceeded:
    "As vagas da integração parceira que o Clipo usa para esta rede estão esgotadas no momento. Isso é um limite da conta do Clipo — não é o limite do seu plano, e nenhuma vaga sua foi usada. Redes com integração oficial (como o YouTube) continuam disponíveis, e as contas já conectadas seguem funcionando.",
  profile_over_limit:
    "A integração parceira do Clipo atingiu o limite de perfis da conta do Clipo — não é o limite do seu plano. Redes com integração oficial (como o YouTube) continuam disponíveis.",
  twitter_passthrough: "Essa rede exige um plano pago da integração parceira, que o Clipo ainda não contratou. Ela fica indisponível por enquanto; as outras redes continuam funcionando.",
  enterprise_required: "Essa rede exige um plano da integração parceira que o Clipo ainda não contratou. Ela fica indisponível por enquanto; as outras redes continuam funcionando.",
  billing: PROVIDER_CAPACITY_MSG,
} as const;

// 402 reasons that mean "Clipo's workspace needs billing/capacity", never something the member can fix
const PROVIDER_BILLING_REASONS = new Set(["free_tier_exceeded", "workspace_billing_required", "enterprise_required", "twitter_passthrough"]);

type ErrorBody = { error?: unknown; message?: unknown; code?: unknown; reason?: unknown; details?: Record<string, unknown> } | null;

/** Translates an error response of the integration into Portuguese for the member (raw text kept as detail). */
export function translateZernioError(status: number, data: ErrorBody): ZernioError {
  const raw = [data?.error, data?.message].find((v) => typeof v === "string") as string | undefined;
  const detail = [`HTTP ${status}`, typeof data?.code === "string" ? data.code : data?.error && typeof data.error === "object" && typeof (data.error as { code?: unknown }).code === "string" ? String((data.error as { code: string }).code) : "", typeof data?.reason === "string" ? data.reason : "", raw ?? ""].filter(Boolean).join(" · ").slice(0, 400);
  const reason = typeof data?.reason === "string" ? data.reason : "";
  const text = (raw ?? "").toLowerCase();
  // v2 errors nest the reason (error.details.paymentReason)
  const v2 = data?.error && typeof data.error === "object" ? (data.error as { code?: unknown; message?: unknown; details?: { paymentReason?: unknown } }) : null;
  const nested = typeof v2?.details?.paymentReason === "string" ? v2.details.paymentReason : undefined;
  const v2text = typeof v2?.message === "string" ? v2.message.toLowerCase() : "";
  const isProfileLimit = data?.code === "profile_over_limit" || v2?.code === "profile_over_limit" || /profile limit|profile_over_limit/.test(`${text} ${v2text}`);
  const why = reason || nested || (isProfileLimit ? "profile_over_limit" : "");
  if (why === "profile_over_limit") {
    console.error("[zernio] limite de perfis da conta do Clipo", detail);
    return new ZernioError(PROVIDER_MESSAGES.profile_over_limit, 503, "provider_capacity", detail);
  }
  if (status === 402 || data?.code === "PAYMENT_REQUIRED" || PROVIDER_BILLING_REASONS.has(why) || /payment method|add a card|billing/.test(text)) {
    console.error("[zernio] capacidade/cobrança da integração", detail);
    const msg = why in PROVIDER_MESSAGES ? PROVIDER_MESSAGES[why as keyof typeof PROVIDER_MESSAGES] : PROVIDER_MESSAGES.billing;
    return new ZernioError(msg, 503, "provider_capacity", detail);
  }
  if (status === 401) {
    console.error("[zernio] credencial da integração recusada", detail);
    return new ZernioError("A integração com as redes está indisponível no momento. Nossa equipe já foi avisada.", 503, "provider_auth", detail);
  }
  if (status === 429) return new ZernioError("Muitas solicitações às redes agora. Aguarde um minuto e tente de novo.", 429, "rate_limited", detail);
  if (status === 404) return new ZernioError("Conta ou publicação não encontrada nas redes. Atualize a página.", 404, "not_found", detail);
  if (status === 409) return new ZernioError("Essa conta já está conectada. Atualize a página de Conexões.", 409, "conflict", detail);
  if (status === 403) return new ZernioError("A rede não permitiu essa operação. Reconecte a conta e tente de novo.", 403, "forbidden", detail);
  if (status >= 500) return new ZernioError("As redes não responderam agora. Tente de novo em alguns minutos.", 502, "upstream", detail);
  return new ZernioError("Não foi possível concluir o pedido nas redes. Confira os dados e tente de novo.", status >= 400 && status < 500 ? status : 502, "rejected", detail);
}

async function z<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  if (!env.zernioKey) throw new ZernioError("A publicação automática não está disponível no momento.", 503);
  const r = await fetch(BASE + path, {
    method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
    headers: { authorization: `Bearer ${env.zernioKey}`, "content-type": "application/json" },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    cache: "no-store",
  });
  const text = await r.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {}
  if (!r.ok) throw translateZernioError(r.status, data as ErrorBody);
  return data as T;
}

type Profile = { _id: string; externalId?: string | null; name: string; createdAt?: string };

/** Oldest profile first (Mongo-style ids grow with time): every instance picks the same one. */
const oldest = (list: Profile[]) => [...list].sort((a, b) => (a._id < b._id ? -1 : a._id > b._id ? 1 : 0))[0];

// parallel first requests (dashboard, connections, agenda) must not each create a profile:
// the accounts would end up split across duplicates
const pendingProfiles = new Map<string, Promise<string>>();

/** The member's private Zernio profile, created when needed: only to connect a network through Zernio. */
export function profileFor(uid: string): Promise<string> {
  const pending = pendingProfiles.get(uid);
  if (pending) return pending;
  const p = resolveProfile(uid).finally(() => pendingProfiles.delete(uid));
  pendingProfiles.set(uid, p);
  return p;
}

type ProfileDoc = { profileId: string | null; uid: string; checkedAt?: number };
const externalIdOf = (uid: string) => `clipo_${userFolder(uid)}`;
const profilesOf = async (ext: string) => (await z<{ profiles: Profile[] }>(`/profiles?externalId=${encodeURIComponent(ext)}`)).profiles?.filter((p) => p.externalId === ext) ?? [];
/** A member without a profile is looked up again after this (a profile made on another instance shows up). */
export const NO_PROFILE_RECHECK_MS = 10 * 60_000;

/**
 * The member's profile only if it already exists: never creates one. Opening the dashboard, the agenda
 * or Connections must not use the integration's shared workspace (one profile per visitor used to be
 * created there, trial members included, until the workspace hit its limit and new members could not
 * connect anything — not even YouTube, which goes through the official integration).
 */
export async function existingProfile(uid: string): Promise<string | null> {
  const cached = await db.get<ProfileDoc>("social", uid);
  if (cached?.profileId) return cached.profileId;
  if (cached?.checkedAt && Date.now() - cached.checkedAt < NO_PROFILE_RECHECK_MS) return null;
  const found = oldest(await profilesOf(externalIdOf(uid)))?._id ?? null;
  await db.put("social", uid, found ? { profileId: found, uid } : { profileId: null, uid, checkedAt: Date.now() });
  return found;
}

async function resolveProfile(uid: string): Promise<string> {
  const cached = await db.get<ProfileDoc>("social", uid);
  if (cached?.profileId) return cached.profileId;
  const ext = externalIdOf(uid);
  const mine = () => profilesOf(ext);
  let id = oldest(await mine())?._id;
  if (!id) {
    const created = await z<{ profile: Profile }>("/profiles", { json: { name: `Clipo ${ext.slice(6, 14)}`, externalId: ext } });
    // another server instance may have created one at the same moment: both settle on the oldest
    id = oldest(await mine().catch(() => []))?._id ?? created.profile._id;
  }
  await db.put("social", uid, { profileId: id, uid });
  return id;
}

export type SocialAccount = {
  id: string;
  platform: string;
  username: string;
  name: string;
  avatar: string | null;
  followers: number | null;
  healthy: boolean;
  /** when it was connected (stable order: the plan limit keeps the first ones) */
  connectedAt: string | null;
  /** TikTok Sandbox test account (administrators only) */
  sandbox?: boolean;
};

type RawAccount = Record<string, unknown> & { _id: string; platform: string };

function pick<T>(o: Record<string, unknown>, ...keys: string[]): T | undefined {
  for (const k of keys) {
    const v = k.split(".").reduce<unknown>((acc, part) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[part] : undefined), o);
    if (v !== undefined && v !== null && v !== "") return v as T;
  }
  return undefined;
}

function toAccount(a: RawAccount): SocialAccount {
  return {
    id: a._id,
    platform: a.platform,
    username: String(pick(a, "username", "handle", "displayName", "name") ?? ""),
    name: String(pick(a, "displayName", "name", "username") ?? ""),
    avatar: (pick<string>(a, "profilePicture", "avatar", "avatarUrl", "picture") as string | undefined) ?? null,
    followers: Number(pick(a, "followersCount", "followers", "metadata.followersCount", "stats.followers") ?? NaN) || null,
    healthy: pick<boolean>(a, "isActive") !== false && pick<boolean>(a, "needsReconnection") !== true && pick<string>(a, "status") !== "error",
    connectedAt: (pick<string>(a, "connectedAt", "createdAt") as string | undefined) ?? null,
  };
}

export async function listAccounts(uid: string) {
  const profileId = await existingProfile(uid);
  if (!profileId) return [];
  const res = await z<{ accounts: RawAccount[] }>(`/accounts?profileId=${profileId}`);
  // accounts connected only for ads (enabled === false) cannot publish
  return (res.accounts ?? [])
    .filter((a) => a.enabled !== false)
    .map(toAccount)
    .sort((a, b) => (a.connectedAt ?? "").localeCompare(b.connectedAt ?? "") || a.id.localeCompare(b.id));
}

/** Only accounts that belong to this member may be used or removed. */
export async function ownAccount(uid: string, accountId: string) {
  const accounts = await listAccounts(uid);
  return accounts.find((a) => a.id === accountId) ?? null;
}

export async function connectUrl(uid: string, platform: SocialPlatform, redirect: string) {
  const profileId = await profileFor(uid);
  const res = await z<{ authUrl: string }>(`/connect/${platform}?profileId=${profileId}&redirect_url=${encodeURIComponent(redirect)}`);
  return res.authUrl;
}

export async function disconnect(uid: string, accountId: string) {
  if (!(await ownAccount(uid, accountId))) throw new ZernioError("Conta não encontrada", 404, "not_found");
  await z(`/accounts/${accountId}`, { method: "DELETE" });
}

/** What Clipo remembers about each post (links it back to the clip). */
export type ClipoPost = {
  id: string; // zernio post id
  projectId?: string;
  clipId?: string;
  title: string;
  caption: string;
  hook?: string;
  durationSec?: number;
  captionStyle?: string;
  preset?: string;
  format?: string;
  videoUrl: string;
  thumb?: string;
  targets: { platform: string; accountId: string }[];
  scheduledFor: string | null;
  createdAt: string;
  /** the browser's attempt id: a retried request returns this post instead of creating another */
  requestId?: string;
  /** IANA zone of the creator when scheduling (display only; the instant is UTC) */
  timezone?: string;
};

export const TIKTOK_PRIVACY = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"] as const;
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY)[number];

/** YouTube (Required Minimum Functionality): the creator chooses public, unlisted or private on every upload. */
export const YOUTUBE_PRIVACY = ["public", "unlisted", "private"] as const;
export type YouTubePrivacy = (typeof YOUTUBE_PRIVACY)[number];

/** Title and text written for one network (the network receives its own instead of the shared one). */
export type PerPlatform = Partial<Record<string, { title: string; caption: string }>>;

/** Title and text written for each network (only the networks being published, cleaned). */
export function perPlatformTexts(raw: unknown, platforms: string[]): PerPlatform {
  const out: PerPlatform = {};
  if (!raw || typeof raw !== "object") return out;
  for (const p of new Set(platforms)) {
    const v = (raw as Record<string, { title?: unknown; caption?: unknown } | undefined>)[p];
    if (!v || typeof v !== "object") continue;
    const title = typeof v.title === "string" ? v.title.trim().slice(0, 100) : "";
    const caption = typeof v.caption === "string" ? v.caption.trim().slice(0, 2200) : "";
    if (title || caption) out[p] = { title, caption };
  }
  return out;
}

export type PublishInput = {
  caption: string;
  /** per-network texts; networks without one get the shared caption */
  perPlatform?: PerPlatform;
  title?: string;
  videoUrl: string;
  targets: { platform: string; accountId: string }[];
  scheduledFor?: string | null; // ISO; empty = now
  /** chosen by the creator on the publish screen (TikTok asks for an explicit choice) */
  tiktokPrivacy?: TikTokPrivacy;
  /** interactions and commercial disclosure, chosen by the creator (none on by default) */
  tiktok?: TikTokPostOptions;
  /** chosen by the creator on the publish screen (required by the route when YouTube is a target) */
  youtubePrivacy?: YouTubePrivacy;
  /** the creator's own "made for kids" declaration (COPPA): never assumed by the Clipo */
  youtubeMadeForKids?: boolean;
};

export async function publish(uid: string, input: PublishInput, opts: { maxAccounts?: number | null } = {}) {
  const accounts = await listAccounts(uid);
  // the plan's account limit also applies here: an account connected past the limit
  // (two tabs at once, or a downgrade) does not publish until another is disconnected
  const allowed = opts.maxAccounts ? accounts.slice(0, opts.maxAccounts) : accounts;
  const mine = new Set(allowed.map((a) => a.id));
  const outside = input.targets.filter((t) => !mine.has(t.accountId) && accounts.some((a) => a.id === t.accountId));
  if (outside.length)
    throw new ZernioError(`Seu plano permite publicar em ${contas(opts.maxAccounts ?? 0)} conectadas. Desconecte uma conta em Conexões ou faça upgrade em Planos.`, 402, "limit");
  const targets = input.targets.filter((t) => mine.has(t.accountId));
  if (!targets.length) throw new ZernioError("Escolha pelo menos uma conta conectada", 400);
  const title = (input.title || input.caption.split(/\r?\n/)[0] || "Clipo").slice(0, 100);
  const body: Record<string, unknown> = {
    content: input.caption.slice(0, 2200),
    title,
    mediaItems: [{ type: "video", url: input.videoUrl }],
    platforms: targets.map((t) => {
      const p: Record<string, unknown> = { platform: t.platform, accountId: t.accountId };
      const own = input.perPlatform?.[t.platform];
      // each network gets the text written for it ("customContent" overrides the shared content)
      if (own?.caption) p.customContent = own.caption.slice(0, 2200);
      // YouTube decides Short vs. video from duration and aspect ratio; the title goes here, per platform
      if (t.platform === "youtube") p.platformSpecificData = { title: (own?.title || title).slice(0, 100), visibility: input.youtubePrivacy ?? "private", madeForKids: input.youtubeMadeForKids === true };
      return p;
    }),
  };
  if (targets.some((t) => t.platform === "tiktok")) {
    // TikTok requires these on every post; the publish screen shows the consent text
    body.tiktokSettings = {
      privacy_level: input.tiktokPrivacy ?? "SELF_ONLY", // the route requires an explicit choice; never public by default
      // the creator turns each interaction on by hand on the publish screen (none on by default)
      allow_comment: input.tiktok?.comment === true,
      allow_duet: input.tiktok?.duet === true,
      allow_stitch: input.tiktok?.stitch === true,
      // the screen shows the video and the consent text; the creator pressed Publish
      content_preview_confirmed: true,
      express_consent_given: true,
      // commercial content disclosure (docs.zernio.com/platforms/tiktok/fields)
      ...commercialContent({ yourBrand: input.tiktok?.yourBrand === true, branded: input.tiktok?.branded === true }),
    };
  }
  if (input.scheduledFor) {
    // scheduledFor is an absolute UTC instant ("…Z"); naming UTC as the zone keeps it exact
    // whether the API reads the offset or interprets the wall time in `timezone`
    body.scheduledFor = new Date(input.scheduledFor).toISOString();
    body.timezone = "UTC";
  } else body.publishNow = true;
  const res = await z<{ post: { _id: string; status: string; scheduledFor?: string; platforms?: { platform: string; status?: string; errorMessage?: string; error?: string }[] }; warnings?: string[] }>("/posts", { json: body });
  // 207 also counts as "ok": read the post status to catch partial failures
  if (res.post?.status === "failed") {
    const why = res.post.platforms?.map((p) => p.errorMessage ?? p.error).find(Boolean);
    console.error("zernio publish failed", JSON.stringify({ platforms: res.post.platforms, warnings: res.warnings }).slice(0, 2000));
    throw new ZernioError(why ? `A rede recusou o vídeo: ${why}` : "As redes recusaram o vídeo.", 502);
  }
  return res.post;
}

export type SocialPost = {
  id: string;
  title: string;
  content: string;
  status: string;
  scheduledFor: string | null;
  publishedAt: string | null;
  platforms: { platform: string; status: string; url: string | null; error: string | null }[];
  thumbnail: string | null;
};

/** Error fields come as text or as objects depending on the network. */
function errorText(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "string") return v.slice(0, 500);
  try {
    return JSON.stringify(v).slice(0, 500);
  } catch {
    return null;
  }
}

function toPost(p: Record<string, unknown>): SocialPost {
  const platforms = (Array.isArray(p.platforms) ? p.platforms : []) as Record<string, unknown>[];
  const media = (Array.isArray(p.mediaItems) ? p.mediaItems : []) as Record<string, unknown>[];
  return {
    id: String(p._id),
    title: String(p.title ?? ""),
    content: String(p.content ?? ""),
    status: String(p.status ?? ""),
    scheduledFor: (p.scheduledFor as string) ?? null,
    publishedAt: (p.publishedAt as string) ?? null,
    platforms: platforms.map((x) => ({
      platform: String(x.platform ?? ""),
      status: String(x.status ?? p.status ?? ""),
      url: (pick<string>(x, "platformPostUrl", "url", "postUrl") as string) ?? null,
      error: errorText(pick<unknown>(x, "errorMessage", "error.message", "error", "failureReason")),
    })),
    thumbnail: (pick<string>(media[0] ?? {}, "thumbnail", "thumbnailUrl") as string) ?? null,
  };
}

export async function listPosts(uid: string, limit = 50) {
  const profileId = await existingProfile(uid);
  if (!profileId) return [];
  const res = await z<{ posts: Record<string, unknown>[] }>(`/posts?profileId=${profileId}&limit=${limit}`);
  return (res.posts ?? []).map(toPost);
}

export async function deletePost(uid: string, postId: string) {
  const posts = await listPosts(uid, 100);
  if (!posts.some((p) => p.id === postId)) throw new ZernioError("Post não encontrado", 404);
  await z(`/posts/${postId}`, { method: "DELETE" });
}

/** No metrics (a member without accounts on Zernio). */
export const EMPTY_DASHBOARD: Dashboard = {
  totals: { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0, saves: 0, views: 0, engagementRate: 0 },
  followers: { current: 0, gained: 0, byAccount: [] },
  daily: [],
  topPosts: [],
  recentPosts: [],
};

export type Dashboard = {
  totals: { impressions: number; reach: number; likes: number; comments: number; shares: number; saves: number; views: number; engagementRate: number };
  followers: { current: number; gained: number; byAccount: { accountId?: string; platform?: string; current?: number; gained?: number }[] };
  daily: { date: string; impressions: number; reach: number; engagement: number; views: number; followersGained: number }[];
  topPosts: Record<string, unknown>[];
  recentPosts: Record<string, unknown>[];
};

export async function dashboard(uid: string, days = 30): Promise<Dashboard> {
  const profileId = await existingProfile(uid);
  if (!profileId) return EMPTY_DASHBOARD;
  const to = new Date();
  const from = new Date(Date.now() - (days - 1) * 86_400_000);
  const d = (x: Date) => x.toISOString().slice(0, 10);
  return z<Dashboard>(`/analytics/dashboard?profileId=${profileId}&fromDate=${d(from)}&toDate=${d(to)}`);
}

export type PostMetrics = {
  id: string;
  title: string;
  platform: string;
  publishedAt: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  url: string | null;
};

export async function postAnalytics(uid: string): Promise<PostMetrics[]> {
  const profileId = await existingProfile(uid);
  if (!profileId) return [];
  const res = await z<{ posts: Record<string, unknown>[] }>(`/analytics?profileId=${profileId}&limit=100`);
  return (res.posts ?? []).map((p) => {
    const a = (p.analytics ?? p.metrics ?? {}) as Record<string, unknown>;
    const n = (k: string) => Number(a[k] ?? p[k] ?? 0) || 0;
    return {
      id: String(p._id ?? p.postId ?? p.id),
      title: String(p.title ?? p.content ?? "").slice(0, 120),
      platform: String(p.platform ?? (Array.isArray(p.platforms) ? (p.platforms[0] as Record<string, unknown>)?.platform : "") ?? ""),
      publishedAt: (p.publishedAt as string) ?? null,
      views: n("views") || n("impressions"),
      likes: n("likes"),
      comments: n("comments"),
      shares: n("shares"),
      saves: n("saves"),
      url: (p.platformPostUrl as string) ?? null,
    };
  });
}

/* ---------- administrator audit (read-only) ---------- */

export type AuditAccount = {
  id: string;
  platform: string;
  username: string;
  profileId: string | null;
  enabled: boolean;
  needsReconnection: boolean;
  connectedAt: string | null;
};
export type AuditProfile = { id: string; name: string; externalId: string | null; accounts: number };

/** Every profile and account in the integration's workspace (all customers, tests, defaults). Never changes anything. */
export async function workspaceInventory() {
  const profiles: AuditProfile[] = [];
  for (let skip = 0; skip < 5000; skip += 100) {
    const page = await z<{ profiles?: Profile[] }>(`/profiles?limit=100&skip=${skip}`);
    const list = page.profiles ?? [];
    profiles.push(...list.map((p) => ({ id: p._id, name: p.name, externalId: p.externalId ?? null, accounts: 0 })));
    if (list.length < 100) break;
  }
  const accounts: AuditAccount[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 50; i++) {
    const q: string = `/accounts?limit=500&includeStatusCounts=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const page = await z<{ accounts?: RawAccount[]; pagination?: { nextCursor?: string | null } }>(q);
    for (const a of page.accounts ?? []) {
      const prof = pick<unknown>(a, "profileId._id", "profileId", "profile._id", "profile");
      accounts.push({
        id: a._id,
        platform: a.platform,
        username: String(pick(a, "username", "displayName", "name") ?? ""),
        profileId: typeof prof === "string" ? prof : null,
        enabled: a.enabled !== false,
        needsReconnection: pick<boolean>(a, "needsReconnection") === true,
        connectedAt: (pick<string>(a, "connectedAt", "createdAt") as string | undefined) ?? null,
      });
    }
    cursor = page.pagination?.nextCursor ?? null;
    if (!cursor) break;
  }
  for (const p of profiles) p.accounts = accounts.filter((a) => a.profileId === p.id).length;
  return { profiles, accounts };
}

type RawCreatorInfo = {
  creator?: { nickname?: string; avatarUrl?: string; canPostMore?: boolean };
  privacyLevels?: { value?: string }[];
  postingLimits?: { maxVideoDurationSec?: number; interactionSettings?: Record<string, { enabled?: boolean } | null> };
};

/** The latest TikTok creator info of an account connected through the partner (GET /accounts/{id}/tiktok/creator-info). */
export async function tiktokCreatorInfo(accountId: string, fallbackName: string): Promise<TikTokCreator> {
  const raw = await z<RawCreatorInfo & { data?: RawCreatorInfo }>(`/accounts/${encodeURIComponent(accountId)}/tiktok/creator-info?mediaType=video`);
  const j = raw.data ?? raw;
  const on = (k: string) => j.postingLimits?.interactionSettings?.[k]?.enabled !== false;
  const canPost = j.creator?.canPostMore !== false;
  return {
    accountId,
    nickname: j.creator?.nickname || fallbackName,
    avatar: j.creator?.avatarUrl ?? null,
    privacyOptions: (j.privacyLevels ?? []).map((p) => String(p.value ?? "")).filter((v) => (TIKTOK_PRIVACY as readonly string[]).includes(v)),
    comment: on("allow_comment"),
    duet: on("allow_duet"),
    stitch: on("allow_stitch"),
    maxDurationSec: Number(j.postingLimits?.maxVideoDurationSec) || null,
    canPost,
    reason: canPost ? undefined : "O TikTok não permite novas publicações desta conta agora. Tente de novo mais tarde.",
  };
}
