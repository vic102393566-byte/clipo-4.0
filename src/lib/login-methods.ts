// Which ways of signing in are open. Google is always the main door.
// The e-mail code is OFF on Vercel unless explicitly turned on (AUTH_EMAIL_CODE=1) AND a
// sender is configured (RESEND_API_KEY + EMAIL_FROM): an e-mail alone never opens an account.
// Locally (next dev, tests) it stays on, and the code goes to the server log only.

export function emailCodeLoginEnabled(e: Record<string, string | undefined> = process.env): boolean {
  if (e.NODE_ENV !== "production") return true;
  return e.AUTH_EMAIL_CODE === "1" && Boolean(e.RESEND_API_KEY && e.EMAIL_FROM);
}

export const EMAIL_LOGIN_OFF = "Entre com a sua conta Google. O acesso por e-mail está temporariamente desativado.";
