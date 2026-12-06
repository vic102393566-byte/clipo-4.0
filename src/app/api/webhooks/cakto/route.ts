import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { normalizeSecret, parseCakto, secretFingerprint, statusForEvent, type CaktoParsed } from "@/lib/cakto";
import { invalidateAccess } from "@/lib/access";
import { getMember, setMemberStatus } from "@/lib/members";
import { planFromName } from "@/lib/plans";

export type WebhookLog = {
  id: string;
  at: string;
  provider: "cakto";
  event: string;
  email: string | null;
  result: string;
  orderId?: string;
  /** why a secret was refused, without the secret: where it came from, its length and a short fingerprint */
  detail?: string;
};

function safeEqual(a?: string | null, b?: string | null) {
  a = normalizeSecret(a);
  b = normalizeSecret(b);
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** A loss-of-access event for a plan the member no longer has (active on another plan). */
async function otherPlanEvent(p: CaktoParsed) {
  if (!p.email || !p.planId) return false;
  const m = await getMember(p.email);
  return !!m && m.status === "active" && !!m.plan && planFromName(m.plan) !== p.planId;
}

export async function POST(req: Request) {
  const raw = await req.text();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }

  const parsed = parseCakto(body);
  const url = new URL(req.url);
  // without a configured secret, anyone could grant themselves access: only allowed in local
  // development — never on a Vercel deployment (Preview included), whatever NODE_ENV says
  const secretOk = !env.caktoSecret
    ? process.env.NODE_ENV !== "production" && !process.env.VERCEL
    : safeEqual(parsed.secret, env.caktoSecret) ||
      safeEqual(req.headers.get("x-cakto-secret"), env.caktoSecret) ||
      safeEqual(url.searchParams.get("secret"), env.caktoSecret);

  let detail: string | undefined;
  if (!secretOk && env.caktoSecret) {
    const sources: [string, unknown][] = [["corpo", parsed.secret], ["cabeçalho", req.headers.get("x-cakto-secret")], ["url", url.searchParams.get("secret")]];
    const found = sources.find(([, v]) => normalizeSecret(v));
    const got = normalizeSecret(found?.[1]);
    const want = normalizeSecret(env.caktoSecret);
    detail = found
      ? `chave recebida no ${found[0]}: ${got.length} caracteres, impressão ${secretFingerprint(got)}; configurada na Vercel: ${want.length} caracteres, impressão ${secretFingerprint(want)}`
      : "nenhuma chave veio no evento (corpo, cabeçalho x-cakto-secret ou ?secret=)";
    console.warn(`[cakto] webhook recusado: ${detail}`);
  }

  const status = statusForEvent(parsed.event);
  let result = "ignored";
  if (!secretOk) result = "invalid_secret";
  else if (!parsed.email) result = "missing_email";
  else if (status && status !== "active" && (await otherPlanEvent(parsed))) {
    // e.g. the old Criador subscription is cancelled right after an upgrade to Pro: keep the new plan
    result = "ignored_other_plan";
  } else if (status) {
    await setMemberStatus(parsed.email, status, parsed.event, {
      name: parsed.name,
      phone: parsed.phone,
      plan: parsed.plan,
      source: "cakto",
    });
    invalidateAccess(parsed.email);
    result = `member_${status}`;
  }

  const log: WebhookLog = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    provider: "cakto",
    event: parsed.event,
    email: parsed.email,
    result,
    orderId: parsed.orderId,
    detail,
  };
  await db.put("webhooks", log.id, log);

  if (!secretOk) {
    const error = env.caktoSecret ? "secret inválido" : "CAKTO_WEBHOOK_SECRET não configurado";
    return NextResponse.json({ ok: false, error }, { status: 401 });
  }
  return NextResponse.json({ ok: true, result });
}
