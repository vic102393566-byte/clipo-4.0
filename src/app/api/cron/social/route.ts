import { NextResponse } from "next/server";
import { advance } from "@/lib/networks/hub";
import { dueList } from "@/lib/networks/store";

export const maxDuration = 300;

/**
 * Sends scheduled posts of networks without native scheduling (Instagram, TikTok
 * through the official integrations) and follows the ones still processing.
 * Needs a frequent schedule (every 5–15 min) and CRON_SECRET; see docs/integracoes-oficiais.md.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const now = Date.now();
  const due = (await dueList()).filter((d) => Date.parse(d.at) <= now + 60_000);
  const byUser = new Map<string, string[]>();
  for (const d of due) byUser.set(d.uid, [...(byUser.get(d.uid) ?? []), d.id]);
  let users = 0;
  for (const [uid, ids] of byUser) {
    await advance(uid, ids, now).catch((e) => console.error("[cron social]", e));
    users++;
  }
  return NextResponse.json({ due: due.length, users });
}
