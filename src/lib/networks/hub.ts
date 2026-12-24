import "server-only";
import { randomBytes } from "crypto";
import { db } from "../db";
import { directList } from "./credentials";
import { claim, release } from "./lock";
import { scheduleQueued, schedulerReady } from "./scheduler";
import { env } from "../env";
import * as zernio from "../zernio";
import type { PerPlatform, SocialAccount, SocialPost, TikTokPrivacy, YouTubePrivacy } from "../zernio";
import { allowedIds } from "../social-limits";
import { pullUrl, signedMediaUrl } from "./media";
import { providerFor, providerForAccount, tiktokSandbox, tiktokSandboxEnabled } from "./registry";
import { makeState, pkce } from "./secure";
import {
  directOwners,
  getDirect,
  getPost,
  listDirect,
  listDirectPosts,
  markReconnect,
  refreshIdentity,
  removeDirect,
  removePost,
  savePost,
  tokensOf,
  updateTokens,
  type DirectPost,
  type DirectTarget,
} from "./store";
import { DIRECT_PLATFORMS, isSandboxId, NetworkError, platformOfId, type DirectAccount, type DirectPlatform, type MediaSource, type PublishContext, type TargetResult, type Tokens } from "./types";
import { contas } from "../plans";
import { normalizeStatus, type PublishStatus } from "../publish-status";
import type { TikTokCreator, TikTokPostOptions } from "../tiktok-post";
import { creatorInfo as tiktokDirectCreator } from "./providers/tiktok";

// One entry point for the social routes. Each network goes through its official
// integration when the owner turned it on (SOCIAL_DIRECT=youtube,… and its
// credentials exist); otherwise through Zernio. Accounts already connected on
// either side keep working: ids tell who handles them ("yt_…" = official).


/** The official integration of this network is on in this environment. */
export function directEnabled(platform: string): platform is DirectPlatform {
  if (!(DIRECT_PLATFORMS as string[]).includes(platform)) return false;
  if (!directList().has(platform)) return false;
  return providerFor(platform as DirectPlatform)?.configured() ?? false;
}

/** The owner listed this network in SOCIAL_DIRECT (meant the official integration), whether or not it is ready. */
export const directListed = (platform: string) => (DIRECT_PLATFORMS as string[]).includes(platform) && directList().has(platform);

/**
 * Why the official integration of a listed network is not usable in this deployment. Vercel variables
 * only reach deployments created after they were saved: a deployment built before shows them missing.
 */
export function directProblem(platform: DirectPlatform, other?: unknown) {
  const p = providerFor(platform);
  const missing = p?.missing?.() ?? [];
  const label = p?.label ?? platform;
  return new NetworkError(
    `A conexão oficial com o ${label} ainda não está configurada nesta versão do Clipo. O administrador precisa concluir a configuração.`,
    503,
    "not_configured",
    `${label}: listado em SOCIAL_DIRECT, mas ${missing.length ? `faltam ${missing.join(", ")}` : "as credenciais estão ausentes"} neste deploy (${process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local"}). Variáveis salvas na Vercel só valem para deploys criados depois: faça um novo deploy da Preview.${other instanceof Error ? ` Alternativa (Zernio) também falhou: ${(other as { detail?: string }).detail ?? other.message}` : ""}`,
  );
}

/** Scheduled sends for networks without native scheduling need the frequent external cron (./scheduler.ts). */
export { schedulerReady };

/** A post scheduled for a network the Clipo queue sends is not sent if it is this late (the scheduler stopped). */
export const LATE_MS = 6 * 3600_000;
/** Only errors where the network surely did nothing are retried (a retry must never publish twice). */
const RETRY_CODES = new Set(["rate_limited"]);
const RETRY_WAIT_MIN = [10, 30, 60];

/** Some way of publishing exists here. */
export const socialAvailable = () => Boolean(env.zernioKey) || DIRECT_PLATFORMS.some(directEnabled);

