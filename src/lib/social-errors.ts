// What kind of problem a social error is, so the creator (and the owner) know who can fix it:
//  - plano: the member's Clipo plan (account limit) — the member can upgrade or disconnect
//  - autorizacao: the network refused or the authorization expired — the member reconnects
//  - configuracao: Clipo's own setup (credentials, approvals, verified domain) — the owner fixes it
//  - capacidade: a quota or volume limit of a network or of Clipo's integration — wait and retry
//  - cobranca: billing of Clipo's integration provider (never the member's payment)
//  - rede: anything else from the network (temporary)

export type SocialErrorKind = "plano" | "autorizacao" | "configuracao" | "capacidade" | "cobranca" | "rede";

const AUTH = new Set(["reconnect", "forbidden", "scope", "not_professional", "no_page", "access_token_invalid", "scope_not_authorized", "no_token"]);
const CONFIG = new Set(["not_configured", "app_credentials", "redirect_mismatch", "provider_auth", "no_key", "url_ownership_unverified", "unaudited_client_can_only_post_to_private_accounts", "privacy_level_option_mismatch"]);
const CAPACITY = new Set(["rate_limited", "quota", "spam_risk_too_many_posts", "reached_active_user_cap", "spam_risk_user_banned_from_posting"]);

export function socialErrorKind(code: string | undefined, detail?: string): SocialErrorKind {
  if (!code) return "rede";
  if (code === "limit") return "plano";
  if (code === "provider_capacity") return /payment|card|billing|workspace_billing_required|PAYMENT_REQUIRED|free_tier_exceeded|profile_over_limit/i.test(detail ?? "") ? "cobranca" : "capacidade";
  if (AUTH.has(code)) return "autorizacao";
  if (CONFIG.has(code)) return "configuracao";
  if (CAPACITY.has(code)) return "capacidade";
  return "rede";
}

/** Title of the message shown to the creator for each kind. */
export const KIND_TITLE: Record<SocialErrorKind, string> = {
  plano: "Limite de contas do seu plano",
  autorizacao: "A rede pediu nova autorização",
  configuracao: "Integração ainda não configurada no Clipo",
  capacidade: "Limite temporário de envios ou conexões",
  cobranca: "Vagas da integração parceira do Clipo esgotadas (não é o seu plano)",
  rede: "Não foi possível conectar",
};
