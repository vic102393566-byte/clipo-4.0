import "server-only";
import { adminEmailsFormat } from "./admin-emails";

// Login diagnostics for Vercel *Preview* deployments only (Vercel → Logs,
// filter "auth-diagnostic"). Every login route writes one line per request, so
// the logs prove the request arrived and say which rule decided. Only yes/no
// flags and counts — never an e-mail address, token, secret or variable value.
// A no-op everywhere else (Production included).

type Detail = string | number | boolean | null;

/** ADMIN_EMAILS format plus the NAMES of look-alike variables (e.g. ADMIN_EMAIL). */
export function adminEmailsShape(raw = process.env.ADMIN_EMAILS, envKeys = Object.keys(process.env)) {
  return {
    ...adminEmailsFormat(raw),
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