const toAccount = (a: DirectAccount): SocialAccount & { provider: "official" } => ({
  id: a.id,
  platform: a.platform,
  username: a.username,
  name: a.name,
  avatar: a.avatar,
  followers: a.followers,
  healthy: !a.needsReconnection,
  connectedAt: a.connectedAt,
  provider: "official",
  ...(a.sandbox ? { sandbox: true } : {}),
});

/**
 * The member's Zernio accounts. When the integration does not answer (its account limit, billing, an
 * outage), the last list seen for this member is used: the official networks (YouTube…) never depend
 * on the other provider being up, and the plan count stays right.
 */
async function zernioAccounts(uid: string): Promise<{ accounts: SocialAccount[]; partial: boolean }> {
  if (!env.zernioKey) return { accounts: [], partial: false };
  try {
    const accounts = await zernio.listAccounts(uid);
    await db.put("social-zcache", uid, { uid, accounts, at: Date.now() }).catch(() => undefined);
    return { accounts, partial: false };
  } catch (e) {
    console.error("[social] lista do Zernio indisponível, usando a última conhecida", e instanceof zernio.ZernioError ? `${e.code} ${e.detail ?? ""}` : String(e));
    const cached = await db.get<{ accounts: SocialAccount[] }>("social-zcache", uid).catch(() => null);
    return { accounts: cached?.accounts ?? [], partial: true };
  }
}

/** Every account of the member (Zernio + official), in connection order (the plan keeps the first ones). */
export async function listAccounts(uid: string): Promise<SocialAccount[]> {
  return (await listAccountsDetailed(uid)).accounts;
}

/** Same as listAccounts, saying whether the Zernio part came from the last known list. */
export async function listAccountsDetailed(uid: string): Promise<{ accounts: SocialAccount[]; partial: boolean }> {
  const [viaZernio, direct] = await Promise.all([zernioAccounts(uid), listDirect(uid)]);
  const accounts = [...viaZernio.accounts, ...direct.map(toAccount)].sort((a, b) => (a.connectedAt ?? "").localeCompare(b.connectedAt ?? "") || a.id.localeCompare(b.id));
  return { accounts, partial: viaZernio.partial };
}

export async function ownAccount(uid: string, id: string) {
  return (await listAccounts(uid)).find((a) => a.id === id) ?? null;
}

/** Fixed public origin registered in the networks' consoles (redirect URIs must match exactly). */
export const oauthOrigin = (requestOrigin: string) => (process.env.SOCIAL_OAUTH_ORIGIN || requestOrigin).replace(/\/+$/, "");
export const redirectUri = (origin: string, platform: string) => `${oauthOrigin(origin)}/api/social/oauth/${platform}`;

/** The network's official login page for this member. */
export async function connectUrl(uid: string, platform: zernio.SocialPlatform, origin: string) {
  if (directEnabled(platform)) {
    const p = providerFor(platform)!;
    const challenge = p.usesPkce ? pkce() : null;
    const { state, nonce } = makeState(uid, platform, challenge ? { verifier: challenge.verifier } : {});
    // single use: the callback deletes it
    await db.put("net-state", nonce, { uid, exp: Date.now() + 10 * 60_000 });
    return p.authorizeUrl({ state, redirectUri: redirectUri(origin, platform), challenge: challenge?.challenge });
  }
  // listed as official but not ready in this deployment: the other provider may still serve it; when it
  // cannot, the member gets the real cause (and the owner the missing variables), not a generic message
  if (directListed(platform)) {
    if (!env.zernioKey) throw directProblem(platform as DirectPlatform);
    return zernio.connectUrl(uid, platform, `${origin}/conexoes?conectado=${platform}`).catch((e: unknown) => {
      throw directProblem(platform as DirectPlatform, e);
    });
  }
  if (!env.zernioKey) throw new NetworkError("A conexão com essa rede não está disponível no momento.", 503, "not_configured");
  return zernio.connectUrl(uid, platform, `${origin}/conexoes?conectado=${platform}`);
}

