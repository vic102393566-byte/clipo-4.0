import "server-only";
import { NextResponse } from "next/server";
import type { Session } from "./jwt";
import { limitMessage, usageSummary } from "./usage";

/**
 * Server-side gate for features that consume processing (AI, cloud upload,
 * import, publishing): an ended or exhausted free trial gets a 402 that
 * points to the plans. Paid plans are not affected here (they are limited
 * per project by the usage ledger).
 */
export async function trialGate(session: Session, opts: { allowExhausted?: boolean } = {}) {
  if (session.role !== "member") return null;
  const summary = await usageSummary(session);
  const t = summary.trial;
  if (!t || (!t.expired && (opts.allowExhausted || !t.exhausted))) return null;
  return NextResponse.json({ error: limitMessage(summary), code: "trial_ended", upgrade: "/planos" }, { status: 402 });
}
