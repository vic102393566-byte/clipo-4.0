import "server-only";
import { NextResponse } from "next/server";
import { socialAvailable } from "@/lib/networks/hub";
import { NetworkError } from "@/lib/networks/types";
import { getSession, type Session } from "@/lib/session";
import { socialErrorKind } from "@/lib/social-errors";
import { ZernioError } from "@/lib/zernio";

/** Session + configuration guard shared by the social routes. */
type Guard = { error: NextResponse } | { session: Session };

export async function socialSession(): Promise<Guard> {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Não autenticado" }, { status: 401 }) };
  if (session.role === "demo") return { error: NextResponse.json({ error: "Conecte suas redes com a sua conta de assinante — a demonstração não publica.", code: "demo" }, { status: 403 }) };
  if (!socialAvailable()) return { error: NextResponse.json({ error: "A publicação automática não está disponível no momento. Baixe o vídeo e publique pelo app da rede.", code: "not_configured", kind: "configuracao" }, { status: 503 }) };
  return { session };
}

/**
 * Errors of the social routes, in Portuguese. "limit" (402) is the member's Clipo
 * plan; "provider_capacity" (503) is Clipo's own integration account — the member
 * is never told to add a card anywhere. Administrators also get the raw detail.
 */
export function socialError(err: unknown, session?: Pick<Session, "role"> | null) {
  if (err instanceof ZernioError || err instanceof NetworkError) {
    const status = err.status >= 400 && err.status < 600 ? err.status : 502;
    if (err.code === "provider_capacity" || err.code === "provider_auth" || err.code === "not_configured") console.error("[social]", err.code, err.detail ?? "");
    return NextResponse.json({ error: err.message, code: err.code, kind: socialErrorKind(err.code, err.detail), ...(session?.role === "admin" && err.detail ? { detail: err.detail } : {}) }, { status });
  }
  console.error("[social]", err);
  return NextResponse.json({ error: "Não foi possível falar com as redes agora. Tente de novo em alguns minutos.", code: "upstream", kind: "rede" }, { status: 502 });
}
