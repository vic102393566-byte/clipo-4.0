// TikTok Content Sharing Guidelines (developers.tiktok.com/doc/content-sharing-guidelines, updated 30/11/2026):
// the rules the Direct Post screen must follow, shared by the publish screen and the server.
//  - the latest creator info is read when the screen opens; the account's nickname is shown;
//  - posting stops when the creator cannot post now; the video must fit max_video_post_duration_sec;
//  - privacy comes from the account's own options, chosen by hand, no default;
//  - Comment / Duet / Stitch are turned on by hand (none on by default) and greyed out when the account disables them;
//  - commercial content disclosure: off by default; "Your brand" and/or "Branded content"; at least one when on;
//    branded content cannot be "only me"; the consent text names the Branded Content Policy when it applies.

export const TIKTOK_PRIVACY_LABELS: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Todo mundo",
  MUTUAL_FOLLOW_FRIENDS: "Amigos",
  FOLLOWER_OF_CREATOR: "Seguidores",
  SELF_ONLY: "Só eu",
};

export const MUSIC_USAGE_URL = "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";
export const BRANDED_CONTENT_POLICY_URL = "https://www.tiktok.com/legal/page/global/bc-policy/en";

/** What TikTok says about one creator account right now (normalized from the official API or the partner). */
export type TikTokCreator = {
  accountId: string;
  nickname: string;
  avatar: string | null;
  privacyOptions: string[];
  /** false = turned off in the TikTok app: the box is greyed out */
  comment: boolean;
  duet: boolean;
  stitch: boolean;
  maxDurationSec: number | null;
  canPost: boolean;
  reason?: string;
  /** TikTok Sandbox test account: only "Somente eu" (SELF_ONLY) is offered */
  sandbox?: boolean;
};

/** The creator's choices on the screen. */
export type TikTokChoices = {
  privacy: string;
  comment: boolean;
  duet: boolean;
  stitch: boolean;
  /** the "commercial content" switch */
  disclose: boolean;
  yourBrand: boolean;
  branded: boolean;
};

export const NO_TIKTOK_CHOICES: TikTokChoices = { privacy: "", comment: false, duet: false, stitch: false, disclose: false, yourBrand: false, branded: false };

/** What reaches the server and the networks (the disclosure switch folded into the two flags). */
export type TikTokPostOptions = { comment: boolean; duet: boolean; stitch: boolean; yourBrand: boolean; branded: boolean };

export function postOptions(c: TikTokChoices): TikTokPostOptions {
  return { comment: c.comment, duet: c.duet, stitch: c.stitch, yourBrand: c.disclose && c.yourBrand, branded: c.disclose && c.branded };
}

/** Several TikTok accounts at once: only what all of them allow. */
export function combineCreators(list: TikTokCreator[]): TikTokCreator | null {
  if (!list.length) return null;
  const [first, ...rest] = list;
  return rest.reduce<TikTokCreator>(
    (a, b) => ({
      accountId: `${a.accountId},${b.accountId}`,
      nickname: `${a.nickname}, ${b.nickname}`,
      avatar: a.avatar,
      privacyOptions: a.privacyOptions.filter((p) => b.privacyOptions.includes(p)),
      comment: a.comment && b.comment,
      duet: a.duet && b.duet,
      stitch: a.stitch && b.stitch,
      maxDurationSec: a.maxDurationSec && b.maxDurationSec ? Math.min(a.maxDurationSec, b.maxDurationSec) : (a.maxDurationSec ?? b.maxDurationSec),
      canPost: a.canPost && b.canPost,
      reason: a.reason ?? b.reason,
      ...(a.sandbox || b.sandbox ? { sandbox: true } : {}),
    }),
    first,
  );
}

const mmss = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${Math.round(s % 60)} s` : ""}` : `${Math.round(s)} s`);

/** Why this post cannot go to TikTok as chosen (null = it can). Without creator info, only the choices are checked. */
export function tiktokProblem(c: TikTokChoices | TikTokPostOptions & { privacy: string; disclose?: boolean }, durationSec?: number | null, info?: TikTokCreator | null): string | null {
  if (info && !info.canPost) return info.reason ?? "O TikTok não permite novas publicações desta conta agora. Tente de novo mais tarde.";
  if (info?.maxDurationSec && durationSec && durationSec > info.maxDurationSec + 0.5)
    return `O TikTok aceita vídeos de até ${mmss(info.maxDurationSec)} nesta conta; este corte tem ${mmss(durationSec)}. Encurte o corte para publicar no TikTok.`;
  if (!c.privacy) return "Escolha quem pode ver o vídeo no TikTok.";
  if (info && !info.privacyOptions.includes(c.privacy)) return "Essa opção de privacidade não está disponível para esta conta do TikTok. Escolha outra.";
  if (info && ((c.comment && !info.comment) || (c.duet && !info.duet) || (c.stitch && !info.stitch))) return "Uma interação escolhida está desativada nas configurações da sua conta do TikTok.";
  const disclose = "disclose" in c && c.disclose !== undefined ? c.disclose : c.yourBrand || c.branded;
  if (disclose && !c.yourBrand && !c.branded) return "Você precisa indicar se o conteúdo promove você, um terceiro ou ambos.";
  if (disclose && c.branded && c.privacy === "SELF_ONLY") return "A visibilidade de conteúdo de marca não pode ser privada. Escolha outra opção de privacidade.";
  return null;
}

/** The label TikTok puts on the video (null = none). */
export function tiktokLabel(o: { yourBrand: boolean; branded: boolean }): string | null {
  if (o.branded) return "Parceria paga";
  if (o.yourBrand) return "Conteúdo promocional";
  return null;
}

/** The partner's name for the disclosure (Zernio: commercialContentType + the "both" flags). */
export function commercialContent(o: { yourBrand: boolean; branded: boolean }) {
  if (o.branded && o.yourBrand) return { commercialContentType: "brand_content" as const, brandPartnerPromote: true, isBrandOrganicPost: true };
  if (o.branded) return { commercialContentType: "brand_content" as const };
  if (o.yourBrand) return { commercialContentType: "brand_organic" as const };
  return { commercialContentType: "none" as const };
}

/** Reads the server body (old clients send nothing: every interaction off, no disclosure). */
export function readPostOptions(v: unknown): TikTokPostOptions | "invalid" {
  if (v === undefined || v === null) return { comment: false, duet: false, stitch: false, yourBrand: false, branded: false };
  if (typeof v !== "object") return "invalid";
  const o = v as Record<string, unknown>;
  const keys = ["comment", "duet", "stitch", "yourBrand", "branded"] as const;
  if (keys.some((k) => o[k] !== undefined && typeof o[k] !== "boolean")) return "invalid";
  return { comment: o.comment === true, duet: o.duet === true, stitch: o.stitch === true, yourBrand: o.yourBrand === true, branded: o.branded === true };
}