/** TikTok Sandbox login page (administrators only; never in Production). Same return address as the official app. */
export async function sandboxConnectUrl(uid: string, origin: string) {
  if (!tiktokSandboxEnabled()) throw new NetworkError("O Sandbox do TikTok não está configurado neste ambiente.", 503, "not_configured", `faltam ${tiktokSandbox.missing?.().join(", ") || "credenciais"} ou o ambiente é Production`);
  const { state, nonce } = makeState(uid, "tiktok", { sandbox: true });
  await db.put("net-state", nonce, { uid, exp: Date.now() + 10 * 60_000 });
  return tiktokSandbox.authorizeUrl({ state, redirectUri: redirectUri(origin, "tiktok") });
}

export async function disconnect(uid: string, id: string) {
  if (!platformOfId(id)) return zernio.disconnect(uid, id);
  const a = await getDirect(uid, id);
  if (!a) throw new NetworkError("Conta não encontrada", 404, "not_found");
  const p = providerForAccount(a);
  try {
    await p?.revoke?.(tokensOf(a));
  } catch {}
  await removeDirect(a);
}

export const RECHECK_EVERY_MS = 20 * 3_600_000;

/**
 * YouTube API Services policy: reconfirm periodically that each authorization is still valid, keep the
 * stored channel data no older than 30 days, and delete the data within 7 days of a revocation.
 * Once a day per channel: renew the token (a revoked one fails at once), read the channel's name, avatar
 * and subscribers again and store them; a refused authorization loses its tokens now and the account is
 * deleted after REVOKED_TTL_MS (listDirect). Runs from the social cron, within a time budget.
 */
export async function recheckDirect(now = Date.now(), budgetMs = 20_000) {
  const started = Date.now();
  const out = { checked: 0, refused: 0, failed: 0, left: 0 };
  for (const uid of await directOwners()) {
    const accounts = await listDirect(uid, now); // also deletes revoked accounts past the deadline
    for (const a of accounts) {
      if (a.needsReconnection) continue;
      if (a.platform !== "youtube") {
        // Threads and Pinterest: renew tokens that would die unused (no identity re-read needed)
        const kp = providerForAccount(a);
        if (!kp?.keepAlive || !kp.refresh || !kp.configured()) continue;
        const t = tokensOf(a);
        if (!t.expiresAt || t.expiresAt > now + (kp.refreshAheadMs ?? 0)) continue;
        if (Date.now() - started > budgetMs) {
          out.left++;
          continue;
        }
        try {
          await updateTokens(a, await kp.refresh(t));
          out.checked++;
        } catch (e) {
          if (e instanceof NetworkError && e.reconnect) {
            await markReconnect(a);
            out.refused++;
          } else out.failed++;
        }
        continue;
      }
      if (a.checkedAt && now - Date.parse(a.checkedAt) < RECHECK_EVERY_MS) continue;
      if (Date.now() - started > budgetMs) {
        out.left++;
        continue;
      }
      const p = providerForAccount(a);
      if (!p?.refresh || !p.configured()) continue;
      try {
        const tokens = await p.refresh(tokensOf(a));
        const who = (await p.identities(tokens)).find((i) => i.externalId === a.externalId);
        if (!who) {
          // the channel is no longer reachable with this authorization
          await markReconnect(a);
          out.refused++;
          continue;
        }
        await refreshIdentity(a, who, tokens, new Date(now).toISOString());
        out.checked++;
      } catch (e) {
        if (e instanceof NetworkError && e.reconnect) {
          await markReconnect(a);
          out.refused++;
        } else {
          out.failed++; // temporary (network, quota): tried again on the next run
        }
      }
    }
  }
  return out;
}

/** Valid tokens (refreshed when close to expiring). An expired authorization marks the account. */
export async function freshTokens(a: DirectAccount): Promise<{ account: DirectAccount; tokens: Tokens }> {
  const t = tokensOf(a);
  const p = providerForAccount(a);
  if (!t.expiresAt || t.expiresAt > Date.now() + (p?.refreshAheadMs ?? 120_000) || !p?.refresh) return { account: a, tokens: t };
  try {
    const n = await p.refresh(t);
    return { account: await updateTokens(a, n), tokens: n };
  } catch (e) {
    if (e instanceof NetworkError && e.reconnect) await markReconnect(a);
    throw e;
  }
}

