// Real state of each network integration during the Beta, shown on the Conexões page and enforced by
// /api/social/connect (a network that cannot work is never offered). Update it when an approval arrives.
//
//   tested       publication tested end to end
//   beta         tested by the administrator; commercial approval / external validation pending
//   review       waiting for the network to approve Clipo's official app (only administrators connect)
//   untested     official integration configured in this deployment, not yet validated with a real post
//   soon         no working integration in this version (the aggregator's free tier is exhausted)
//   unavailable  the network has no public publishing API

export type NetworkStage = "tested" | "beta" | "review" | "untested" | "soon" | "unavailable";

export type NetworkStatus = { stage: NetworkStage; label: string; note: string; connectable: boolean };

export const NETWORK_ORDER = ["youtube", "instagram", "facebook", "tiktok", "linkedin", "twitter", "threads", "pinterest", "kwai"] as const;

export const STAGE_LABEL: Record<NetworkStage, string> = {
  tested: "Publicação testada",
  beta: "Beta",
  review: "Aguardando aprovação",
  untested: "Em validação",
  soon: "Em breve",
  unavailable: "Indisponível",
};

/**
 * @param direct the official integration of this network is configured in this deployment
 * @param admin  the member is an administrator (tests integrations still under review)
 */
export function networkStatus(platform: string, ctx: { direct: boolean; admin: boolean }): NetworkStatus {
  const s = (stage: NetworkStage, note: string, connectable: boolean): NetworkStatus => ({ stage, label: STAGE_LABEL[stage], note, connectable });
  switch (platform) {
    case "youtube":
      return s("tested", "Publicação e agendamento testados.", true);
    case "instagram":
    case "facebook":
      return s("beta", "Publicação testada pelo administrador. Aprovação comercial da Meta e validação com usuários externos pendentes: até lá, só contas cadastradas como testadoras no app do Clipo na Meta conseguem conectar.", true);
    case "tiktok":
      // the official app is not audited yet: only accounts added as testers can authorize it
      return s("review", "Aguardando a aprovação do TikTok. Enquanto isso, exporte o corte e publique pelo app do TikTok.", ctx.admin || !ctx.direct);
    case "linkedin":
      return ctx.direct
        ? s("untested", "Integração oficial configurada, ainda sem publicação real testada.", true)
        : s("soon", "Em breve. Por enquanto, exporte o corte e publique pelo LinkedIn.", false);
    case "threads":
    case "pinterest":
      // official integrations built; the network must approve Clipo's app (Meta App Review / Pinterest Standard
      // access) before members outside the app's testers can authorize it
      return ctx.direct
        ? s("review", `Aguardando a aprovação do ${platform === "threads" ? "Threads" : "Pinterest"}. Enquanto isso, exporte o corte e publique pelo app da rede.`, ctx.admin)
        : s("soon", "Em breve. Por enquanto, exporte o corte e publique pelo app da rede.", false);
    case "twitter":
      return s("soon", "Em breve. Por enquanto, exporte o corte e publique pelo app da rede.", false);
    case "kwai":
      return s("unavailable", "O Kwai não tem API pública de publicação. Exporte o corte e publique pelo app do Kwai.", false);
    default:
      return s("unavailable", "Rede não suportada.", false);
  }
}
