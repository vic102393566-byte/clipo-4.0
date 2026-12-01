import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { parseCakto, statusForEvent } from "@/lib/cakto";
import { invalidateAccess } from "@/lib/access";
import { setMemberStatus } from "@/lib/members";

export type WebhookLog = {
  id: string;
  at: string;
  provider: "cakto";
  event: string;
  email: string | null;
  result: string;
  orderId?: string;
};

function safeEqual(a?: string | null, b?: string | null) {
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
  // without a configured secret, anyone could grant themselves access: only allowed in local development
  const secretOk = !env.caktoSecret
    ? process.env.NODE_ENV !== "production"
    : safeEqual(parsed.secret, env.caktoSecret) ||
      safeEqual(req.headers.get("x-cakto-secret"), env.caktoSecret) ||
      safeEqual(url.searchParams.get("secret"), env.caktoSecret);

  const status = statusForEvent(parsed.event);
  let result = "ignored";
  if (!secretOk) result = "invalid_secret";
  else if (!parsed.email) result = "missing_email";
  else if (status) {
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
  };
  await db.put("webhooks", log.id, log);

  if (!secretOk) {
    const error = env.caktoSecret ? "secret inválido" : "CAKTO_WEBHOOK_SECRET não configurado";
    return NextResponse.json({ ok: false, error }, { status: 401 });
  }
  return NextResponse.json({ ok: true, result });
}
