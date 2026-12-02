import { NextResponse } from "next/server";
import { normalizeEmail } from "@/lib/members";
import { verifyLoginCode } from "@/lib/otp";
import { startTrialSession } from "@/lib/trial-session";

// Free trial, step 2: the code proves the inbox; the trial starts now (24 h).

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MESSAGES = { missing: "Peça um código primeiro.", expired: "Esse código expirou. Peça um novo.", locked: "Muitas tentativas com esse código. Peça um novo." } as const;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown; code?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!EMAIL.test(email) || !/^\d{6}$/.test(code)) return NextResponse.json({ ok: false, error: "Digite o código de 6 dígitos que enviamos." }, { status: 400 });
  const check = await verifyLoginCode(email, code);
  if (!check.ok) {
    const error = check.reason === "wrong" ? `Código incorreto. ${check.attemptsLeft === 1 ? "Resta 1 tentativa." : `Restam ${check.attemptsLeft} tentativas.`}` : MESSAGES[check.reason];
    return NextResponse.json({ ok: false, error, reason: check.reason }, { status: 401 });
  }
  return startTrialSession(req, email, "email");
}
