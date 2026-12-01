import "server-only";
import { env } from "./env";

// Transactional e-mail through Resend's REST API (no SDK needed).

export class MailUnavailable extends Error {}

export const mailConfigured = () => Boolean(env.resendKey && env.emailFrom);

export async function sendMail(input: { to: string; subject: string; text: string; html: string }) {
  if (!mailConfigured()) throw new MailUnavailable("E-mail não configurado");
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.resendKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.emailFrom, to: [input.to], subject: input.subject, text: input.text, html: input.html }),
    cache: "no-store",
  });
  if (!r.ok) {
    const detail = await r.text().catch(() => "");
    throw new Error(`Falha ao enviar e-mail (${r.status}) ${detail.slice(0, 200)}`);
  }
}
