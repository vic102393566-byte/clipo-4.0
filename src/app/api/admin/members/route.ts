import { NextResponse } from "next/server";
import { invalidateAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { statusForEvent } from "@/lib/cakto";
import { listMembers, normalizeEmail, setMemberStatus, type Member, type MemberStatus } from "@/lib/members";
import { accountsFor, keepsLegacyTerms, planById, planFromName } from "@/lib/plans";
import { getSession } from "@/lib/session";
import { TRIAL_SECONDS } from "@/lib/trial";
import { getTrialUsage, getUsage } from "@/lib/usage";
import type { WebhookLog } from "@/app/api/webhooks/cakto/route";

// The demo account may look at this panel (to present the product), but it
// only ever sees anonymised rows and its actions are simulated: nothing it
// does here is written, so it can never grant or revoke a real subscription.

function mask(email: string) {
  const [u, d] = email.split("@");
  return `${u.slice(0, 2)}${"•".repeat(Math.max(2, u.length - 2))}@${d}`;
}

const maskName = (name?: string) => (name ? `${name.trim().charAt(0)}${"•".repeat(5)}` : undefined);

function anonymise(m: Member): Member {
  return {
    ...m,
    email: mask(m.email),
    name: maskName(m.name),
    phone: undefined,
    // notes carry the admin's own e-mail ("liberado por …")
    history: m.history.map(({ at, event, status }) => ({ at, event, status })),
  };
}

export async function GET() {
  const session = await getSession();
  if (!session || (session.role !== "admin" && session.role !== "demo")) {
    return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  }
  const [members, logs] = await Promise.all([listMembers(), db.list<WebhookLog>("webhooks", 60)]);
  const safe = session.role === "demo";
  // this month's usage and what it would cost on Groq's paid tier (whisper-large-v3-turbo, US$ 0.04/h)
  // trial members are metered in their own counter
  const usage = await Promise.all(members.map((m) => (m.status === "trial" ? getTrialUsage(m.email) : getUsage(m.email)).catch(() => null)));
  return NextResponse.json({
    store: db.kind,
    demo: safe,
    members: members.map((m, i) => {
      const seconds = usage[i]?.seconds ?? 0;
      const plan = planById(planFromName(m.plan));
      const limitSeconds = m.status === "trial" ? TRIAL_SECONDS : plan.hours * 3600;
      const trial = m.status === "trial";
      const accounts = trial ? planById("criador").accounts : accountsFor(plan.id, m);
      const legacy = !trial && keepsLegacyTerms(m);
      const row = { ...(safe ? anonymise(m) : m), usage: { seconds, limitSeconds, costUsd: Math.round((seconds / 3600) * 0.04 * 1000) / 1000, plan: trial ? "Teste grátis" : plan.name, accounts, legacy, resolution: trial ? planById("criador").resolution : plan.resolution } };
      return row;
    }),
    // the key diagnostic (detail) only reaches real administrators
    logs: logs.map((l) => (safe ? { ...l, email: l.email ? mask(l.email) : null, orderId: undefined, detail: undefined } : l)),
  });
}

function simulatedMember(email: string, status: MemberStatus, event: string, name?: string): Member {
  const now = new Date().toISOString();
  return {
    email,
    name,
    status,
    plan: "Plano Criador",
    source: "demo",
    createdAt: now,
    updatedAt: now,
    history: [{ at: now, event, status, note: "simulação da conta de demonstração — nada foi gravado" }],
  };
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || (session.role !== "admin" && session.role !== "demo")) {
    return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { email?: string; action?: string; event?: string; name?: string };
  const email = normalizeEmail(body.email ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "E-mail inválido" }, { status: 400 });

  let status: MemberStatus;
  let event: string;
  if (body.action === "grant") [status, event] = ["active", "manual_grant"];
  else if (body.action === "revoke") [status, event] = ["canceled", "manual_revoke"];
  else if (body.action === "simulate" && body.event) {
    const s = statusForEvent(body.event) as MemberStatus | null;
    if (!s) return NextResponse.json({ error: "Evento sem efeito no acesso" }, { status: 400 });
    [status, event] = [s, body.event];
  } else return NextResponse.json({ error: "Ação inválida" }, { status: 400 });

  if (session.role === "demo") {
    return NextResponse.json({ ok: true, simulated: true, member: simulatedMember(email, status, event, body.name) });
  }

  let member: Member;
  if (body.action === "grant") member = await setMemberStatus(email, status, event, { name: body.name, source: "manual" }, `liberado por ${session.email}`);
  else if (body.action === "revoke") member = await setMemberStatus(email, status, event, {}, `revogado por ${session.email}`);
  else {
    member = await setMemberStatus(email, status, event, { name: body.name, source: "cakto", plan: "Plano Criador" }, "simulado no painel");
    const log: WebhookLog = { id: crypto.randomUUID(), at: new Date().toISOString(), provider: "cakto", event, email, result: `member_${status} (simulado)` };
    await db.put("webhooks", log.id, log);
  }
  invalidateAccess(email);
  return NextResponse.json({ ok: true, member });
}
