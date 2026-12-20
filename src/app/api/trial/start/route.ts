import { NextResponse } from "next/server";
import { EMAIL_LOGIN_OFF, emailCodeLoginEnabled } from "@/lib/login-methods";
import { logLoginDiagnostic } from "@/lib/auth-diagnostics";
import { deliverLoginCode } from "@/lib/login-code";
import { hasExistingAccess } from "@/lib/member-login";
import { rateLimit } from "@/lib/rate-limit";
import { normalizeEmail } from "@/lib/members";
import { clientIp, TRIAL_DEVICE_COOKIE, trialEligibility } from "@/lib/trial";
import { readCookie } from "@/lib/trial-session";

// Free trial, step 1: check eligibility (one per person, no disposable e-mails,
// per-device and per-network limits) and send a code that proves the inbox.
// Admins and members with access skip the trial rules and get a normal login
// code: step 2 signs them in without touching the trial.

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function POST(req: Request) {
  if (!emailCodeLoginEnabled()) return NextResponse.json({ ok: false, error: EMAIL_LOGIN_OFF, method: "google" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!EMAIL.test(email)) return NextResponse.json({ ok: false, error: "Digite um e-mail válido." }, { status: 400 });

  const existing = await hasExistingAccess(email);
  if (!existing) {
    const eligible = await trialEligibility(email, { ip: clientIp(req), device: readCookie(req, TRIAL_DEVICE_COOKIE) });
    if (!eligible.ok) {
      logLoginDiagnostic("trial_refused", { route: "trial_start", trialCode: eligible.code });
      return NextResponse.json({ ok: false, error: eligible.reason, code: eligible.code }, { status: 403 });
    }
  }
  // e-mail codes per network: stops anyone from mass-mailing codes to many addresses
  if (!(await rateLimit("code-ip", clientIp(req), 20, 3_600_000))) {
    return NextResponse.json({ ok: false, error: "Muitos pedidos de código desta rede. Tente de novo mais tarde." }, { status: 429 });
  }
  const sent = await deliverLoginCode(email);
  logLoginDiagnostic("code_requested", { route: "trial_start", existingAccess: existing, sent: sent.ok });
  if (!sent.ok) return NextResponse.json({ ok: false, error: sent.error, retryInSec: sent.retryInSec }, { status: sent.status });
  return NextResponse.json({ ok: true, step: "code", email, ...(existing ? { existing: true } : {}) });
}
