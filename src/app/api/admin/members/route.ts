import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { statusForEvent } from "@/lib/cakto";
import { listMembers, setMemberStatus, type Member, type MemberStatus } from "@/lib/members";
import { planById, planFromName } from "@/lib/plans";
import { getSession } from "@/lib/session";
import { getUsage } from "@/lib/usage";
import type { WebhookLog } from "@/app/api/webhooks/cakto/route";

function mask(email: string) {
  const [u, d] = email.split("@");
  return `${u.slice(0, 2)}${"•".repeat(Math.max(2, u.length - 2))}@${d}`;
}

export async function GET() {
  const session = await getSession();
  if (!session || (session.role !== "admin" && session.role !== "demo")) {
    return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  }
  const [members, logs] = await Promise.all([listMembers(), db.list<WebhookLog>("webhooks", 60)]);
  const safe = session.role === "demo";
  // this month's usage and what it would cost on Groq's paid tier (whisper-large-v3-turbo, US$ 0.04/h)
  const usage = await Promise.all(members.map((m) => getUsage(m.email).catch(() => null)));
  return NextResponse.json({
    store: db.kind,
    members: members.map((m, i) => {
      const seconds = usage[i]?.seconds ?? 0;
      const plan = planById(planFromName(m.plan));
      const row = { ...m, usage: { seconds, limitSeconds: plan.hours * 3600, costUsd: Math.round((seconds / 3600) * 0.04 * 1000) / 1000, plan: plan.name } };
      return safe ? { ...row, email: mask(m.email), phone: undefined } : row;
    }),
    // the key diagnostic (detail) only reaches real administrators
    logs: logs.map((l) => (safe ? { ...l, email: l.email ? mask(l.email) : null, detail: undefined } : l)),
  });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || (session.role !== "admin" && session.role !== "demo")) {
    return NextResponse.json({ error: "Sem permissão" }, { status: 403 });
  }
  // the demo account looks at the panel but can never grant, revoke or simulate a real subscription
  if (session.role !== "admin") return NextResponse.json({ error: "A conta de demonstração não altera assinaturas." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { email?: string; action?: string; event?: string; name?: string };
  const email = (body.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "E-mail inválido" }, { status: 400 });

  let member: Member;
  if (body.action === "grant") member = await setMemberStatus(email, "active", "manual_grant", { name: body.name, source: "manual" }, `liberado por ${session.email}`);
  else if (body.action === "revoke") member = await setMemberStatus(email, "canceled", "manual_revoke", {}, `revogado por ${session.email}`);
  else if (body.action === "simulate" && body.event) {
    const status = statusForEvent(body.event) as MemberStatus | null;
    if (!status) return NextResponse.json({ error: "Evento sem efeito no acesso" }, { status: 400 });
    member = await setMemberStatus(email, status, body.event, { name: body.name, source: "cakto", plan: "Plano Criador" }, "simulado no painel");
    const log: WebhookLog = { id: crypto.randomUUID(), at: new Date().toISOString(), provider: "cakto", event: body.event, email, result: `member_${status} (simulado)` };
    await db.put("webhooks", log.id, log);
  } else return NextResponse.json({ error: "Ação inválida" }, { status: 400 });

  return NextResponse.json({ ok: true, member });
}