export type PublishInput = {
  caption: string;
  title?: string;
  perPlatform?: PerPlatform;
  /** the stored export: r2://… or https://… */
  videoRef: string;
  /** a URL networks can download (signed) */
  mediaUrl: string;
  /** a URL for TikTok (must be on a verified domain) */
  pullUrl?: string;
  targets: { platform: string; accountId: string }[];
  scheduledFor?: string | null;
  tiktokPrivacy?: TikTokPrivacy;
  tiktok?: TikTokPostOptions;
  /** length of the export (TikTok checks it against the account's maximum) */
  durationSec?: number;
  youtubePrivacy?: YouTubePrivacy;
  youtubeMadeForKids?: boolean;
};

function media(input: PublishInput, platform: string): MediaSource {
  return {
    url: platform === "tiktok" && input.pullUrl ? input.pullUrl : input.mediaUrl,
    async open() {
      const r = await fetch(input.mediaUrl, { cache: "no-store" });
      const size = Number(r.headers.get("content-length"));
      if (!r.ok || !r.body || !(size > 0)) throw new NetworkError("O vídeo exportado não foi encontrado na nuvem. Exporte de novo.", 404, "media");
      return { body: r.body, size, type: r.headers.get("content-type") || "video/mp4" };
    },
  };
}

const newId = () => `np_${randomBytes(9).toString("base64url")}`;

/** What each network receives (its own text, else the shared one). */
function textsFor(input: Pick<PublishInput, "title" | "caption" | "perPlatform">, platform: string) {
  const own = input.perPlatform?.[platform];
  return { title: (own?.title || input.title || input.caption.split(/\r?\n/)[0] || "Clipo").slice(0, 100), caption: (own?.caption || input.caption).slice(0, 2200) };
}

async function sendTarget(uid: string, post: DirectPost, t: DirectTarget, input: PublishInput | null): Promise<TargetResult> {
  const p = providerForAccount({ id: t.accountId, platform: t.platform });
  const a = await getDirect(uid, t.accountId);
  if (!p || !a) return { state: "failed", error: "Conta desconectada. Conecte de novo em Conexões." };
  const { account, tokens } = await freshTokens(a);
  // later sends (scheduled, polling) sign the stored export again
  const src: PublishInput = input ?? { caption: post.caption, title: post.title, perPlatform: post.perPlatform, videoRef: post.videoRef, mediaUrl: await signedMediaUrl(uid, post.videoRef), targets: [], scheduledFor: post.scheduledFor };
  if (!input && t.platform === "tiktok") src.pullUrl = await pullUrl(uid, post.videoRef, process.env.SOCIAL_OAUTH_ORIGIN ?? "");
  const ctx: PublishContext = { account, tokens, media: media(src, t.platform), ...textsFor(src, t.platform), scheduledFor: post.scheduledFor, tiktokPrivacy: post.tiktokPrivacy, tiktok: post.tiktok, durationSec: post.durationSec, youtubePrivacy: post.youtubePrivacy, youtubeMadeForKids: post.youtubeMadeForKids };
  try {
    return await (t.pending && p.advance ? p.advance(ctx, t.pending) : p.publish(ctx));
  } catch (e) {
    // the network says the login is gone (expired, removed, password changed): ask the member to reconnect
    if (e instanceof NetworkError && e.reconnect) await markReconnect(account).catch(() => {});
    throw e;
  }
}

export type HubPost = { _id: string; status: string; provider: "zernio" | "official"; targets: { platform: string; accountId: string }[] };

/**
 * Publishes or schedules on every chosen account, each through its own provider.
 * The plan limit applies to the merged list (first connected accounts first).
 */
