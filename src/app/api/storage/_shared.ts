import "server-only";
import { NextResponse } from "next/server";
import type { Session } from "@/lib/jwt";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";
import { StorageError } from "@/lib/storage";

/** Signed-in, non-demo member whose plan allows cloud storage. */
export async function storageSession(): Promise<{ session: Session } | { error: NextResponse }> {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Não autenticado" }, { status: 401 }) };
  if (session.role === "demo") return { error: NextResponse.json({ error: "A conta de demonstração não salva na nuvem." }, { status: 403 }) };
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return { error: blocked };
  return { session };
}

export function storageFailure(err: unknown) {
  if (err instanceof StorageError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  console.error("storage error", err instanceof Error ? err.message : err);
  return NextResponse.json({ error: "Falha no armazenamento. Tente de novo." }, { status: 502 });
}
