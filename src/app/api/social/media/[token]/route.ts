import { NextResponse } from "next/server";
import { readMediaToken } from "@/lib/networks/secure";
import { presignGet, SAFE_KEY } from "@/lib/r2";
import { countOps, requireR2 } from "@/lib/storage";

export const maxDuration = 300;

/**
 * Streams one export to a network that downloads by URL from a verified domain
 * (TikTok PULL_FROM_URL). The link is signed, expires, names one object, and only
 * exports can be served. No redirect (TikTok refuses 3xx).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const grant = readMediaToken((await ctx.params).token);
  if (!grant || !SAFE_KEY.test(grant.key) || !/^u\/[0-9a-f]{16}\/exports\//.test(grant.key)) return NextResponse.json({ error: "Link inválido ou expirado" }, { status: 404 });
  const r = await fetch(await presignGet(requireR2(), grant.key, 600), { cache: "no-store" });
  await countOps(0, 1);
  if (!r.ok || !r.body) return NextResponse.json({ error: "Vídeo não encontrado" }, { status: 404 });
  return new Response(r.body, {
    headers: {
      "content-type": r.headers.get("content-type") || "video/mp4",
      ...(r.headers.get("content-length") ? { "content-length": r.headers.get("content-length")! } : {}),
      "cache-control": "private, no-store",
    },
  });
}
