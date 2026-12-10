import "server-only";
import { cred } from "../credentials";
import { failure, NetworkError, type Identity, type NetworkProvider, type PublishContext, type TargetResult, type Tokens } from "../types";

// Meta official APIs (developers.facebook.com). Off until configured.
//
// Current model: Facebook Login for Business with a configuration (config_id). One Meta app serves
// both networks; each client logs in with their own Facebook account and picks their own Pages and
// Instagram professional accounts. No fixed admin token is involved.
//   dialog  www.facebook.com/{v}/dialog/oauth?client_id&redirect_uri&state&response_type=code&config_id
//           &override_default_response_type=true          ("config_id has replaced scope")
//   code  → graph.facebook.com/{v}/oauth/access_token (redirect_uri identical to the dialog's)
//   user token → fb_exchange_token → long-lived (~60 days). System-user configs (BISU) already
//           return a token that never expires: the exchange is skipped when it is refused.
//   /me/accounts → each Page with its own Page token (long-lived Page tokens do not expire)
//           and its linked instagram_business_account (Business or Creator).
//   Instagram Reels: POST graph.facebook.com/{v}/{ig-id}/media (media_type=REELS, video_url) → status_code
//           (IN_PROGRESS | FINISHED | ERROR | EXPIRED | PUBLISHED) → POST /{ig-id}/media_publish.
//           No native scheduling: the Clipo queue sends at the time. Containers expire in 24 h.
//   Facebook Reels: POST /{page-id}/video_reels start → rupload (file_url) → finish PUBLISHED or
//           SCHEDULED (scheduled_publish_time > 10 min and ≤ 29 days).
//
// Legacy model kept for accounts connected before: "Instagram API with Instagram Login"
// (INSTAGRAM_APP_ID/SECRET, graph.instagram.com). Used only when no configuration id is set.

const V = () => process.env.META_GRAPH_VERSION || "v27.0";
const igId = () => cred("INSTAGRAM_APP_ID");
const igSecret = () => cred("INSTAGRAM_APP_SECRET");
const fbId = () => cred("META_APP_ID");
const fbSecret = () => cred("META_APP_SECRET");
/** configuration ids of Facebook Login for Business (one for both networks, or one each) */
export const metaConfig = (platform: "instagram" | "facebook") =>
  cred(platform === "instagram" ? "META_IG_CONFIG_ID" : "META_FB_CONFIG_ID") || cred("META_LOGIN_CONFIG_ID");
/** Instagram through Facebook Login for Business (current) or the legacy Instagram Login. */
export const igMode = (): "facebook" | "instagram" | null =>
  fbId() && fbSecret() && metaConfig("instagram") ? "facebook" : igId() && igSecret() ? "instagram" : null;

/** Variables still missing for the current model (Facebook Login for Business). */
export function metaMissing(platform: "instagram" | "facebook") {
  const out: string[] = [];
  if (!fbId()) out.push("META_APP_ID");
  if (!fbSecret()) out.push("META_APP_SECRET");
  if (!metaConfig(platform)) out.push(platform === "instagram" ? "META_IG_CONFIG_ID (ou META_LOGIN_CONFIG_ID)" : "META_LOGIN_CONFIG_ID (ou META_FB_CONFIG_ID)");
  return out;
}

/** Only what publishing needs: no ads, messages, comments or insights. */
export const META_PERMISSIONS = {
  instagram: ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"],
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
} as const;

