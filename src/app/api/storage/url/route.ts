import { NextResponse } from "next/server";
import { presignGet } from "@/lib/r2";
import { countOps, isR2Ref, keyOfRef, ownedObject, requireR2 } from "@/lib/storage";
import { getSession } from "@/lib/session";
import { storageFailure } from "../_shared";

/** A temporary (1 h) link to read one of the member's own files. Reading is allowed even after the trial ends. */
export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const ref = params.get("ref") ?? "";
  if (!isR2Ref(ref)) return NextResponse.json({ error: "Arquivo inválido" }, { status: 400 });
  try {
    const obj = await ownedObject(session.uid, keyOfRef(ref));
    const name = params.get("download") ? obj.key.split("/").pop() : undefined;
    const url = await presignGet(requireR2(), obj.key, 3600, name);
    await countOps(0, 1);
    return NextResponse.json({ url, expiresIn: 3600 }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return storageFailure(err);
  }
}
