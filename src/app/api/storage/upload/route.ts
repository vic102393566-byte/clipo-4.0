import { NextResponse } from "next/server";
import { presignPut } from "@/lib/r2";
import { R2_SCHEME, requireR2, reserve, storageProvider, type Kind } from "@/lib/storage";
import { storageFailure, storageSession } from "../_shared";

/**
 * Step 1 of an upload. With R2: holds the space under the global cap and returns
 * a 15-minute URL that accepts only this file (exact size and type) under the
 * member's own folder. Without R2: tells the client to use Vercel Blob as before.
 */
export async function POST(req: Request) {
  const provider = storageProvider();
  if (!provider) return NextResponse.json({ error: "O envio para a nuvem não está disponível no momento. O vídeo continua no seu aparelho." }, { status: 503 });
  if (provider === "blob") return NextResponse.json({ provider: "blob" });
  const g = await storageSession();
  if ("error" in g) return g.error;
  const body = (await req.json().catch(() => null)) as { kind?: Kind; name?: string; size?: number; type?: string } | null;
  try {
    const r = await reserve(g.session.uid, { kind: body?.kind as Kind, name: String(body?.name ?? "arquivo"), size: Number(body?.size), type: String(body?.type ?? "") });
    const put = await presignPut(requireR2(), r.key, r.size, r.type, 900);
    return NextResponse.json({ provider: "r2", reservationId: r.id, ref: `${R2_SCHEME}${r.key}`, uploadUrl: put.url, headers: put.headers, expiresAt: r.expiresAt });
  } catch (err) {
    return storageFailure(err);
  }
}
