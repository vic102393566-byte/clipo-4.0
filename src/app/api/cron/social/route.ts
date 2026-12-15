import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/cron-auth";
import { advance, recheckDirect } from "@/lib/networks/hub";
import { beat } from "@/lib/networks/scheduler";
import { dueList } from "@/lib/networks/store";

export const maxDuration = 300;

/**
 * Sends scheduled posts of networks without native scheduling (Instagram, TikTok
 * through the official integrations) and follows the ones still processing.
 * Needs a frequent schedule (every 5–15 min) and CRON_SECRET; see docs/integracoes-oficiais.md.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!isCronRequest(req, secret)) {
    // never logs the header itself
    console.warn("[cron social] recusado:", !secret ? "CRON_SECRET ausente neste deploy" : req.headers.get("authorization") ? "segredo diferente" : "sem cabeçalho de autorização");
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const now = Date.now();
  // heartbeat: scheduling on queue networks is offered while this keeps arriving (lib/networks/scheduler.ts)
  await beat(now);
  // oldest first; nothing due costs one small read
  const due = (await dueList()).filter((d) => Date.parse(d.at) <= now + 60_000).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const byUser = new Map<string, string[]>();
  for (const d of due) byUser.set(d.uid, [...(byUser.get(d.uid) ?? []), d.id]);
  let users = 0;
  for (const [uid, ids] of byUser) {
    // stay well inside the function's time limit; the rest goes in the next call (5 min later)
    if (Date.now() - now > 45_000) break;
    await advance(uid, ids, now).catch((e) => console.error("[cron social]", e));
    users++;
  }
  // daily check of the official YouTube authorizations (each channel at most once a day; cheap otherwise)
  const recheck = Date.now() - now < 40_000 ? await recheckDirect(now, Math.max(5_000, 40_000 - (Date.now() - now))).catch((e) => (console.error("[cron social] recheck", e), null)) : null;
  // the Worker only calls again at this time (or in 2 h): the database sleeps in between
  const left = (await dueList()).map((d) => Date.parse(d.at)).filter((x) => Number.isFinite(x));
  const next = left.length ? new Date(Math.max(Date.now() + 60_000, Math.min(...left))).toISOString() : null;
  console.log("[cron social] ok", JSON.stringify({ due: due.length, users, pending: byUser.size - users, next, recheck }));
  return NextResponse.json({ due: due.length, users, pending: byUser.size - users, next });
}
