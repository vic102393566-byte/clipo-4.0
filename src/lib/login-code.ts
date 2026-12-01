import "server-only";
import { mailConfigured, sendMail } from "./mailer";
import { CODE_TTL_MS, issueLoginCode } from "./otp";

// Sends a one-time code to prove the person reads the inbox (login and free trial).

function codeEmail(code: string) {
  const minutes = Math.round(CODE_TTL_MS / 60_000);
  const text = `Seu código de acesso ao Clipo é ${code}.\n\nEle vale por ${minutes} minutos. Se não foi você que pediu, ignore este e-mail.`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#1a1410">
<p>Seu código de acesso ao <strong>Clipo</strong>:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:16px 0">${code}</p>
<p>Ele vale por ${minutes} minutos. Se não foi você que pediu, ignore este e-mail.</p></div>`;
  return { subject: `${code} é o seu código de acesso ao Clipo`, text, html };
}

export type DeliverResult = { ok: true } | { ok: false; status: number; error: string; retryInSec?: number };

export async function deliverLoginCode(email: string): Promise<DeliverResult> {
  const devFallback = !mailConfigured() && process.env.NODE_ENV !== "production";
  if (!mailConfigured() && !devFallback) {
    return { ok: false, status: 503, error: "O login por e-mail está temporariamente indisponível. Entre com o Google ou fale com o suporte." };
  }
  const issued = await issueLoginCode(email);
  if (!issued.ok) {
    const wait = issued.retryInSec >= 120 ? `${Math.ceil(issued.retryInSec / 60)} minutos` : `${issued.retryInSec} segundos`;
    return { ok: false, status: 429, error: `Aguarde ${wait} para pedir um novo código.`, retryInSec: issued.retryInSec };
  }
  if (devFallback) {
    // local development without Resend: the code goes to the server log only
    console.info(`[clipo] código de acesso para ${email}: ${issued.code}`);
    return { ok: true };
  }
  try {
    await sendMail({ to: email, ...codeEmail(issued.code) });
    return { ok: true };
  } catch (err) {
    console.error("login code e-mail failed", err);
    return { ok: false, status: 502, error: "Não conseguimos enviar o código agora. Tente de novo em instantes." };
  }
}