export async function publish(uid: string, input: PublishInput, opts: { maxAccounts?: number | null } = {}): Promise<HubPost[]> {
  const accounts = await listAccounts(uid);
  const ok = allowedIds(accounts, opts.maxAccounts ?? null);
  const allowed = accounts.filter((a) => ok.has(a.id));
  const mine = new Set(allowed.map((a) => a.id));
  if (input.targets.some((t) => !mine.has(t.accountId) && accounts.some((a) => a.id === t.accountId)))
    throw new NetworkError(`Seu plano permite publicar em ${contas(opts.maxAccounts ?? 0)} conectadas. Desconecte uma conta em Conexões ou faça upgrade em Planos.`, 402, "limit");
  const byId = new Map(accounts.map((a) => [a.id, a]));
  // the platform comes from the account itself, never from the request
  const targets = input.targets.filter((t) => mine.has(t.accountId)).map((t) => ({ platform: byId.get(t.accountId)!.platform, accountId: t.accountId }));
  if (!targets.length) throw new NetworkError("Escolha pelo menos uma conta conectada", 400, "no_target");
  const direct = targets.filter((t) => platformOfId(t.accountId));
  const viaZernio = targets.filter((t) => !platformOfId(t.accountId));
  // refused when the post is created (also scheduled ones), not only when it is sent at the time
  if (direct.some((t) => isSandboxId(t.accountId)) && input.tiktokPrivacy !== "SELF_ONLY")
    throw new NetworkError("No Sandbox do TikTok, os vídeos só podem ser publicados como “Somente eu”. Escolha essa opção e tente de novo.", 400, "privacy_level_option_mismatch");

  const when = input.scheduledFor ? new Date(input.scheduledFor) : null;
  // queue networks: the external scheduler must have confirmed it will call at that time
  const queueReady = when && direct.some((t) => providerForAccount({ id: t.accountId, platform: t.platform as DirectPlatform })?.scheduling === "queue") ? await scheduleQueued(when) : true;
  for (const t of direct) {
    const p = providerForAccount({ id: t.accountId, platform: t.platform as DirectPlatform })!;
    if (when && p.scheduling === "queue" && !queueReady)
      throw new NetworkError(
        `O agendamento automático no ${p.label} ainda não está ativo no Clipo. Publique agora ou agende pelo app do ${p.label}.`,
        400,
        "schedule_unavailable",
        "O agendador não confirmou o horário: SOCIAL_SCHEDULER_URL (Cloudflare Worker) ausente ou sem resposta, CRON_SECRET diferente do Worker, ou SOCIAL_SCHEDULER=0. Veja docs/agendador-cloudflare.md.",
      );
    if (when && p.maxScheduleDays && when.getTime() > Date.now() + p.maxScheduleDays * 86_400_000)
      throw new NetworkError(`O ${p.label} aceita agendar até ${p.maxScheduleDays} dias à frente.`, 400, "schedule_range");
  }

  const out: HubPost[] = [];
  if (viaZernio.length) {
    const post = await zernio.publish(uid, { ...input, videoUrl: input.mediaUrl, targets: viaZernio }, { maxAccounts: null });
    out.push({ _id: post._id, status: post.status, provider: "zernio", targets: viaZernio });
  }
  if (direct.length) {
    const post: DirectPost = {
      id: newId(),
      uid,
      title: (input.title || "").slice(0, 120),
      caption: input.caption.slice(0, 2200),
      perPlatform: input.perPlatform,
      videoRef: input.videoRef,
      scheduledFor: when ? when.toISOString() : null,
      tiktokPrivacy: input.tiktokPrivacy,
      tiktok: input.tiktok,
      durationSec: input.durationSec,
      youtubePrivacy: input.youtubePrivacy,
      youtubeMadeForKids: input.youtubeMadeForKids,
      createdAt: new Date().toISOString(),
      targets: direct.map((t) => ({ platform: t.platform as DirectPlatform, accountId: t.accountId, state: "queued" })),
    };
    for (const t of post.targets) {
      const p = providerForAccount({ id: t.accountId, platform: t.platform })!;
      // networks with native scheduling get the video now; the others wait for the cron at the time
      if (when && p.scheduling === "queue") continue;
      Object.assign(t, await sendTarget(uid, post, t, input).catch((e) => failed(e)));
    }
    // nothing accepted anywhere: report the error instead of creating an empty record
    if (!viaZernio.length && post.targets.every((t) => t.state === "failed")) {
      const e = post.targets[0].error ?? "As redes recusaram o vídeo.";
      throw new NetworkError(e, 502, "rejected");
    }
    await savePost(post);
    out.push({ _id: post.id, status: aggregate(post), provider: "official", targets: direct });
  }
  return out;
}