/** Meta answers errors as 400 + JSON; the code tells an expired login from a refused video. */
async function metaFailure(r: Response, label: string): Promise<NetworkError> {
  const text = await r.clone().text().catch(() => "");
  let err: { code?: number; error_subcode?: number; message?: string; error_user_msg?: string } = {};
  try {
    err = (JSON.parse(text) as { error?: typeof err }).error ?? {};
  } catch {}
  const detail = `${label} HTTP ${r.status} · ${text.slice(0, 400)}`;
  const code = Number(err.code);
  const msg = err.message ?? "";
  // Clipo's own setup (owner fixes it in Vercel / the Meta panel), not the member's account
  if (/client[ _]secret|app secret/i.test(msg) || code === 101)
    return new NetworkError("A integração do Clipo com a Meta está com a chave do app recusada pela Meta. O administrador precisa corrigir a configuração.", 503, "app_credentials", detail);
  if (code === 191 || /redirect_uri/i.test(msg))
    return new NetworkError("O endereço de retorno do Clipo não está autorizado no app da Meta. O administrador precisa corrigir a configuração.", 503, "redirect_mismatch", detail);
  if (code === 100 && (err.error_subcode === 36007 || err.error_subcode === 36009 || /verification code|authorization code|code has (been used|expired)/i.test(msg)))
    return new NetworkError("A autorização da Meta expirou ou já foi usada. Conecte de novo.", 400, "code_invalid", detail);
  if (code === 190 || code === 102 || code === 458 || code === 460 || code === 463)
    return new NetworkError(`A autorização do ${label} expirou ou foi removida. Reconecte a conta em Conexões.`, 401, "reconnect", detail, true);
  if (code === 10 || code === 200 || code === 3 || (code >= 200 && code < 300))
    return new NetworkError(`O ${label} não deu permissão para publicar nesta conta. Reconecte e marque a permissão de publicação.`, 403, "scope", detail);
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80001 || code === 80002)
    return new NetworkError(`O ${label} pediu uma pausa (limite de uso da API). Tente de novo em alguns minutos.`, 429, "rate_limited", detail);
  if (code === 9 && err.error_subcode === 2207042)
    return new NetworkError(`A conta atingiu o limite de publicações pela API nas últimas 24 horas. Tente de novo mais tarde.`, 429, "quota", detail);
  if (code === 368) return new NetworkError(`O ${label} bloqueou a publicação por política da plataforma.`, 403, "policy", detail);
  if (code === 352 || code === 2207026 || err.error_subcode === 2207026)
    return new NetworkError(`O ${label} não aceitou o formato do vídeo (use MP4 vertical, H.264, de 3 s a 15 min).`, 400, "format", detail);
  return failure(r, label);
}

async function getJson<T>(url: string, label: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: "no-store", ...init });
  if (!r.ok) throw await metaFailure(r, label);
  return (await r.json()) as T;
}
const form = (o: Record<string, string>) => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(o) });
const DAY = 86_400_000;
const FB = "https://graph.facebook.com";
const IG = "https://graph.instagram.com";

/* ---------------- Facebook Login (both networks) ---------------- */

/** The login dialog: with a configuration (Facebook Login for Business) or, without one, the classic scopes. */
export function fbDialog(platform: "instagram" | "facebook", state: string, redirectUri: string) {
  const config = metaConfig(platform);
  const q = new URLSearchParams({ client_id: fbId(), redirect_uri: redirectUri, state, response_type: "code" });
  if (config) {
    q.set("config_id", config);
    q.set("override_default_response_type", "true");
  } else q.set("scope", META_PERMISSIONS[platform].join(","));
  return `https://www.facebook.com/${V()}/dialog/oauth?${q}`;
}

/** code → user token (long-lived when Meta allows) + the app-scoped id of whoever logged in. */
async function fbExchange(code: string, redirectUri: string, label: string): Promise<Tokens> {
  const short = await getJson<{ access_token: string; expires_in?: number }>(
    `${FB}/${V()}/oauth/access_token?${new URLSearchParams({ client_id: fbId(), client_secret: fbSecret(), redirect_uri: redirectUri, code })}`,
    label,
  );
  let user = short.access_token;
  let expires = short.expires_in;
  // user-token configs: ~60 days; system-user (BISU) configs already never expire and may refuse the exchange
  const long = await getJson<{ access_token: string; expires_in?: number }>(
    `${FB}/${V()}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: fbId(), client_secret: fbSecret(), fb_exchange_token: user })}`,
    label,
  ).catch(() => null);
  if (long?.access_token) {
    user = long.access_token;
    expires = long.expires_in ?? 60 * 86_400;
  }
  const me = await getJson<{ id?: string }>(`${FB}/${V()}/me?fields=id&access_token=${encodeURIComponent(user)}`, label).catch(() => ({ id: undefined }));
  return { access: user, user, via: "fb", metaUser: me.id ?? null, userTokenExpiresAt: expires ? Date.now() + expires * 1000 : null };
}

