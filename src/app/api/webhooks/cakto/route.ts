import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { normalizeSecret, parseCakto, secretFingerprint, statusForEvent } from "@/lib/cakto";
import { setMemberStatus } from "@/lib/members";

export type WebhookLog = {
  id: string;
  at: string;
  provider: "cakto";
  event: string;
  email: string | null;
  result: string;
  orderId?: string;
  /** admin-only: why a secret was refused, without the secret (where it came from, length, short fingerprint) */
  detail?: string;
};

/** One record per (event, order): a resent or repeated event is answered without applying it again. */
type ProcessedEvent = { at: string; event: string; orderId?: string; result: string };

function safeEqual(a?: string | null, b?: string | null) {
  a = normalizeSecret(a);
  b = normalizeSecret(b);
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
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
  const configured = normalizeSecret(env.caktoSecret);
  // without a configured secret anyone could grant themselves access: only allowed in local
  // development, never on a Vercel deployment (Production or Preview), whatever NODE_ENV says
  const secretOk = !configured
    ? process.env.NODE_ENV !== "production" && !process.env.VERCEL
    : safeEqual(parsed.secret, env.caktoSecret) ||
    safeEqual(req.headers.get("x-cakto-secret"), env.caktoSecret) ||
    safeEqual(url.searchParams.get("secret"), env.caktoSecret);

  let detail: string | undefined;
  if (!secretOk) {
    const sources: [string, unknown][] = [["corpo", parsed.secret], ["cabeçalho", req.headers.get("x-cakto-secret")], ["url", url.searchParams.get("secret")]];
    const found = sources.find(([, v]) => normalizeSecret(v));
    const got = normalizeSecret(found?.[1]);
    detail = !configured
      ? "CAKTO_WEBHOOK_SECRET não está configurada neste deployment"
      : found
        ? `chave recebida no ${found[0]}: ${got.length} caracteres, impressão ${secretFingerprint(got)}; configurada na Vercel: ${configured.length} caracteres, impressão ${secretFingerprint(configured)}`
        : "nenhuma chave veio no evento (corpo, cabeçalho x-cakto-secret ou ?secret=)";
    console.warn(`[cakto] webhook recusado: ${detail}`);
  }

  // idempotency: the same event for the same order (a resend, a retry) is applied only once
  const eventKey = `${parsed.event.toLowerCase()}:${parsed.orderId ? String(parsed.orderId) : createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
  const status = statusForEvent(parsed.event);
  let result = "ignored";
  if (!secretOk) result = "invalid_secret";
  else if (!parsed.email) result = "missing_email";
  else if (status && (await db.get<ProcessedEvent>("webhook-events", eventKey))) result = "duplicate";
  else if (status) {
    await setMemberStatus(parsed.email, status, parsed.event, {
      name: parsed.name,
      phone: parsed.phone,
      plan: parsed.plan,
      source: "cakto",
    });
    result = `member_${status}`;
    await db.put("webhook-events", eventKey, { at: new Date().toISOString(), event: parsed.event, orderId: parsed.orderId, result } satisfies ProcessedEvent);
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

  if (!secretOk) return NextResponse.json({ ok: false, error: configured ? "secret inválido" : "CAKTO_WEBHOOK_SECRET não configurado" }, { status: 401 });
  return NextResponse.json({ ok: true, result });
}
