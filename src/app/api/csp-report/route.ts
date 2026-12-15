import { NextResponse } from "next/server";
import { EXPECTED_BLOCKS, readReports } from "@/lib/csp-report";

// Receives the browser's Content-Security-Policy reports (report-only mode, see lib/csp.ts).
// Public by nature (the browser sends them without credentials). Only the directive and the ORIGIN of what
// would be blocked are logged: paths and query strings can carry signed links or tokens, so they never are.

const MAX_BYTES = 16 * 1024;
// per-instance throttle in memory: reports never touch the database (no cost per page view)
const seen = new Map<string, { n: number; since: number }>();
function allowed(ip: string, now = Date.now()) {
  const cur = seen.get(ip);
  if (!cur || now - cur.since > 10 * 60_000) {
    if (seen.size > 5000) seen.clear();
    seen.set(ip, { n: 1, since: now });
    return true;
  }
  cur.n++;
  return cur.n <= 60;
}

export async function POST(req: Request) {
  const text = await req.text().catch(() => "");
  if (!text || text.length > MAX_BYTES) return new NextResponse(null, { status: 204 });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (!allowed(ip)) return new NextResponse(null, { status: 204 });
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  for (const r of readReports(raw)) if (!EXPECTED_BLOCKS.has(r.blocked)) console.warn("[csp]", r.disposition, r.directive, r.blocked, "em", r.page);
  return new NextResponse(null, { status: 204 });
}
