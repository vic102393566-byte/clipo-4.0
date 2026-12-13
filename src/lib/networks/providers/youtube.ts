import "server-only";
import { db } from "../../db";
import { cred } from "../credentials";
import { failure, NetworkError, type Identity, type NetworkProvider, type PublishContext, type TargetResult, type Tokens } from "../types";

// YouTube Data API v3, official (developers.google.com/youtube/v3).
//  - OAuth 2.0 web server flow, access_type=offline + prompt=consent (refresh token).
//  - Scopes: youtube.upload (send videos) + youtube.readonly (channel name/avatar).
//  - Upload: resumable protocol; YouTube does not download by URL, so the server streams the export.
//  - Schedule: native — privacyStatus "private" + status.publishAt (YouTube publishes at that time).
//  - Quota: videos.insert has its own bucket, 100 uploads/day per Google Cloud project by default
//    (more only after the YouTube API compliance audit). Clipo counts them to fail clearly.

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/youtube/v3";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";
export const YOUTUBE_SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];

const clientId = () => cred("YOUTUBE_CLIENT_ID", "NEXT_PUBLIC_GOOGLE_CLIENT_ID");
const clientSecret = () => cred("YOUTUBE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET");
export const dailyUploadCap = () => Math.max(1, Number(process.env.YOUTUBE_DAILY_UPLOADS || 100));

async function token(params: Record<string, string>): Promise<Tokens & { scope?: string }> {
  const r = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }), cache: "no-store" });
  if (!r.ok) {
    const e = await failure(r, "YouTube");
    // invalid_grant = revoked, expired (Testing apps: 7 days) or replaced refresh token
    if (r.status === 400 || r.status === 401) throw new NetworkError("A autorização do YouTube expirou ou foi revogada. Reconecte o canal em Conexões.", 401, "reconnect", e.detail, true);
    throw e;
  }
  const j = (await r.json()) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000, scope: j.scope };
}

/** Uploads counted per UTC day for the whole project (all members share the quota). */
const today = () => new Date().toISOString().slice(0, 10);
export async function uploadsToday() {
  return (await db.get<{ n: number }>("yt-quota", today()))?.n ?? 0;
}
async function countUpload() {
  await db.put("yt-quota", today(), { n: (await uploadsToday()) + 1 });
}

export const youtube: NetworkProvider = {
  platform: "youtube",
  label: "YouTube",
  scheduling: "native",
  configured: () => Boolean(clientId() && clientSecret()),

  authorizeUrl({ state, redirectUri }) {
    const q = new URLSearchParams({
      client_id: clientId(),
      redirect_uri: redirectUri,
      response_type: "code",
      scope: YOUTUBE_SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
    });
    return `${AUTH}?${q}`;
  },

  async exchange({ code, redirectUri }) {
    const t = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    if (!t.scope?.includes("youtube.upload")) throw new NetworkError("Para publicar, autorize o envio de vídeos ao YouTube (marque todas as permissões).", 400, "scope");
    if (!t.refresh) throw new NetworkError("O Google não liberou o acesso contínuo. Tente conectar de novo.", 400, "no_refresh");
    return t;
  },

  async identities(t) {
    const r = await fetch(`${API}/channels?part=snippet,statistics&mine=true`, { headers: { authorization: `Bearer ${t.access}` }, cache: "no-store" });
    if (!r.ok) throw await failure(r, "YouTube");
    const j = (await r.json()) as { items?: { id: string; snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } }; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } }[] };
    if (!j.items?.length) throw new NetworkError("Esta conta Google não tem um canal do YouTube. Crie o canal no YouTube e conecte de novo.", 400, "no_channel");
    return j.items.map<Identity>((c) => ({
      externalId: c.id,
      username: (c.snippet?.customUrl ?? "").replace(/^@/, ""),
      name: c.snippet?.title ?? "YouTube",
      avatar: c.snippet?.thumbnails?.default?.url ?? null,
      followers: c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount ?? NaN) || null,
    }));
  },

  async refresh(t) {
    if (!t.refresh) throw new NetworkError("Reconecte o canal do YouTube em Conexões.", 401, "reconnect", undefined, true);
    const n = await token({ grant_type: "refresh_token", refresh_token: t.refresh });
    return { ...t, access: n.access, expiresAt: n.expiresAt, refresh: n.refresh ?? t.refresh };
  },

  async revoke(t) {
    await fetch(`${REVOKE}?token=${encodeURIComponent(t.refresh ?? t.access)}`, { method: "POST", cache: "no-store" }).catch(() => null);
  },

  async publish(ctx: PublishContext): Promise<TargetResult> {
    if ((await uploadsToday()) >= dailyUploadCap())
      throw new NetworkError("O limite diário de envios ao YouTube do Clipo foi atingido. O envio fica disponível de novo amanhã.", 429, "quota", `uploads hoje: ${await uploadsToday()}/${dailyUploadCap()}`);
    const file = await ctx.media.open();
    const when = ctx.scheduledFor ? new Date(ctx.scheduledFor) : null;
    const future = when && when.getTime() > Date.now() + 60_000;
    const metadata = {
      snippet: { title: (ctx.title || "Clipo").slice(0, 100), description: ctx.caption.slice(0, 5000), categoryId: "22" },
      // the creator's choices (YouTube RMF + "made for kids"/COPPA). Scheduling = private until publishAt, then public
      // (the route only schedules public videos). Records from before these choices existed keep their old behaviour.
      status: future
        ? { privacyStatus: "private", publishAt: when!.toISOString(), selfDeclaredMadeForKids: ctx.youtubeMadeForKids ?? false }
        : { privacyStatus: ctx.youtubePrivacy ?? "public", selfDeclaredMadeForKids: ctx.youtubeMadeForKids ?? false },
    };
    const init = await fetch(`${UPLOAD}?uploadType=resumable&part=snippet,status`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${ctx.tokens.access}`,
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-length": String(file.size),
        "x-upload-content-type": file.type || "video/mp4",
      },
      body: JSON.stringify(metadata),
      cache: "no-store",
    });
    if (!init.ok) {
      await file.body.cancel().catch(() => {});
      throw await failure(init, "YouTube");
    }
    const session = init.headers.get("location");
    if (!session?.startsWith("https://")) throw new NetworkError("O YouTube não abriu o envio. Tente de novo.", 502, "upstream");
    const put = await fetch(session, {
      method: "PUT",
      headers: { authorization: `Bearer ${ctx.tokens.access}`, "content-length": String(file.size), "content-type": file.type || "video/mp4" },
      body: file.body,
      // streaming request body (Node fetch)
      ...({ duplex: "half" } as object),
      cache: "no-store",
    });
    if (!put.ok) throw await failure(put, "YouTube");
    await countUpload();
    const v = (await put.json()) as { id: string; status?: { uploadStatus?: string; rejectionReason?: string; failureReason?: string } };
    if (v.status?.uploadStatus === "rejected" || v.status?.uploadStatus === "failed")
      return { state: "failed", remoteId: v.id, error: `O YouTube recusou o vídeo (${v.status.rejectionReason ?? v.status.failureReason ?? "motivo não informado"}).` };
    return { state: future ? "scheduled" : "published", remoteId: v.id, url: `https://youtu.be/${v.id}` };
  },
};
