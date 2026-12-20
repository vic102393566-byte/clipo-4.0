// Support contact shown on the public pages (home, login, privacy policy, terms).
// Google's OAuth review and the LGPD need a real channel for privacy requests, so the
// address comes from the environment and is never a domain the Clipo does not own.
// NEXT_PUBLIC_SUPPORT_EMAIL: e-mail that receives support and privacy requests.
// NEXT_PUBLIC_SUPPORT_WHATSAPP: optional number (digits, with country code).

const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/;

export function supportEmail(source: Record<string, string | undefined> = process.env): string {
  const raw = (source.NEXT_PUBLIC_SUPPORT_EMAIL ?? "").trim().toLowerCase();
  return EMAIL.test(raw) ? raw : "";
}

export function supportWhatsapp(source: Record<string, string | undefined> = process.env): string {
  return (source.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
}

/** Link for the “Suporte” buttons: WhatsApp when set, otherwise e-mail; empty when neither is configured. */
export function supportUrl(message: string, source: Record<string, string | undefined> = process.env): string {
  const wa = supportWhatsapp(source);
  if (wa) return `https://wa.me/${wa}?text=${encodeURIComponent(message)}`;
  const email = supportEmail(source);
  return email ? `mailto:${email}` : "";
}

/** How the legal texts name the channel: “pelo e-mail x@y” (or WhatsApp), never an address we do not control. */
export function supportPhrase(source: Record<string, string | undefined> = process.env): string {
  const email = supportEmail(source);
  if (email) return `pelo e-mail ${email}`;
  const wa = supportWhatsapp(source);
  if (wa) return `pelo WhatsApp +${wa}`;
  return "pelos canais de suporte indicados no rodapé desta página";
}
