import { NextResponse } from "next/server";
import { isR2Ref, keyOfRef, removeObject } from "@/lib/storage";
import { getSession } from "@/lib/session";
import { storageFailure } from "./_shared";

/** Deletes one of the member's own files (and frees the space). Never another member's. */
export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo") return NextResponse.json({ error: "Indisponível na demonstração." }, { status: 403 });
  const ref = new URL(req.url).searchParams.get("ref") ?? "";
  if (!isR2Ref(ref)) return NextResponse.json({ error: "Arquivo inválido" }, { status: 400 });
  try {
    await removeObject(session.uid, keyOfRef(ref));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return storageFailure(err);
  }
}
