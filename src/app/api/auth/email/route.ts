import { NextResponse } from "next/server";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { normalizeEmail, resolveAccess } from "@/lib/members";
import { CODE_TTL_MS, issueLoginCode } from "@/lib/otp";

// Step 1 of the e-mail login: check the subscription, then send a one-time
// code to the address. Knowing someone's e-mail is no longer enough to enter.

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function codeEmail(code: string) {
  const minutes = Math.round(CODE_TTL_MS / 60_000);
  const text = `Seu código de acesso ao Clipo é ${code}.\n\nEle vale por ${minutes} minutos. Se não foi você que pediu, ignore este e-mail.`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1410">
<p>Seu código de acesso ao <strong>Clipo</strong>:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0">${code}</p>
<p>Ele vale por ${minutes} minutos. Se não foi você que pediu, ignore este e-mail.</p></div>`;
  return { subject: `${code} é o seu código de acesso ao Clipo`, text, html };
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
  if (!EMAIL.test(email)) {
    return NextResponse.json({ ok: false, error: "Digite um e-mail válido." }, { status: 400 });
  }

  const access = await resolveAccess(email);
  if (!access.ok) {
    return NextResponse.json({ ok: false, error: access.reason, status: access.status }, { status: 403 });
  }

  const devFallback = !mailConfigured() && process.env.NODE_ENV !== "production";
  if (!mailConfigured() && !devFallback) {
    return NextResponse.json(
      { ok: false, error: "O login por e-mail está temporariamente indisponível. Entre com o Google ou fale com o suporte." },
      { status: 503 },
    );
  }

  const issued = await issueLoginCode(email);
  if (!issued.ok) {
    const wait = issued.retryInSec >= 120 ? `${Math.ceil(issued.retryInSec / 60)} minutos` : `${issued.retryInSec} segundos`;
    return NextResponse.json({ ok: false, error: `Aguarde ${wait} para pedir um novo código.`, retryInSec: issued.retryInSec }, { status: 429 });
  }

  if (devFallback) {
    // local development without Resend: the code goes to the server log only
    console.info(`[clipo] código de acesso para ${email}: ${issued.code}`);
  } else {
    try {
      await sendMail({ to: email, ...codeEmail(issued.code) });
    } catch (err) {
      console.error("login code e-mail failed", err);
      return NextResponse.json({ ok: false, error: "Não conseguimos enviar o código agora. Tente de novo em instantes." }, { status: 502 });
    }
  }
  return NextResponse.json({ ok: true, step: "code", email });
}