type Page = {
  id: string;
  name: string;
  access_token?: string;
  tasks?: string[];
  followers_count?: number;
  picture?: { data?: { url?: string } };
  instagram_business_account?: IgRef;
  /** Instagram linked in the Page's settings (same professional account id); fallback when the field above is absent */
  connected_instagram_account?: IgRef;
};
type IgRef = { id: string; username?: string; name?: string; profile_picture_url?: string; followers_count?: number };

/** Permissions the person actually granted (null when Meta does not say: nothing is blocked then). */
async function grants(t: Tokens, label: string): Promise<{ granted: Set<string>; declined: Set<string> } | null> {
  const res = await getJson<{ data?: { permission: string; status: string }[] }>(`${FB}/${V()}/me/permissions?access_token=${encodeURIComponent(String(t.user ?? t.access))}`, label).catch(() => null);
  if (!res?.data?.length) return null;
  return {
    granted: new Set(res.data.filter((p) => p.status === "granted").map((p) => p.permission)),
    declined: new Set(res.data.filter((p) => p.status !== "granted").map((p) => p.permission)),
  };
}
/** What publishing on each network cannot do without (pages_read_engagement is only needed for reading). */
const REQUIRED = { instagram: ["instagram_basic", "instagram_content_publish", "pages_show_list"], facebook: ["pages_show_list", "pages_manage_posts"] } as const;
const permsText = (g: { granted: Set<string>; declined: Set<string> } | null) =>
  g ? `permissões concedidas: ${[...g.granted].join(", ") || "nenhuma"}${g.declined.size ? ` · recusadas: ${[...g.declined].join(", ")}` : ""}` : "permissões: a Meta não informou";
/** Refuses a connection whose token lacks what publishing needs (only when Meta lists the permissions). */
function requireGrants(platform: "instagram" | "facebook", g: Awaited<ReturnType<typeof grants>>, label: string) {
  if (!g) return;
  const missing = REQUIRED[platform].filter((p) => !g.granted.has(p));
  if (missing.length)
    throw new NetworkError(`O ${label} não recebeu as permissões necessárias para publicar. Conecte de novo e mantenha todas as permissões marcadas.`, 403, "scope", `faltam: ${missing.join(", ")} · ${permsText(g)}`);
}

/** Pages the person authorized, with their own tokens (all pages, following pagination; capped). */
async function pagesOf(t: Tokens, label: string, fields: string): Promise<Page[]> {
  const out: Page[] = [];
  let url: string | null = `${FB}/${V()}/me/accounts?limit=100&fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(String(t.user ?? t.access))}`;
  for (let i = 0; url && i < 5; i++) {
    const res: { data?: Page[]; paging?: { next?: string } } = await getJson(url, label);
    out.push(...(res.data ?? []));
    url = res.paging?.next ?? null;
  }
  return out;
}
/** a person who can publish on the Page (a missing list means Meta did not say: the publish call decides) */
const canPost = (p: Page) => !p.tasks || p.tasks.some((x) => x === "CREATE_CONTENT" || x === "MANAGE");
/** the person's own token is not kept per account: only what each account needs to publish */
const pageTokens = (t: Tokens, pageId: string, pageToken: string): Tokens => ({ access: pageToken, user: undefined, userTokenExpiresAt: undefined, via: "fb", pageId, metaUser: t.metaUser ?? null });

/* ---------------- Instagram ---------------- */

/** graph.facebook.com for accounts connected through Facebook Login; graph.instagram.com for the legacy ones */
const igHost = (t: Tokens) => (t.via === "fb" ? FB : IG);

async function igPoll(host: string, container: string, token: string, tries: number, waitMs: number) {
  for (let i = 0; i < tries; i++) {
    const s = await getJson<{ status_code?: string; status?: string }>(`${host}/${V()}/${container}?fields=status_code,status&access_token=${encodeURIComponent(token)}`, "Instagram");
    if (s.status_code !== "IN_PROGRESS") return s;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, waitMs));
  }
  return { status_code: "IN_PROGRESS" };
}

