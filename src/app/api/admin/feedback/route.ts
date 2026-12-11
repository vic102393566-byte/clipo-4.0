import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { summarize, type StoredFeedback } from "@/lib/feedback";
import { getSession } from "@/lib/session";

/** Anonymous feedback totals for administrators (last 90 days). Nothing here changes the engine. */
export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Apenas administradores" }, { status: 403 });
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const all = await db.list<StoredFeedback>("fb-events", 50_000);
  return NextResponse.json({ since, ...summarize(all.filter((e) => e.day >= since)) }, { headers: { "cache-control": "no-store" } });
}
