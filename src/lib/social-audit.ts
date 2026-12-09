import "server-only";
import { adminKey } from "./admin-emails";
import { db } from "./db";
import { env } from "./env";
import { userFolder } from "./folders";
import { listMembers, normalizeEmail, type Member, type UserProfile } from "./members";
import { accountsFor, planById, planFromName } from "./plans";
import type { AuditAccount, AuditProfile } from "./zernio";
import { ZERNIO_FREE_ACCOUNTS, zernioMonthlyUsd } from "./zernio-pricing";

// Read-only audit of the social integration's workspace for administrators:
// whose profile is whose, which accounts are billable, what looks orphaned or
// duplicated, and what the workspace costs. It never disconnects anything:
// unknown or orphaned connections are listed for the owner to decide.

export type Owner = { email: string; role: "admin" | "member" | "user"; plan: string | null; limit: number | null; status: string | null };

export type ProfileRow = AuditProfile & {
  owner: Owner | null;
  kind: "cliente" | "admin" | "sem dono no Clipo" | "fora do Clipo";
  billable: number;
  flags: string[];
};

export type AuditReport = {
  workspace: { profiles: number; accounts: number; billable: number; needsReconnection: number; disabled: number; freeAccounts: number; overFree: boolean };
  cost: { usdMonth: number; note: string };
  profiles: ProfileRow[];
  unassigned: AuditAccount[];
  findings: string[];
};

const ACTIVE = new Set(["active", "trial", "past_due"]);

/** Who each `clipo_<folder>` profile belongs to: members, users who signed in, administrators. */
export async function ownersByFolder(): Promise<Map<string, Owner>> {
  const out = new Map<string, Owner>();
  const [members, users] = await Promise.all([listMembers().catch(() => [] as Member[]), db.list<UserProfile>("users", 5000).catch(() => [] as UserProfile[])]);
  const admins = new Set(env.adminEmails.map(adminKey));
  const put = (email: string, o: Omit<Owner, "email">) => {
    for (const id of new Set([email, normalizeEmail(email), email.toLowerCase()])) {
      const k = userFolder(id);
      const prev = out.get(k);
      // the strongest description wins (admin > member > user)
      if (!prev || (prev.role === "user" && o.role !== "user") || o.role === "admin") out.set(k, { email: normalizeEmail(email), ...o });
    }
  };
  for (const u of users) put(u.email, { role: "user", plan: null, limit: null, status: null });
  for (const m of members) {
    const plan = planById(planFromName(m.plan));
    put(m.email, { role: "member", plan: m.status === "trial" ? "Criador (teste)" : plan.name, limit: m.status === "trial" ? planById("criador").accounts : accountsFor(plan.id, m), status: m.status });
  }
  for (const u of [...users.map((u) => u.email), ...env.adminEmails]) if (admins.has(adminKey(u))) put(u, { role: "admin", plan: "administrador", limit: null, status: "admin" });
  return out;
}

export function buildAudit(inv: { profiles: AuditProfile[]; accounts: AuditAccount[] }, owners: Map<string, Owner>): AuditReport {
  const billable = inv.accounts.filter((a) => a.enabled);
  const byExternal = new Map<string, number>();
  for (const p of inv.profiles) if (p.externalId) byExternal.set(p.externalId, (byExternal.get(p.externalId) ?? 0) + 1);

  const profiles: ProfileRow[] = inv.profiles.map((p) => {
    const folder = p.externalId?.startsWith("clipo_") ? p.externalId.slice(6) : null;
    const owner = folder ? (owners.get(folder) ?? null) : null;
    const accs = inv.accounts.filter((a) => a.profileId === p.id);
    const bill = accs.filter((a) => a.enabled).length;
    const kind: ProfileRow["kind"] = !folder ? "fora do Clipo" : !owner ? "sem dono no Clipo" : owner.role === "admin" ? "admin" : "cliente";
    const flags: string[] = [];
    if (p.externalId && (byExternal.get(p.externalId) ?? 0) > 1) flags.push("perfil duplicado do mesmo cliente (contas podem ficar invisíveis no Clipo)");
    if (kind === "fora do Clipo" && bill) flags.push("contas fora dos perfis do Clipo (painel da Zernio ou testes): contam no limite e na cobrança");
    if (kind === "sem dono no Clipo" && bill) flags.push("perfil sem usuário correspondente no Clipo: possível conta órfã");
    if (owner?.role === "member" && owner.status && !ACTIVE.has(owner.status) && bill) flags.push(`assinatura ${owner.status}: contas ainda conectadas`);
    if (owner?.role === "user" && bill) flags.push("usuário sem assinatura com contas conectadas");
    if (owner?.limit != null && bill > owner.limit) flags.push(`acima do plano (${bill} de ${owner.limit})`);
    if (owner?.role === "admin" && bill) flags.push("contas do administrador também ocupam vagas e são cobradas");
    const stale = accs.filter((a) => a.needsReconnection).length;
    if (stale) flags.push(`${stale} conta(s) precisando reconectar (ainda contam)`);
    return { ...p, accounts: accs.length, owner, kind, billable: bill, flags };
  });

  const known = new Set(inv.profiles.map((p) => p.id));
  const unassigned = inv.accounts.filter((a) => !a.profileId || !known.has(a.profileId));
  const findings: string[] = [];
  if (billable.length >= ZERNIO_FREE_ACCOUNTS)
    findings.push(
      `O workspace já usa ${billable.length} conta(s) de ${ZERNIO_FREE_ACCOUNTS} gratuitas da Zernio, somando TODOS os clientes, perfis e testes. Sem forma de pagamento cadastrada na Zernio, nenhuma conta nova conecta (erro 402 free_tier_exceeded), mesmo que o cliente esteja dentro do plano do Clipo.`,
    );
  const dup = profiles.filter((p) => p.flags.some((f) => f.startsWith("perfil duplicado")));
  if (dup.length) findings.push(`${dup.length} perfis duplicados para o mesmo cliente.`);
  if (unassigned.length) findings.push(`${unassigned.length} conta(s) sem perfil identificado.`);
  return {
    workspace: {
      profiles: inv.profiles.length,
      accounts: inv.accounts.length,
      billable: billable.length,
      needsReconnection: inv.accounts.filter((a) => a.needsReconnection).length,
      disabled: inv.accounts.length - billable.length,
      freeAccounts: ZERNIO_FREE_ACCOUNTS,
      overFree: billable.length >= ZERNIO_FREE_ACCOUNTS,
    },
    cost: { usdMonth: zernioMonthlyUsd(billable.length), note: "Tabela pública da Zernio (US$ 6 por conta da 3ª à 10ª, US$ 3 da 11ª à 100ª), sem impostos, IOF e câmbio." },
    profiles: profiles.sort((a, b) => b.billable - a.billable),
    unassigned,
    findings,
  };
}
