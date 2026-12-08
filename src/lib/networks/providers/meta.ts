import "server-only";
import { failure, NetworkError, type Identity, type NetworkProvider, type PublishContext, type TargetResult, type Tokens } from "../types";

// Meta official APIs (developers.facebook.com), prepared and off until configured.
//
// Instagram — "Instagram API with Instagram Login" (no Facebook Page needed; professional account required):
//   authorize www.instagram.com/oauth/authorize → code → api.instagram.com/oauth/access_token (short, 1 h)
//   → graph.instagram.com/access_token?grant_type=ig_exchange_token (60 days)
//   → graph.instagram.com/refresh_access_token (token ≥ 24 h old and not expired; +60 days)
//   Reels: POST /{ig-user-id}/media (media_type=REELS, video_url public) → poll status_code → POST /media_publish.
//   No native scheduling: Clipo's queue sends at the time (cron). Containers expire in 24 h.
//
// Facebook Pages — Facebook Login, permissions pages_show_list, pages_read_engagement, pages_manage_posts:
//   code → user token → long-lived user token (60 days) → /me/accounts → Page tokens (no expiry).
//   Reels: POST /{page-id}/video_reels upload_phase=start → rupload (file_url header) → finish with
//   video_state PUBLISHED or SCHEDULED (+ scheduled_publish_time: > 10 min and ≤ 29 days). Native scheduling.

const V = () => process.env.META_GRAPH_VERSION || "v27.0";
const igId = () => process.env.INSTAGRAM_APP_ID || "";
const igSecret = () => process.env.INSTAGRAM_APP_SECRET || "";
const fbId = () => process.env.META_APP_ID || "";
const fbSecret = () => process.env.META_APP_SECRET || "";

async function getJson<T>(url: string, label: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init });
  if (!r.ok) throw await failure(r, label);
  return (await r.json()) as T;
}
const form = (o: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o) });
const DAY = 86_400_000;

/* ---------------- Instagram ---------------- */

const IG = "https://graph.instagram.com";

async function igPoll(container: string, token: string, tries: number, waitMs: number) {
  for (let i = 0; i < tries; i++) {
    const s = await getJson<{ status_code?: string; status?: string }>(`${IG}/${V()}/${container}?fields=status_code,status&access_token=${encodeURIComponent(token)}`, "Instagram");
    if (s.status_code !== "IN_PROGRESS") return s;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, waitMs));
  }
  return { status_code: "IN_PROGRESS" };
}

async function igFinish(ctx: PublishContext, container: string, tries: number): Promise<TargetResult> {
  const igUser = ctx.account.externalId;
  const s = await igPoll(container, ctx.tokens.access, tries, 4000);
  if (s.status_code === "IN_PROGRESS") return { state: "processing", pending: container };
  if (s.status_code !== "FINISHED") return { state: "failed", error: `O Instagram não processou o vídeo (${s.status_code ?? "erro"}${s.status ? `: ${s.status}` : ""}).` };
  const pub = await getJson<{ id: string }>(`${IG}/${V()}/${igUser}/media_publish`, "Instagram", form({ creation_id: container, access_token: ctx.tokens.access }));
  const link = await getJson<{ permalink?: string }>(`${IG}/${V()}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(ctx.tokens.access)}`, "Instagram").catch(() => ({ permalink: undefined }));
  return { state: "published", remoteId: pub.id, url: link.permalink ?? null };
}

