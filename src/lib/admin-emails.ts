// ADMIN_EMAILS: who is an administrator. Shared by login, per-request access
// checks and the Preview diagnostics, so all of them agree.
//
// Parsing is tolerant of the usual ways the value gets pasted into Vercel:
// commas, semicolons, spaces or line breaks between addresses, and quotes or
// <angle brackets> around them. Anything that is not an e-mail is ignored.

const EMAIL = /^[^@\s"'<>;,]+@[^@\s"'<>;,]+\.[^@\s"'<>;,]+$/;

function tokens(raw: string | undefined) {
  return (raw ?? "").split(/[,;\s]+/).filter(Boolean);
}

const clean = (token: string) => token.replace(/^(mailto:)?[<"'`]+|[>"'`]+$/gi, "").replace(/^mailto:/i, "").trim().toLowerCase();

export function parseAdminEmails(raw: string | undefined): string[] {
  return [...new Set(tokens(raw).map(clean).filter((e) => EMAIL.test(e)))];
}

/**
 * Same Gmail inbox, different spellings: Gmail ignores dots and "+tags" and
 * googlemail.com is gmail.com. Google sign-in and the e-mail code both prove
 * that inbox, so they are the same administrator. Other domains: exact match.
 */
export function adminKey(email: string) {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain !== "gmail.com") return `${local}@${domain}`;
  local = local.split("+")[0].replace(/\./g, "");
  return `${local}@${domain}`;
}

export function isAdminEmail(email: string, admins: readonly string[]) {
  if (!email) return false;
  const key = adminKey(email);
  return admins.some((a) => adminKey(a) === key);
}

/** Shape of the raw value for diagnostics: counts and flags only, never an address. */
export function adminEmailsFormat(raw: string | undefined) {
  const all = tokens(raw);
  const entries = parseAdminEmails(raw).length;
  return {
    defined: raw !== undefined,
    empty: !raw?.trim(),
    entries,
    ignoredTokens: all.filter((t) => !EMAIL.test(clean(t))).length,
    hasQuotes: /["'`]/.test(raw ?? ""),
    hasSemicolon: (raw ?? "").includes(";"),
    hasNewline: /[\r\n]/.test(raw ?? ""),
  };
}
