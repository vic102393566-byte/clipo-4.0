// Reading the browser's CSP reports without keeping anything sensitive (see app/api/csp-report).

export type CspReport = { directive: string; blocked: string; page: string; disposition: string };

/** "https://x.r2.cloudflarestorage.com/u/…?X-Amz-Signature=…" → "https://x.r2.cloudflarestorage.com" */
export function originOnly(v: unknown): string {
  const s = typeof v === "string" ? v : "";
  if (!s) return "-";
  if (/^(inline|eval|wasm-eval|trusted-types-sink|self|data|blob)$/.test(s)) return s;
  if (/^(data|blob):/.test(s)) return s.split(":")[0] + ":";
  try {
    return new URL(s).origin;
  } catch {
    return s.slice(0, 40);
  }
}

export const pathOnly = (v: unknown) => {
  try {
    return new URL(String(v)).pathname.slice(0, 80);
  } catch {
    return "-";
  }
};

/** Both formats: legacy report-uri ({"csp-report": {...}}) and the Reporting API ([{type:"csp-violation", body}]). */
export function readReports(raw: unknown): CspReport[] {
  const list: Record<string, unknown>[] = [];
  if (Array.isArray(raw)) for (const r of raw) if (r && typeof r === "object" && (r as { type?: string }).type === "csp-violation") list.push(((r as { body?: object }).body ?? {}) as Record<string, unknown>);
  if (raw && typeof raw === "object" && !Array.isArray(raw) && (raw as Record<string, unknown>)["csp-report"]) list.push((raw as Record<string, Record<string, unknown>>)["csp-report"]);
  return list.slice(0, 20).map((b) => ({
    directive: String(b["effectiveDirective"] ?? b["effective-directive"] ?? b["violated-directive"] ?? "-").slice(0, 40),
    blocked: originOnly(b["blockedURL"] ?? b["blocked-uri"]),
    page: pathOnly(b["documentURL"] ?? b["document-uri"]),
    disposition: String(b["disposition"] ?? "report").slice(0, 10),
  }));
}

/** Blocked on purpose (see lib/csp.ts): not worth a log line on every editor session. */
export const EXPECTED_BLOCKS = new Set(["https://odml.pa.googleapis.com"]);