/** A temporary refusal the network made before doing anything is tried again later; anything else fails. */
function retryOrFail(e: unknown, t: DirectTarget, now: number): TargetResult & { attempts?: number; retryAt?: string } {
  const attempts = (t.attempts ?? 0) + 1;
  if (e instanceof NetworkError && RETRY_CODES.has(e.code) && attempts <= RETRY_WAIT_MIN.length) {
    const at = new Date(now + RETRY_WAIT_MIN[attempts - 1] * 60_000);
    console.error("[networks] envio adiado", e.code, e.detail ?? e.message);
    return { state: "queued", attempts, retryAt: at.toISOString(), error: `${e.message} Nova tentativa automática em ${RETRY_WAIT_MIN[attempts - 1]} minutos.` };
  }
  return { ...failed(e), attempts };
}

const failed = (e: unknown): TargetResult => {
  if (e instanceof NetworkError) {
    console.error("[networks] envio falhou", e.code, e.detail ?? e.message);
    return { state: "failed", error: e.message };
  }
  console.error("[networks] envio falhou", e);
  return { state: "failed", error: "Não foi possível enviar agora. Tente de novo." };
};

function aggregate(p: DirectPost) {
  const s = p.targets.map((t) => t.state);
  if (s.every((x) => x === "published")) return "published";
  if (s.every((x) => x === "failed")) return "failed";
  if (s.some((x) => x === "failed")) return "partial";
  if (s.every((x) => x === "scheduled" || x === "queued")) return "scheduled";
  return "processing";
}

/** Next steps of this member's pending official posts (due sends, processing checks). Bounded. */
export async function advance(uid: string, ids?: string[], now = Date.now()) {
  const posts = ids ? (await Promise.all(ids.map((id) => getPost(uid, id)))).filter((p): p is DirectPost => !!p) : await listDirectPosts(uid, 100);
  let work = 0;
  for (const post of posts) {
    let changed = false;
    for (const [i, t] of post.targets.entries()) {
      if (work >= 5) break;
      const due = t.state === "queued" && (!post.scheduledFor || Date.parse(post.scheduledFor) <= now) && (!t.retryAt || Date.parse(t.retryAt) <= now);
      const polling = t.state === "processing" && t.pending;
      if (!due && !polling) continue;
      // the cron and an open Agenda can both get here: one of them sends, the other skips
      if (!(await claim("net-lock", `${post.id}:${i}`, 5 * 60_000))) continue;
      // another run may have finished this target meanwhile
      const latest = (await getPost(uid, post.id))?.targets[i];
      if (latest && (latest.state !== t.state || latest.pending !== t.pending)) {
        Object.assign(t, latest);
        changed = true;
        await release("net-lock", `${post.id}:${i}`);
        continue;
      }
      work++;
      if (t.state === "queued" && !t.attempts && post.scheduledFor && now - Date.parse(post.scheduledFor) > LATE_MS) {
        // never published hours late without anyone knowing: the member decides again
        Object.assign(t, { state: "failed", error: "Não foi enviado no horário marcado porque o agendador do Clipo estava parado. Publique de novo ou agende outro horário." });
      } else Object.assign(t, { pending: undefined, retryAt: undefined }, await sendTarget(uid, post, t, null).catch((e) => retryOrFail(e, t, now)));
      changed = true;
      if (changed) await savePost(post);
      await release("net-lock", `${post.id}:${i}`);
    }
    if (changed) await savePost(post);
  }
}

function toSocialPost(p: DirectPost): SocialPost {
  const status = aggregate(p);
  return {
    id: p.id,
    title: p.title,
    content: p.caption,
    status,
    scheduledFor: p.scheduledFor,
    publishedAt: status === "published" ? p.createdAt : null,
    platforms: p.targets.map((t) => ({ platform: t.platform, status: t.state === "queued" ? "scheduled" : t.state, url: t.url ?? null, error: t.error ?? null })),
    thumbnail: null,
  };
}

