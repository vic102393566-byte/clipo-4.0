import { NextResponse } from "next/server";
import { complete, R2_SCHEME } from "@/lib/storage";
import { storageFailure, storageSession } from "../_shared";

/** Step 2: confirms the object on R2 (real size) and counts it in the ledger. */
export async function POST(req: Request) {
  const g = await storageSession();
  if ("error" in g) return g.error;
  const body = (await req.json().catch(() => null)) as { reservationId?: string } | null;
  if (!body?.reservationId || typeof body.reservationId !== "string") return NextResponse.json({ error: "Envio inválido" }, { status: 400 });
  try {
    const obj = await complete(g.session.uid, body.reservationId);
    return NextResponse.json({ ref: `${R2_SCHEME}${obj.key}`, size: obj.size });
  } catch (err) {
    return storageFailure(err);
  }
}