const IG_STATUS: Record<string, string> = {
  ERROR: "O Instagram não conseguiu processar o vídeo. Confira o formato (MP4 vertical, H.264, de 3 s a 15 min) e tente de novo.",
  EXPIRED: "O Instagram descartou o vídeo porque ele não foi publicado em 24 horas. Envie de novo.",
};

async function igFinish(ctx: PublishContext, container: string, tries: number): Promise<TargetResult> {
  const host = igHost(ctx.tokens);
  const igUser = ctx.account.externalId;
  const s = await igPoll(host, container, ctx.tokens.access, tries, 4000);
  if (s.status_code === "IN_PROGRESS") return { state: "processing", pending: container };
  // already published by an earlier attempt: never publish the same container twice
  if (s.status_code === "PUBLISHED") return { state: "published", remoteId: container, url: null };
  if (s.status_code !== "FINISHED") return { state: "failed", error: IG_STATUS[s.status_code ?? ""] ?? `O Instagram não processou o vídeo (${s.status_code ?? "erro"}${s.status ? `: ${s.status}` : ""}).` };
  const pub = await getJson<{ id: string }>(`${host}/${V()}/${igUser}/media_publish`, "Instagram", form({ creation_id: container, access_token: ctx.tokens.access }));
  const link = await getJson<{ permalink?: string }>(`${host}/${V()}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(ctx.tokens.access)}`, "Instagram").catch(() => ({ permalink: undefined }));
  return { state: "published", remoteId: pub.id, url: link.permalink ?? null };
}

export const instagram: NetworkProvider = {
  platform: "instagram",
  label: "Instagram",
  scheduling: "queue",
  refreshAheadMs: 7 * DAY,
  configured: () => igMode() !== null,
  missing: () => metaMissing("instagram"),

  authorizeUrl({ state, redirectUri }) {
    if (igMode() === "facebook") return fbDialog("instagram", state, redirectUri);
    const q = new URLSearchParams({ client_id: igId(), redirect_uri: redirectUri, response_type: "code", scope: "instagram_business_basic,instagram_business_content_publish", state });
    return `https://www.instagram.com/oauth/authorize?${q}`;
  },

  async exchange({ code, redirectUri }) {
    if (igMode() === "facebook") return fbExchange(code, redirectUri, "Instagram");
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
    if (t.via === "fb") {
      const g = await grants(t, "Instagram");
      requireGrants("instagram", g, "Instagram");
      const pages = await pagesOf(t, "Instagram", "id,name,access_token,tasks,instagram_business_account{id,username,name,profile_picture_url,followers_count},connected_instagram_account{id,username,name,profile_picture_url,followers_count}");
      const igOf = (p: Page) => p.instagram_business_account ?? p.connected_instagram_account;
      const linked = pages.filter((p) => igOf(p) && p.access_token && canPost(p));
      if (!linked.length) {
        // for the owner: what Meta actually returned (Page names and ids, permissions), never a token
        const seen = pages.map((p) => `${p.name} (${p.id}${igOf(p) ? ", Instagram sem permissão de publicar" : ", sem Instagram vinculado"})`).join("; ");
        throw new NetworkError(
          pages.length
            ? "Nenhuma das Páginas autorizadas tem um Instagram profissional (criador ou empresa) vinculado. No Facebook, abra a Página → Configurações → Contas vinculadas → Instagram e conecte a conta; depois conecte de novo aqui, marcando a Página e o Instagram."
            : "Nenhuma Página do Facebook foi autorizada. Na conexão, marque a Página ligada ao seu Instagram profissional.",
          400,
          "no_instagram",
          `Páginas recebidas da Meta: ${pages.length}${seen ? ` — ${seen}` : ""} · ${permsText(g)}`,
        );
      }
      return linked.map<Identity>((p) => {
        const ig = igOf(p)!;
        return { externalId: ig.id, username: ig.username ?? "", name: ig.name ?? ig.username ?? "Instagram", avatar: ig.profile_picture_url ?? null, followers: ig.followers_count ?? null, tokens: pageTokens(t, p.id, p.access_token!) };
      });
    }
    const me = await getJson<{ user_id?: string; id?: string; username?: string; name?: string; profile_picture_url?: string; followers_count?: number; account_type?: string }>(
      `${IG}/${V()}/me?fields=user_id,username,name,profile_picture_url,followers_count,account_type&access_token=${encodeURIComponent(t.access)}`,
      "Instagram",
    );
    if (me.account_type && !/BUSINESS|MEDIA_CREATOR|CREATOR/i.test(me.account_type))
      throw new NetworkError("O Instagram precisa ser uma conta profissional (criador ou empresa) para publicar.", 400, "not_professional");
    return [{ externalId: String(me.user_id ?? me.id), username: me.username ?? "", name: me.name ?? me.username ?? "Instagram", avatar: me.profile_picture_url ?? null, followers: me.followers_count ?? null }] as Identity[];
  },

  async refresh(t) {
    // Page tokens (Facebook Login) do not expire; only legacy Instagram Login tokens are refreshed
    if (t.via === "fb") return t;
    // Meta refreshes only a token at least 24 h old and still valid
    if (typeof t.issuedAt === "number" && Date.now() - t.issuedAt < DAY) return t;
    const n = await getJson<{ access_token: string; expires_in: number }>(`${IG}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(t.access)}`, "Instagram").catch((e) => {
      throw e instanceof NetworkError ? new NetworkError("A autorização do Instagram expirou. Reconecte a conta em Conexões.", 401, "reconnect", e.detail, true) : e;
    });
    return { ...t, access: n.access_token, expiresAt: Date.now() + n.expires_in * 1000, issuedAt: Date.now() };
  },

  async publish(ctx) {
    const c = await getJson<{ id: string }>(
      `${igHost(ctx.tokens)}/${V()}/${ctx.account.externalId}/media`,
      "Instagram",
      form({ media_type: "REELS", video_url: ctx.media.url, caption: ctx.caption.slice(0, 2200), share_to_feed: "true", access_token: ctx.tokens.access }),
    );
    // short wait here; the agenda/cron finishes it if Instagram is still processing
    return igFinish(ctx, c.id, 5);
  },

  advance: (ctx, pending) => igFinish(ctx, pending, 1),
};

