import { NextResponse } from "next/server";
import { storageReport, sweepExpired } from "@/lib/storage";

/**
 * Daily job (vercel.json): removes abandoned uploads and logs the usage level.
 * Runs only with the CRON_SECRET that Vercel sends; without it, it refuses.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const removed = await sweepExpired();
  const r = await storageReport();
  if (r.level !== "ok" || r.ops.level !== "ok") console.warn(`[clipo] armazenamento ${r.level} (${Math.round(r.capShare * 100)}%), operações ${r.ops.level}`);
  return NextResponse.json({ removed, level: r.level, opsLevel: r.ops.level });
}
