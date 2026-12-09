// Plans are shared by the server (limits) and the client (pricing pages).

export type PlanId = "criador" | "pro" | "agencia";

export type Plan = {
  id: PlanId;
  name: string;
  price: number;
  hours: number;
  /** Social accounts that can be connected (enforced on the server) for new subscribers. */
  accounts: number;
  /** Accounts promised to members who subscribed before the current terms (kept for them). */
  legacyAccounts: number;
  /** Highest export resolution, as sold (the editor enforces it through PLAN_MAX_QUALITY). */
  resolution: string;
  pitch: string;
  highlight?: boolean;
  checkout: string;
  cta: string;
  features: string[];
};

// Benefits every plan really has today (see the editor, the export and the integrations).
const COMMON = [
  "Áudio de alta qualidade (AAC 192 kbps, 48 kHz)",
  "Cortes inteligentes com nota da IA",
  "Legendas automáticas com 60 estilos",
  "Edição inteligente: enquadramento, receitas e o estilo do seu vídeo de referência",
  "Publicação e agendamento nas redes conectadas",
  "Armazenamento na nuvem e importação por link",
  "Exportação sem marca d'água",
];

export const PLANS: Plan[] = [
  {
    id: "criador",
    name: "Criador",
    price: 47,
    hours: 10,
    accounts: 1,
    legacyAccounts: 2,
    resolution: "Full HD 1080p",
    pitch: "Para quem posta todo dia",
    checkout: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_URL ?? "",
    cta: "ASSINAR CRIADOR",
    features: ["10 horas de vídeo por mês", "1 conta conectada", "Exportação até Full HD 1080p", ...COMMON],
  },
  {
    id: "pro",
    name: "Pro",
    price: 97,
    hours: 30,
    accounts: 3,
    legacyAccounts: 5,
    resolution: "2K 1440p",
    pitch: "Para crescer em várias redes",
    highlight: true,
    checkout: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_PRO ?? "",
    cta: "ASSINAR PRO",
    features: ["30 horas de vídeo por mês", "Até 3 contas conectadas", "Exportação até 2K 1440p", ...COMMON],
  },
  {
    id: "agencia",
    name: "Agência",
    price: 197,
    hours: 100,
    accounts: 10,
    legacyAccounts: 15,
    resolution: "Ultra HD 4K",
    pitch: "Para social medias e agências",
    checkout: process.env.NEXT_PUBLIC_CAKTO_CHECKOUT_AGENCIA ?? "",
    cta: "ASSINAR AGÊNCIA",
    features: ["100 horas de vídeo por mês", "Até 10 contas conectadas (várias marcas)", "Exportação até Ultra HD 4K", ...COMMON],
  },
];

/** Shown next to the plans: resolution is a ceiling, not a promise. */
export const QUALITY_DISCLAIMER =
  "A qualidade final depende do vídeo original, da capacidade do seu aparelho e dos limites de cada rede social. A resolução indicada é o máximo de exportação: um vídeo gravado em resolução menor pode ser exportado ampliado, mas não ganha detalhe de 4K nativo.";

export const planById = (id: PlanId) => PLANS.find((p) => p.id === id) ?? PLANS[0];

/** Maps the product/offer name sent by Cakto to a plan. */
export function planFromName(name?: string | null): PlanId {
  const n = (name ?? "").toLowerCase();
  if (/ag[eê]ncia/.test(n)) return "agencia";
  if (/\bpro\b/.test(n)) return "pro";
  return "criador";
}

// ---------------------------------------------------------------- current terms
// The account limits above apply to whoever subscribes from this version on.
// Each member carries the terms of their subscription (planTerms): a purchase
// made under the current terms is marked "current"; a member who was already
// paying before (no mark yet, but an active subscription in the history) is
// "legacy" and keeps the accounts they bought (legacyAccounts), also when
// changing plans, while the subscription is not ended (canceled, refunded,
// chargeback). Coming back after that is a new purchase, on the current terms.
// Nothing is ever disconnected: accounts above the limit only stop publishing.

export type PlanTerms = "legacy" | "current";
type TermsMember = { status: string; planTerms?: PlanTerms; history?: { status: string }[] };
const ENDED = new Set(["canceled", "refunded", "chargeback"]);
const PAID = new Set(["active", "past_due"]);

/** Terms to store when a member moves to `status` (called on every status change). */
export function termsAfter(prev: TermsMember | null | undefined, status: string): PlanTerms | undefined {
  if (ENDED.has(status)) return "current";
  if (prev?.planTerms) return prev.planTerms;
  if (prev && (prev.history ?? []).some((e) => PAID.has(e.status))) return "legacy";
  return PAID.has(status) ? "current" : undefined;
}

/** True for a paying member whose subscription started before the current terms and never ended since. */
export function keepsLegacyTerms(m: TermsMember | null | undefined): boolean {
  if (!m || !PAID.has(m.status)) return false;
  if (m.planTerms) return m.planTerms === "legacy";
  return (m.history ?? []).some((e) => PAID.has(e.status));
}

/** Accounts this member may connect on this plan. */
export function accountsFor(plan: PlanId, m: TermsMember | null | undefined) {
  const p = planById(plan);
  return keepsLegacyTerms(m) ? p.legacyAccounts : p.accounts;
}

/** "1 conta", "3 contas". */
export const contas = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
