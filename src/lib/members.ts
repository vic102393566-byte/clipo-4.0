import "server-only";
import { isAdminEmail } from "./admin-emails";
import { db } from "./db";
import { env } from "./env";
import { termsAfter, type PlanTerms } from "./plans";

export type MemberStatus = "active" | "past_due" | "canceled" | "refunded" | "chargeback" | "trial";

export type MemberEvent = { at: string; event: string; status: MemberStatus; note?: string };

export type Member = {
  email: string;
  name?: string;
  phone?: string;
  plan?: string;
  status: MemberStatus;
  source: "cakto" | "manual" | "admin" | "demo" | "trial";
  accessUntil?: string;
  createdAt: string;
  updatedAt: string;
  history: MemberEvent[];
  /** Sessions signed before this moment (Unix seconds) are refused, even if access comes back. */
  sessionsRevokedAt?: number;
  /** Terms of the subscription (account limits): see termsAfter() in plans.ts. */
  planTerms?: PlanTerms;
};

export type UserProfile = {
  id: string;
  email: string;
  name: string;
  picture?: string;
  avatar?: string; // small data URL uploaded by the user
  createdAt: string;
  lastLoginAt: string;
};

export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export const STATUS_LABEL: Record<MemberStatus, string> = {
  active: "Ativa",
  past_due: "Em atraso",
  canceled: "Cancelada",
  refunded: "Reembolsada",
  chargeback: "Chargeback",
  trial: "Teste grátis",
};

export function hasAccess(m: Member | null, now = Date.now()) {
  if (!m) return false;
  if (m.status === "active") return true;
  // a trial member keeps entering after the 24 h (to see projects and subscribe); the server blocks processing
  if (m.status === "trial") return true;
  if (m.status === "past_due" && m.accessUntil) return Date.parse(m.accessUntil) > now;
  return false;
}

export function denialReason(m: Member | null) {
  if (!m) return "Não encontramos uma assinatura com este e-mail. Use o mesmo e-mail da compra.";
  switch (m.status) {
    case "refunded":
      return "Esta assinatura foi reembolsada, então o acesso foi encerrado.";
    case "chargeback":
      return "Houve uma contestação no pagamento desta assinatura. Fale com o suporte.";
    case "canceled":
      return "Sua assinatura foi cancelada. Reative para voltar a usar o Clipo.";
    case "past_due":
      return "Seu pagamento está em atraso e o período de carência terminou. Regularize para voltar.";
    default:
      return "Acesso indisponível.";
  }
}

export async function getMember(email: string) {
  return db.get<Member>("members", normalizeEmail(email));
}

export async function listMembers() {
  return db.list<Member>("members");
}

export async function setMemberStatus(
  email: string,
  status: MemberStatus,
  event: string,
  extra: Partial<Pick<Member, "name" | "phone" | "plan" | "source">> = {},
  note?: string,
) {
  const id = normalizeEmail(email);
  const now = new Date();
  const prev = await db.get<Member>("members", id);
  const member: Member = {
    email: id,
    name: extra.name ?? prev?.name,
    phone: extra.phone ?? prev?.phone,
    plan: extra.plan ?? prev?.plan,
    source: extra.source ?? prev?.source ?? "manual",
    status,
    accessUntil:
      status === "past_due"
        ? new Date(now.getTime() + env.graceDays * 86_400_000).toISOString()
        : prev?.accessUntil,
    createdAt: prev?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
    history: [{ at: now.toISOString(), event, status, note }, ...(prev?.history ?? [])].slice(0, 50),
    // losing access for good kills every open session: if access comes back later
    // (new purchase, admin grant), old or stolen cookies stay dead and a fresh login is needed
    sessionsRevokedAt: ENDS_ACCESS.has(status) ? Math.floor(now.getTime() / 1000) : prev?.sessionsRevokedAt,
    planTerms: termsAfter(prev, status),
  };
  await db.put("members", id, member);
  return member;
}

const ENDS_ACCESS = new Set<MemberStatus>(["canceled", "refunded", "chargeback"]);

/** "Sair de todos os aparelhos": every session signed until now stops working. */
export async function revokeMemberSessions(email: string, now = Date.now()) {
  const id = normalizeEmail(email);
  const prev = await db.get<Member>("members", id);
  if (!prev) return false;
  await db.put("members", id, { ...prev, sessionsRevokedAt: Math.floor(now / 1000), updatedAt: new Date(now).toISOString() });
  return true;
}

/** True when the token was signed before the member's last revocation. */
export function sessionRevoked(member: Pick<Member, "sessionsRevokedAt"> | null, iat: number | undefined) {
  if (!member?.sessionsRevokedAt) return false;
  // a token without iat cannot prove it is newer than the revocation
  return iat === undefined || iat < member.sessionsRevokedAt;
}

/** Resolve whether an e-mail may enter, creating admin members on the fly. */
export async function resolveAccess(email: string, name?: string) {
  const id = normalizeEmail(email);
  if (isAdminEmail(id, env.adminEmails)) {
    let m = await getMember(id);
    if (!m || m.status !== "active") m = await setMemberStatus(id, "active", "admin_bootstrap", { name, source: "admin" });
    return { ok: true as const, role: "admin" as const, member: m };
  }
  const m = await getMember(id);
  if (hasAccess(m)) return { ok: true as const, role: "member" as const, member: m! };
  return { ok: false as const, reason: denialReason(m), status: m?.status ?? null };
}

export async function touchUser(input: { email: string; name?: string; picture?: string }) {
  const id = normalizeEmail(input.email);
  const prev = await db.get<UserProfile>("users", id);
  const now = new Date().toISOString();
  const user: UserProfile = {
    id,
    email: id,
    name: prev?.name || input.name || id.split("@")[0],
    picture: input.picture ?? prev?.picture,
    avatar: prev?.avatar,
    createdAt: prev?.createdAt ?? now,
    lastLoginAt: now,
  };
  await db.put("users", id, user);
  return user;
}

export async function getUser(id: string) {
  return db.get<UserProfile>("users", normalizeEmail(id));
}

export async function updateUser(id: string, patch: Partial<Pick<UserProfile, "name" | "avatar" | "email">>) {
  const prev = await getUser(id);
  if (!prev) return null;
  const next = { ...prev, ...patch };
  await db.put("users", prev.id, next);
  return next;
}
