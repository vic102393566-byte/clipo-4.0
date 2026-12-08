import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { listAccounts } from "@/lib/networks/hub";
import { dashboard, postAnalytics, type ClipoPost, type Dashboard } from "@/lib/zernio";

// metrics come from Zernio for now; official accounts are listed without metrics
const EMPTY: Dashboard = {
  totals: { impressions: 0, reach: 0, likes: 0, comments: 0, shares: 0, saves: 0, views: 0, engagementRate: 0 },
  followers: { current: 0, gained: 0, byAccount: [] },
  daily: [],
  topPosts: [],
  recentPosts: [],
};
import { socialError, socialSession } from "../_shared";

export async function GET(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const days = Math.min(90, Math.max(7, Number(new URL(req.url).searchParams.get("days")) || 30));
  try {
    const [dash, posts, accounts, local] = await Promise.all([
      env.zernioKey ? dashboard(g.session.uid, days) : Promise.resolve(EMPTY),
      env.zernioKey ? postAnalytics(g.session.uid).catch(() => []) : Promise.resolve([]),
      listAccounts(g.session.uid),
      db.list<ClipoPost>(`posts:${g.session.uid}`, 300),
    ]);
    const byId = new Map(local.map((p) => [p.id, p]));
    return NextResponse.json({ days, dashboard: dash, accounts, posts: posts.map((p) => {
        const rec = byId.get(p.id);
        return { ...p, title: p.title || rec?.title || "", hook: rec?.hook ?? null, durationSec: rec?.durationSec ?? null, captionStyle: rec?.captionStyle ?? null };
      }) });
  } catch (err) {
    return socialError(err);
  }
}
