import "server-only";

// Login diagnostics for Vercel *Preview* deployments only (Vercel → Logs,
// filter "auth-diagnostic"). Prints yes/no flags and counts — never an
// e-mail address, token, secret or variable value. A no-op everywhere else.

type Detail = string | number | boolean | null;

const EMAIL_SHAPE = /^[^@\s"'<>;,]+@[^@\s"'<>;,]+\.[^@\s"'<>;,]+$/;

/** Shape of ADMIN_EMAILS, parsed exactly like env.ts does (comma-separated). */
export function adminEmailsShape(raw = process.env.ADMIN_EMAILS, envKeys = Object.keys(process.env)) {
  const entries = (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return {
    defined: raw !== undefined,
    empty: !raw?.trim(),
    entries: entries.length,
    invalidEntries: entries.filter((e) => !EMAIL_SHAPE.test(e)).length,
    hasQuotes: /["'`]/.test(raw ?? ""),
    hasSemicolon: (raw ?? "").includes(";"),
    hasNewline: /[\r\n]/.test(raw ?? ""),
    hasSpaceInsideEntry: entries.some((e) => /\s/.test(e)),
    // variable NAMES only (e.g. a typo like ADMIN_EMAIL), never their values
    similarNames: envKeys.filter((k) => k !== "ADMIN_EMAILS" && /ADMIN/i.test(k)).sort(),
  };
}

export function isPreviewDeployment() {
  return process.env.VERCEL_ENV === "preview";
}

export function logLoginDiagnostic(stage: string, details: Record<string, Detail> = {}) {
  if (!isPreviewDeployment()) return;
  const databaseUrl = Boolean(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  console.warn(
    "[clipo:auth-diagnostic]",
    JSON.stringify({
      stage,
      vercelEnv: process.env.VERCEL_ENV,
      branch: process.env.VERCEL_GIT_COMMIT_REF ?? null,
      store: databaseUrl ? "postgres" : "file",
      databaseUrlDefined: databaseUrl,
      authSecretDefined: Boolean(process.env.AUTH_SECRET),
      googleClientIdDefined: Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID),
      adminEmails: adminEmailsShape(),
      ...details,
    }),
  );
}
