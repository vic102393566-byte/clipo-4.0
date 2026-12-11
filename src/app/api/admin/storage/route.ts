import { NextResponse } from "next/server";
import { headObject, r2Config } from "@/lib/r2";
import { getSession } from "@/lib/session";
import { countOps, idleTrialStorage, storageReport, sweepExpired } from "@/lib/storage";

/**
 * Storage monitor for administrators: bytes stored and reserved against the
 * safety cap, operations this month against the free tier, alert level.
 * ?check=1 also tests the R2 credentials with a single HEAD request.
 * Never returns keys, secrets or file names.
 */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Apenas administradores" }, { status: 403 });
  const report = await storageReport();
  // space held by trials that ended over a week ago (read only; nothing is deleted automatically)
  const idleTrials = await idleTrialStorage().catch(() => null);
  let check: { ok: boolean; error?: string } | undefined;
  if (new URL(req.url).searchParams.get("check")) {
    const cfg = r2Config();
    if (!cfg) check = { ok: false, error: "Variáveis do R2 ausentes ou incompletas neste ambiente." };
    else {
      try {
        await headObject(cfg, "u/0000000000000000/thumbs/healthcheck");
        await countOps(0, 1);
        check = { ok: true };
      } catch (e) {
        check = { ok: false, error: e instanceof Error ? e.message.replace(/[A-Za-z0-9/+=]{32,}/g, "•••") : "falhou" };
      }
    }
  }
  return NextResponse.json({ ...report, idleTrials, check }, { headers: { "cache-control": "no-store" } });
}

/** Admin-triggered cleanup of abandoned uploads (same as the daily job). */
export async function POST() {
  const session = await getSession();
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Apenas administradores" }, { status: 403 });
  return NextResponse.json({ removed: await sweepExpired() });
}