export const instagram: NetworkProvider = {
  platform: "instagram",
  label: "Instagram",
  scheduling: "queue",
  refreshAheadMs: 7 * DAY,
  configured: () => Boolean(igId() && igSecret()),

  authorizeUrl({ state, redirectUri }) {
    const q = new URLSearchParams({ client_id: igId(), redirect_uri: redirectUri, response_type: "code", scope: "instagram_business_basic,instagram_business_content_publish", state });
    return `https://www.instagram.com/oauth/authorize?${q}`;
  },

  async exchange({ code, redirectUri }) {
    const short = await getJson<{ access_token?: string; data?: { access_token: string; permissions?: string | string[] }[]; permissions?: string | string[] }>(
      "https://api.instagram.com/oauth/access_token",
      "Instagram",
      form({ client_id: igId(), client_secret: igSecret(), grant_type: "authorization_code", redirect_uri: redirectUri, code: code.replace(/#_$/, "") }),
    );
    const tok = short.access_token ?? short.data?.[0]?.access_token;
    const perms = String(short.permissions ?? short.data?.[0]?.permissions ?? "");
    if (!tok) throw new NetworkError("O Instagram não liberou o acesso. Tente conectar de novo.", 400, "no_token");
    if (perms && !perms.includes("instagram_business_content_publish")) throw new NetworkError("Para publicar, autorize a publicação de conteúdo no Instagram.", 400, "scope");
    const long = await getJson<{ access_token: string; expires_in: number }>(`${IG}/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(igSecret())}&access_token=${encodeURIComponent(tok)}`, "Instagram");
    return { access: long.access_token, expiresAt: Date.now() + long.expires_in * 1000, issuedAt: Date.now() };
  },

  async identities(t) {
    const me = await getJson<{ user_id?: string; id?: string; username?: string; name?: string; profile_picture_url?: string; followers_count?: number; account_type?: string }>(
      `${IG}/${V()}/me?fields=user_id,username,name,profile_picture_url,followers_count,account_type&access_token=${encodeURIComponent(t.access)}`,
      "Instagram",
    );
    if (me.account_type && !/BUSINESS|MEDIA_CREATOR|CREATOR/i.test(me.account_type))
      throw new NetworkError("O Instagram precisa ser uma conta profissional (criador ou empresa) para publicar.", 400, "not_professional");
    return [{ externalId: String(me.user_id ?? me.id), username: me.username ?? "", name: me.name ?? me.username ?? "Instagram", avatar: me.profile_picture_url ?? null, followers: me.followers_count ?? null }] as Identity[];
  },

  async refresh(t) {
    // Meta refreshes only a token at least 24 h old and still valid
    if (typeof t.issuedAt === "number" && Date.now() - t.issuedAt < DAY) return t;
    const n = await getJson<{ access_token: string; expires_in: number }>(`${IG}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(t.access)}`, "Instagram").catch((e) => {
      throw e instanceof NetworkError ? new NetworkError("A autorização do Instagram expirou. Reconecte a conta em Conexões.", 401, "reconnect", e.detail, true) : e;
    });
    return { ...t, access: n.access_token, expiresAt: Date.now() + n.expires_in * 1000, issuedAt: Date.now() };
  },

  async publish(ctx) {
    const c = await getJson<{ id: string }>(
      `${IG}/${V()}/${ctx.account.externalId}/media`,
      "Instagram",
      form({ media_type: "REELS", video_url: ctx.media.url, caption: ctx.caption.slice(0, 2200), share_to_feed: "true", access_token: ctx.tokens.access }),
    );
    // short wait here; the agenda/cron finishes it if Instagram is still processing
    return igFinish(ctx, c.id, 5);
  },

  advance: (ctx, pending) => igFinish(ctx, pending, 1),
};

/* ---------------- Facebook Pages ---------------- */

const FB = "https://graph.facebook.com";

export const facebook: NetworkProvider = {
  platform: "facebook",
  label: "Facebook",
  scheduling: "native",
  maxScheduleDays: 29,
  configured: () => Boolean(fbId() && fbSecret()),

  authorizeUrl({ state, redirectUri }) {
    const q = new URLSearchParams({ client_id: fbId(), redirect_uri: redirectUri, state, response_type: "code", scope: "pages_show_list,pages_read_engagement,pages_manage_posts" });
    return `https://www.facebook.com/${V()}/dialog/oauth?${q}`;
  },

  async exchange({ code, redirectUri }) {
    const short = await getJson<{ access_token: string }>(
      `${FB}/${V()}/oauth/access_token?${new URLSearchParams({ client_id: fbId(), client_secret: fbSecret(), redirect_uri: redirectUri, code })}`,
      "Facebook",
    );
    const long = await getJson<{ access_token: string; expires_in?: number }>(
      `${FB}/${V()}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: fbId(), client_secret: fbSecret(), fb_exchange_token: short.access_token })}`,
      "Facebook",
    );
    return { access: long.access_token, userTokenExpiresAt: Date.now() + (long.expires_in ?? 60 * 86400) * 1000 };
  },

  async identities(t) {
    const pages = await getJson<{ data?: { id: string; name: string; access_token: string; tasks?: string[]; followers_count?: number; picture?: { data?: { url?: string } } }[] }>(
      `${FB}/${V()}/me/accounts?fields=id,name,access_token,tasks,followers_count,picture{url}&access_token=${encodeURIComponent(t.access)}`,
      "Facebook",
    );
    const usable = (pages.data ?? []).filter((p) => !p.tasks || p.tasks.some((x) => x === "CREATE_CONTENT" || x === "MANAGE"));
    if (!usable.length) throw new NetworkError("Nenhuma Página do Facebook com permissão de publicar foi autorizada.", 400, "no_page");
    // each Page carries its own token (long-lived, no expiry)
    return usable.map<Identity>((p) => ({ externalId: p.id, username: "", name: p.name, avatar: p.picture?.data?.url ?? null, followers: p.followers_count ?? null, tokens: { access: p.access_token } }));
  },

  async publish(ctx) {
    const page = ctx.account.externalId;
    const token = ctx.tokens.access;
    const start = await getJson<{ video_id: string }>(`${FB}/${V()}/${page}/video_reels`, "Facebook", form({ upload_phase: "start", access_token: token }));
    // Facebook downloads the export from the signed link (file_url)
    await getJson<{ success?: boolean }>(`https://rupload.facebook.com/video-upload/${V()}/${start.video_id}`, "Facebook", {
      method: "POST",
      headers: { authorization: `OAuth ${token}`, file_url: ctx.media.url },
    });
    const when = ctx.scheduledFor ? Date.parse(ctx.scheduledFor) : 0;
    const schedule = when > Date.now() + 10 * 60_000;
    const fin: Record<string, string> = { upload_phase: "finish", video_id: start.video_id, video_state: schedule ? "SCHEDULED" : "PUBLISHED", description: ctx.caption.slice(0, 2200), title: ctx.title, access_token: token };
    if (schedule) fin.scheduled_publish_time = String(Math.floor(when / 1000));
    const done = await getJson<{ success?: boolean }>(`${FB}/${V()}/${page}/video_reels`, "Facebook", form(fin));
    if (done.success === false) return { state: "failed", remoteId: start.video_id, error: "O Facebook recusou o vídeo." };
    return { state: schedule ? "scheduled" : "published", remoteId: start.video_id, url: `https://www.facebook.com/reel/${start.video_id}` };
  },
};

export type { Tokens };
