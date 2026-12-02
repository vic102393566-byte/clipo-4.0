import { NextResponse } from "next/server";
import { deliverLoginCode } from "@/lib/login-code";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeEmail } from "@/lib/members";
import { clientIp, TRIAL_DEVICE_COOKIE, trialEligibility } from "@/lib/trial";
import { readCookie } from "@/lib/trial-session";

// Free trial, step 1: check eligibility (one per person, no disposable e-mails,
// per-device and per-network limits) and send a code that proves the inbox.

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!EMAIL.test(email)) return NextResponse.json({ ok: false, error: "Digite um e-mail válido." }, { status: 400 });
  const eligible = await trialEligibility(email, { ip: clientIp(req), device: readCookie(req, TRIAL_DEVICE_COOKIE) });
  if (!eligible.ok) return NextResponse.json({ ok: false, error: eligible.reason, code: eligible.code }, { status: 403 });
  // e-mail codes per network: stops anyone from mass-mailing codes to many addresses
  if (!(await rateLimit("code-ip", clientIp(req), 20, 3_600_000))) {
    return NextResponse.json({ ok: false, error: "Muitos pedidos de código desta rede. Tente de novo mais tarde." }, { status: 429 });
  }
  const sent = await deliverLoginCode(email);
  if (!sent.ok) return NextResponse.json({ ok: false, error: sent.error, retryInSec: sent.retryInSec }, { status: sent.status });
  return NextResponse.json({ ok: true, step: "code", email });
}
