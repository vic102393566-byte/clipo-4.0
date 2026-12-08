import "server-only";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getSession, type Session } from "@/lib/session";
import { ZernioError } from "@/lib/zernio";

/** Session + configuration guard shared by the social routes. */
type Guard = { error: NextResponse } | { session: Session };

export async function socialSession(): Promise<Guard> {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Não autenticado" }, { status: 401 }) };
  if (session.role === "demo") return { error: NextResponse.json({ error: "Conecte suas redes com a sua conta de assinante — a demonstração não publica.", code: "demo" }, { status: 403 }) };
  if (!env.zernioKey) return { error: NextResponse.json({ error: "A publicação automática não está disponível no momento. Baixe o vídeo e publique pelo app da rede.", code: "not_configured" }, { status: 503 }) };
  return { session };
}

export function socialError(err: unknown) {
  const status = err instanceof ZernioError ? (err.status >= 400 && err.status < 600 ? err.status : 502) : 502;
  const message = err instanceof Error ? err.message : "Falha ao falar com as redes";
  return NextResponse.json({ error: message }, { status });
}
