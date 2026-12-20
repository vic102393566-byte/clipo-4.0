import { NextResponse } from "next/server";
import { EMAIL_LOGIN_OFF, emailCodeLoginEnabled } from "@/lib/login-methods";
import { invalidateAccess } from "@/lib/access";
import { logLoginDiagnostic } from "@/lib/auth-diagnostics";
import { normalizeEmail, resolveAccess, touchUser } from "@/lib/members";
import { verifyLoginCode } from "@/lib/otp";
import { startSession } from "@/lib/session";

// Step 2 of the e-mail login: the code proves the person reads that inbox.

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const MESSAGES = {
  missing: "Peça um código de acesso primeiro.",
  expired: "Esse código expirou. Peça um novo.",
  locked: "Muitas tentativas com esse código. Peça um novo.",
} as const;

export async function POST(req: Request) {
  if (!emailCodeLoginEnabled()) return NextResponse.json({ ok: false, error: EMAIL_LOGIN_OFF, method: "google" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const code = typeof body.code === "string" ? body.code : "";
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code.replace(/\s/g, ""))) {
    return NextResponse.json({ ok: false, error: "Digite o código de 6 dígitos que enviamos." }, { status: 400 });
  }

  const check = await verifyLoginCode(email, code.replace(/\s/g, ""));
  if (!check.ok) {
    logLoginDiagnostic("code_rejected", { route: "auth_email_verify", reason: check.reason });
    const error =
      check.reason === "wrong"
        ? `Código incorreto. ${check.attemptsLeft === 1 ? "Resta 1 tentativa." : `Restam ${check.attemptsLeft} tentativas.`}`
        : MESSAGES[check.reason];
    return NextResponse.json({ ok: false, error, reason: check.reason }, { status: 401 });
  }

  // the subscription may have changed while the code was in the inbox
  const access = await resolveAccess(email);
  if (!access.ok) {
    logLoginDiagnostic("access_denied", { route: "auth_email_verify", inAdminList: false, memberFound: access.status !== null, memberStatus: access.status });
    return NextResponse.json({ ok: false, error: access.reason, status: access.status }, { status: 403 });
  }

  invalidateAccess(email);
  const user = await touchUser({ email, name: access.member.name });
  await startSession({ uid: user.id, email: user.email, name: user.name, picture: user.picture, role: access.role, amr: "email_code" });
  logLoginDiagnostic("login_ok", { route: "auth_email_verify", role: access.role });
  return NextResponse.json({ ok: true, redirect: "/dashboard" });
}
