// Content-Security-Policy of the Clipo, first in report-only mode: the browser loads everything as before and
// reports what the policy would block to /api/csp-report. Once the reports are clean (login, payments, editor,
// export and the networks), the same policy can be enforced. `frame-ancestors 'none'` is already enforced
// separately (next.config.ts).
//
// Why each source is here:
//  - Google sign-in (Identity Services): script, stylesheet and iframe on accounts.google.com.
//  - Google Drive import (Picker): apis.google.com script; Picker iframe on docs.google.com; Drive API calls.
//  - Smart framing (MediaPipe face detector): WASM from cdn.jsdelivr.net, model from storage.googleapis.com.
//  - On-device transcription (transformers.js + ONNX Runtime): models from Hugging Face, WASM from cdn.jsdelivr.net.
//  - Cloud storage: direct uploads/reads on Cloudflare R2 (presigned) and Vercel Blob.
//  - Avatars and thumbnails come from many network CDNs: any https image.
//  - Next.js inlines its bootstrap scripts and the theme script; no nonces yet, so 'unsafe-inline' stays for scripts.
//  - WebAssembly needs 'wasm-unsafe-eval' (not 'unsafe-eval').
// Left out on purpose: MediaPipe's usage telemetry (odml.pa.googleapis.com). Face detection works with it blocked
// (checked on a production build), and the creator's usage is not sent to a third party.

export const CSP_REPORT_PATH = "/api/csp-report";

const R2 = "https://*.r2.cloudflarestorage.com";
const BLOB = ["https://*.public.blob.vercel-storage.com", "https://*.blob.vercel-storage.com", "https://vercel.com/api/blob/"];
const HF = ["https://huggingface.co", "https://*.huggingface.co", "https://*.hf.co"];

export const CSP_DIRECTIVES: Record<string, string[]> = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", "https://accounts.google.com/gsi/client", "https://apis.google.com", "https://cdn.jsdelivr.net"],
  "style-src": ["'self'", "'unsafe-inline'", "https://accounts.google.com/gsi/style"],
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "font-src": ["'self'", "data:"],
  "media-src": ["'self'", "blob:", "data:", R2, ...BLOB.slice(0, 2)],
  "connect-src": [
    "'self'",
    "blob:",
    "data:",
    R2,
    ...BLOB,
    ...HF,
    "https://cdn.jsdelivr.net",
    "https://storage.googleapis.com",
    "https://accounts.google.com/gsi/",
    "https://www.googleapis.com",
    "https://content.googleapis.com",
  ],
  "worker-src": ["'self'", "blob:"],
  "frame-src": ["https://accounts.google.com", "https://docs.google.com", "https://drive.google.com"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  "manifest-src": ["'self'"],
};

/** `next dev` evaluates strings (fast refresh) and talks to its websocket: allowed only in development. */
export function directivesFor(env = process.env.NODE_ENV) {
  if (env !== "development") return CSP_DIRECTIVES;
  return { ...CSP_DIRECTIVES, "script-src": [...CSP_DIRECTIVES["script-src"], "'unsafe-eval'"], "connect-src": [...CSP_DIRECTIVES["connect-src"], "ws:"] };
}

export function cspHeader(directives = directivesFor(), reportPath = CSP_REPORT_PATH) {
  const body = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  return [...body, `report-uri ${reportPath}`, "report-to csp"].join("; ");
}

/** Reporting API endpoint name used by `report-to csp` (newer browsers; older ones use report-uri). */
export const reportingEndpoints = (reportPath = CSP_REPORT_PATH) => `csp="${reportPath}"`;