/* ---------------- Facebook Pages ---------------- */

export const facebook: NetworkProvider = {
  platform: "facebook",
  label: "Facebook",
  scheduling: "native",
  maxScheduleDays: 29,
  configured: () => Boolean(fbId() && fbSecret()),
  missing: () => metaMissing("facebook"),

  authorizeUrl: ({ state, redirectUri }) => fbDialog("facebook", state, redirectUri),

  exchange: ({ code, redirectUri }) => fbExchange(code, redirectUri, "Facebook"),

  async identities(t) {
    const g = await grants(t, "Facebook");
    requireGrants("facebook", g, "Facebook");
    // only Pages (/me/accounts never lists a business portfolio), each with its own token and the right to publish
    const pages = await pagesOf(t, "Facebook", "id,name,access_token,tasks,followers_count,picture{url}");
    const usable = pages.filter((p) => p.id && p.access_token && canPost(p));
    if (!usable.length)
      throw new NetworkError(
        "Nenhuma Página do Facebook com permissão de publicar foi autorizada. Conecte de novo e marque a Página na tela da Meta.",
        400,
        "no_page",
        `Páginas recebidas da Meta: ${pages.length}${pages.length ? ` — ${pages.map((p) => `${p.name} (${p.id}, tarefas: ${p.tasks?.join("/") ?? "não informadas"})`).join("; ")}` : ""} · ${permsText(g)}`,
      );
    // each Page carries its own token (long-lived, no expiry)
    return usable.map<Identity>((p) => ({ externalId: p.id, username: "", name: p.name, avatar: p.picture?.data?.url ?? null, followers: p.followers_count ?? null, tokens: pageTokens(t, p.id, p.access_token!) }));
  },

  async publish(ctx) {
    const page = ctx.account.externalId;
    const token = ctx.tokens.access;
    const start = await getJson<{ video_id: string }>(`${FB}/${V()}/${page}/video_reels`, "Facebook", form({ upload_phase: "start", access_token: token }));
    // Facebook downloads the export from the signed, temporary link (file_url)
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