export async function listPosts(uid: string, limit = 50): Promise<SocialPost[]> {
  // opportunistic progress: viewing the agenda also moves due/processing official posts forward
  await advance(uid).catch((e) => console.error("[networks] advance", e));
  const [viaZernio, direct] = await Promise.all([env.zernioKey ? zernio.listPosts(uid, limit) : Promise.resolve([] as SocialPost[]), listDirectPosts(uid, limit)]);
  return [...viaZernio, ...direct.map(toSocialPost)];
}

/** For the agenda: the official posts are listed even when Zernio does not answer (partial = Zernio part missing). */
export async function listPostsDetailed(uid: string, limit = 50): Promise<{ posts: SocialPost[]; partial: boolean }> {
  await advance(uid).catch((e) => console.error("[networks] advance", e));
  let partial = false;
  const [viaZernio, direct] = await Promise.all([
    env.zernioKey
      ? zernio.listPosts(uid, limit).catch((e: unknown) => {
          console.error("[social] posts do Zernio indisponíveis", e instanceof zernio.ZernioError ? `${e.code} ${e.detail ?? ""}` : String(e));
          partial = true;
          return [] as SocialPost[];
        })
      : Promise.resolve([] as SocialPost[]),
    listDirectPosts(uid, limit),
  ]);
  return { posts: [...viaZernio, ...direct.map(toSocialPost)], partial };
}

export async function deletePost(uid: string, id: string) {
  if (!id.startsWith("np_")) return zernio.deletePost(uid, id);
  const post = await getPost(uid, id);
  if (!post) throw new NetworkError("Post não encontrado", 404, "not_found");
  const sent = post.targets.filter((t) => t.remoteId && t.state !== "failed");
  if (sent.some((t) => t.platform === "youtube" && t.state === "scheduled"))
    throw new NetworkError("O vídeo já está no YouTube como agendado. Para cancelar, exclua-o ou deixe-o privado no YouTube Studio.", 409, "manual_cancel");
  if (sent.length) throw new NetworkError("Este post já foi enviado à rede. Para removê-lo, exclua-o no app da rede.", 409, "manual_cancel");
  await removePost(post);
}

// ---------------------------------------------------------------- agenda records

/** Records the member removed from the Agenda that stay on the network (a partial post: one network published). */
const HIDDEN = (uid: string) => `agenda-hidden:${uid}`;

export async function hiddenAgendaIds(uid: string): Promise<Set<string>> {
  return new Set((await db.list<{ id: string }>(HIDDEN(uid), 1000)).map((x) => x.id));
}

export type AgendaRemoval = "canceled" | "deleted" | "hidden";

/**
 * Removes one of the member's own Agenda records. Never deletes the video, the project or anything already
 * on a network:
 *  - scheduled and not sent yet → canceled (it will not be published);
 *  - failed on every network → the record is deleted (nothing was published);
 *  - partial (published somewhere, failed elsewhere) → hidden from the Agenda; the published post stays;
 *  - published, processing, or already handed to a network (YouTube scheduled) → refused.
 * Ids are looked up only among this member's records: someone else's id is "not found".
 */
