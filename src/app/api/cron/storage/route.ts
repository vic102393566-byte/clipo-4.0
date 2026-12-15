import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron-auth";
import { db } from "@/lib/db";
import { FEEDBACK_KEEP_DAYS, type StoredFeedback } from "@/lib/feedback";
import { storageReport, sweepExpired } from "@/lib/storage";

/**
 * Daily job (vercel.json): removes abandoned uploads and logs the usage level.
 * Runs only with the CRON_SECRET that Vercel sends; without it, it refuses.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!isCronRequest(req, secret)) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const removed = await sweepExpired();
  // anonymous feedback is kept for a limited time (lib/feedback.ts)
  const cutoff = new Date(Date.now() - FEEDBACK_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const old = (await db.list<StoredFeedback>("fb-events", 50_000)).filter((e) => e.id && e.day < cutoff);
  for (const e of old) await db.del("fb-events", e.id);
  const r = await storageReport();
  if (r.level !== "ok" || r.ops.level !== "ok") console.warn(`[clipo] armazenamento ${r.level} (${Math.round(r.capShare * 100)}%), operações ${r.ops.level}`);
  return NextResponse.json({ removed, feedbackRemoved: old.length, level: r.level, opsLevel: r.ops.level });
}
