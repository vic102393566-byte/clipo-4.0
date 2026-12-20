import { NextResponse } from "next/server";
import { EMAIL_LOGIN_OFF, emailCodeLoginEnabled } from "@/lib/login-methods";
import { logLoginDiagnostic } from "@/lib/auth-diagnostics";
import { deliverLoginCode } from "@/lib/login-code";
import { rateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/trial";
import { normalizeEmail, resolveAccess } from "@/lib/members";

// Step 1 of the e-mail login: check the subscription, then send a one-time
// code to the address. Knowing someone's e-mail is no longer enough to enter.

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function POST(req: Request) {
  if (!emailCodeLoginEnabled()) return NextResponse.json({ ok: false, error: EMAIL_LOGIN_OFF, method: "google" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!EMAIL.test(email)) {
    return NextResponse.json({ ok: false, error: "Digite um e-mail válido." }, { status: 400 });
  }

  const access = await resolveAccess(email);
  if (!access.ok) {
    logLoginDiagnostic("access_denied", { route: "auth_email", inAdminList: false, memberFound: access.status !== null, memberStatus: access.status });
    return NextResponse.json({ ok: false, error: access.reason, status: access.status }, { status: 403 });
  }

  // e-mail codes per network: stops anyone from mass-mailing codes to many addresses
  if (!(await rateLimit("code-ip", clientIp(req), 20, 3_600_000))) {
    return NextResponse.json({ ok: false, error: "Muitos pedidos de código desta rede. Tente de novo mais tarde." }, { status: 429 });
  }
  const sent = await deliverLoginCode(email);
  logLoginDiagnostic("code_requested", { route: "auth_email", role: access.role, sent: sent.ok });
  if (!sent.ok) return NextResponse.json({ ok: false, error: sent.error, retryInSec: sent.retryInSec }, { status: sent.status });
  return NextResponse.json({ ok: true, step: "code", email });
}
