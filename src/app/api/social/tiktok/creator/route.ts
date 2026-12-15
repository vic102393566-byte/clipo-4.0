import { NextResponse } from "next/server";
import { tiktokCreator } from "@/lib/networks/hub";
import { socialError, socialSession } from "../../_shared";

/**
 * The latest TikTok creator info of the member's own accounts (?accountId=a,b), read when the publish
 * screen opens: nickname, privacy options, interactions turned off in the app, maximum duration and
 * whether the creator can post right now (TikTok Content Sharing Guidelines). Never cached.
 */
export async function GET(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const ids = [...new Set((new URL(req.url).searchParams.get("accountId") ?? "").split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 10);
  if (!ids.length) return NextResponse.json({ error: "Conta do TikTok ausente" }, { status: 400 });
  try {
    const creators = await Promise.all(ids.map((id) => tiktokCreator(g.session.uid, id)));
    return NextResponse.json({ creators }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return socialError(err, g.session);
  }
}
