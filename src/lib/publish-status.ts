// Publication states shared by the server (Zernio responses) and the screens.
// One vocabulary: agendado → processando → publicado | falha.

export type PublishStatus = "scheduled" | "processing" | "published" | "failed" | "partial" | "canceled";

export type PlatformResult = { platform: string; status: PublishStatus; url: string | null; error: string | null };

export const PUBLISH_LABEL: Record<PublishStatus, string> = {
  scheduled: "agendado",
  processing: "processando",
  published: "publicado",
  failed: "falha",
  partial: "parcial",
  canceled: "cancelado",
};

/** Maps any status word the publishing API uses to one of Clipo's states. */
export function normalizeStatus(raw: unknown, scheduledFor?: string | null, now = Date.now()): PublishStatus {
  const s = String(raw ?? "")
    .toLowerCase()
    .trim();
  if (["published", "posted", "success", "succeeded", "completed", "complete", "live", "done"].includes(s)) return "published";
  if (["failed", "error", "errored", "rejected"].includes(s)) return "failed";
  if (["partial", "partially_published", "partial_success"].includes(s)) return "partial";
  if (["cancelled", "canceled", "deleted"].includes(s)) return "canceled";
  if (["publishing", "processing", "pending", "in_progress", "queued", "uploading", "sending"].includes(s)) return "processing";
  if (s === "scheduled" || s === "draft" || s === "") {
    // a "scheduled" post whose time has passed is being handled by the network right now
    const at = scheduledFor ? Date.parse(scheduledFor) : NaN;
    if (Number.isFinite(at) && at < now - 60_000) return "processing";
    return "scheduled";
  }
  return "processing";
}

/** One status for the whole post from the per-network results. */
export function aggregateStatus(results: { status: PublishStatus }[], fallback: PublishStatus): PublishStatus {
  if (!results.length) return fallback;
  const st = results.map((r) => r.status);
  if (st.every((s) => s === "published")) return "published";
  if (st.every((s) => s === "failed")) return "failed";
  if (st.every((s) => s === "canceled")) return "canceled";
  if (st.some((s) => s === "failed") && st.some((s) => s === "published")) return "partial";
  if (st.some((s) => s === "processing")) return "processing";
  if (st.some((s) => s === "failed")) return "failed";
  if (st.every((s) => s === "scheduled")) return "scheduled";
  return fallback;
}

const NET: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram", youtube: "YouTube", facebook: "Facebook", linkedin: "LinkedIn", twitter: "X", threads: "Threads", pinterest: "Pinterest" };
export const networkName = (p: string) => NET[p] ?? p;

/**
 * Turns the raw error of a network into a message a creator understands, with
 * what to do next. Unknown errors keep the original text (never hidden).
 */
export function friendlyError(raw: unknown, platform = ""): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const net = networkName(platform) || "A rede";
  if (text.startsWith(`${net}:`)) return text; // already translated (server → screen)
  const t = text.toLowerCase();
  const rules: [RegExp, string][] = [
    [/unaudited|can only post to private|private account|privacy_level|privacy level/, `${net}: sua conta ou o app de publicação só permite posts privados/restritos. Verifique se a conta é pública e escolha um nível de privacidade permitido.`],
    [/token.*(expired|invalid|revoked)|(expired|invalid|revoked).*token|reauth|re-auth|reconnect|unauthori[sz]ed|access_token|oauth|401/, `${net}: a autorização expirou ou foi revogada. Reconecte a conta em Conexões e tente de novo.`],
    [/scope|permission|not authorized to publish|insufficient/, `${net}: a conta está conectada, mas sem permissão para publicar. Reconecte autorizando a publicação de vídeos.`],
    [/spam|too many|rate.?limit|daily limit|quota|429/, `${net}: limite de publicações atingido por enquanto. Tente mais tarde ou reagende.`],
    [/duration|too (long|short)|length/, `${net}: a duração do vídeo não é aceita por esta rede.`],
    [/(file|video).*(size|large|big)|size.*(limit|exceed)/, `${net}: o arquivo ficou grande demais para esta rede. Exporte em 720p e tente de novo.`],
    [/format|codec|unsupported|resolution|aspect/, `${net}: o formato do vídeo não foi aceito. Exporte de novo em MP4 (9:16) e tente outra vez.`],
    [/download|fetch|media url|unreachable|could not access|404/, `${net}: a rede não conseguiu baixar o vídeo da sua nuvem. Exporte de novo e reagende.`],
    [/duplicate|already (posted|published)/, `${net}: este vídeo já foi publicado nesta conta.`],
  ];
  for (const [re, msg] of rules) if (re.test(t)) return `${msg} (detalhe: ${text.slice(0, 160)})`;
  return `${net}: ${text.slice(0, 220)}`;
}