export async function removeFromAgenda(uid: string, id: string): Promise<AgendaRemoval> {
  if (id.startsWith("np_")) {
    const post = await getPost(uid, id);
    if (!post) throw new NetworkError("Post não encontrado", 404, "not_found");
    const states = post.targets.map((t) => t.state);
    const sent = post.targets.filter((t) => t.remoteId && t.state !== "failed");
    if (!sent.length) {
      // processing without a remote id is a send in flight: wait for its result
      if (states.some((x) => x === "processing")) throw new NetworkError("O envio está em andamento. Aguarde o resultado para excluir.", 409, "in_progress");
      await removePost(post);
      return states.every((x) => x === "failed") ? "deleted" : "canceled";
    }
    if (sent.some((t) => t.platform === "youtube" && t.state === "scheduled"))
      throw new NetworkError("O vídeo já está no YouTube como agendado. Para cancelar, exclua-o ou deixe-o privado no YouTube Studio.", 409, "manual_cancel");
    if (states.some((x) => x === "failed") && !states.some((x) => x === "processing" || x === "queued")) return hide(uid, id);
    throw new NetworkError("Este post já foi enviado à rede. Para removê-lo, exclua-o no app da rede.", 409, "manual_cancel");
  }
  // partner integration (Zernio): only this member's profile is listed
  const p = env.zernioKey ? (await zernio.listPosts(uid, 100)).find((x) => x.id === id) : undefined;
  if (!p) {
    const known = await db.get(`posts:${uid}`, id);
    if (!known) throw new NetworkError("Post não encontrado", 404, "not_found");
    // a record Clipo kept but the network list no longer has: just forget it
    return "deleted";
  }
  const states: PublishStatus[] = (p.platforms.length ? p.platforms : [{ status: p.status }]).map((x) => normalizeStatus(x.status || p.status, p.scheduledFor));
  if (states.every((x) => x === "scheduled")) {
    await zernio.deletePost(uid, id);
    return "canceled";
  }
  if (states.some((x) => x === "processing")) throw new NetworkError("O envio está em andamento. Aguarde o resultado para excluir.", 409, "in_progress");
  // failed (all or some): nothing is deleted at the partner, so a published network post can never be touched
  if (states.some((x) => x === "failed")) return hide(uid, id);
  throw new NetworkError("Este post já foi publicado. Para removê-lo, exclua-o no app da rede.", 409, "manual_cancel");
}

async function hide(uid: string, id: string): Promise<AgendaRemoval> {
  await db.put(HIDDEN(uid), id, { id, at: new Date().toISOString() });
  return "hidden";
}

/** The member's fully failed records dated before the cutoff (0 days = every failure), removed one by one. */
export async function clearFailed(uid: string, olderThanDays: number) {
  const cutoff = Date.now() - Math.max(0, olderThanDays) * 86_400_000;
  const hidden = await hiddenAgendaIds(uid);
  const { posts } = await listPostsDetailed(uid, 100);
  const ids: string[] = [];
  let kept = 0;
  for (const p of posts) {
    if (hidden.has(p.id)) continue;
    const states = (p.platforms.length ? p.platforms : [{ status: p.status }]).map((x) => normalizeStatus(x.status || p.status, p.scheduledFor));
    if (!states.length || !states.every((x) => x === "failed")) continue;
    const at = Date.parse(p.scheduledFor ?? p.publishedAt ?? "");
    if (olderThanDays > 0 && !(at < cutoff)) continue;
    try {
      await removeFromAgenda(uid, p.id);
      await db.del(`posts:${uid}`, p.id);
      ids.push(p.id);
    } catch {
      kept++;
    }
  }
  return { removed: ids.length, kept, ids };
}

/**
 * The latest TikTok creator info of one of the member's own accounts (official integration or partner),
 * read when the publish screen opens. Someone else's account id is refused as not found.
 */
export async function tiktokCreator(uid: string, accountId: string): Promise<TikTokCreator> {
  if (platformOfId(accountId)) {
    const a = await getDirect(uid, accountId);
    if (!a || a.platform !== "tiktok") throw new NetworkError("Conta do TikTok não encontrada. Conecte de novo em Conexões.", 404, "not_found");
    const { account, tokens } = await freshTokens(a);
    const info = await tiktokDirectCreator(tokens.access, account.id, account.name || account.username);
    // TikTok's creator info lists every option even for the Sandbox app, which only posts as SELF_ONLY
    return a.sandbox || isSandboxId(a.id) ? { ...info, privacyOptions: ["SELF_ONLY"], sandbox: true } : info;
  }
  const own = (await zernioAccounts(uid)).accounts.find((x) => x.id === accountId && x.platform === "tiktok");
  if (!own) throw new NetworkError("Conta do TikTok não encontrada. Conecte de novo em Conexões.", 404, "not_found");
  return zernio.tiktokCreatorInfo(accountId, own.name || own.username);
}
