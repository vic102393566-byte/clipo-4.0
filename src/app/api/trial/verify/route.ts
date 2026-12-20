import { NextResponse } from "next/server";
import { EMAIL_LOGIN_OFF, emailCodeLoginEnabled } from "@/lib/login-methods";
import { logLoginDiagnostic } from "@/lib/auth-diagnostics";
import { signInIfMember } from "@/lib/member-login";
import { normalizeEmail } from "@/lib/members";
import { verifyLoginCode } from "@/lib/otp";
import { startTrialSession } from "@/lib/trial-session";

// Free trial, step 2: the code proves the inbox; the trial starts now (24 h).
// If the inbox belongs to an admin or a member with access, it is a normal login.

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MESSAGES = { missing: "Peça um código primeiro.", expired: "Esse código expirou. Peça um novo.", locked: "Muitas tentativas com esse código. Peça um novo." } as const;

export async function POST(req: Request) {
  if (!emailCodeLoginEnabled()) return NextResponse.json({ ok: false, error: EMAIL_LOGIN_OFF, method: "google" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code)) return NextResponse.json({ ok: false, error: "Digite o código de 6 dígitos que enviamos." }, { status: 400 });
  const check = await verifyLoginCode(email, code);
  if (!check.ok) {
    logLoginDiagnostic("code_rejected", { route: "trial_verify", reason: check.reason });
    const error = check.reason === "wrong" ? `Código incorreto. ${check.attemptsLeft === 1 ? "Resta 1 tentativa." : `Restam ${check.attemptsLeft} tentativas.`}` : MESSAGES[check.reason];
    return NextResponse.json({ ok: false, error, reason: check.reason }, { status: 401 });
  }

  const member = await signInIfMember(email, "email_code");
  if (member) return member;

  const res = await startTrialSession(req, email, "email");
  const out = (await res.clone().json().catch(() => ({}))) as { code?: string };
  logLoginDiagnostic(res.ok ? "trial_started" : "trial_refused", { route: "trial_verify", httpStatus: res.status, trialCode: out.code ?? null });
  return res;
}
