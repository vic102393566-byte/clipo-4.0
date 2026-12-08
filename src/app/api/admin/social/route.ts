import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getSession } from "@/lib/session";
import { buildAudit, ownersByFolder } from "@/lib/social-audit";
import { workspaceInventory, ZernioError } from "@/lib/zernio";

/**
 * Administrators only: read-only inventory of every profile and account in the
 * social integration's workspace (customers, admins, tests, old profiles), who
 * owns each one, what is billable and what looks orphaned or duplicated.
 * Nothing is disconnected or deleted here.
 */
export async function GET() {
  const session = await getSession();
  if (!session || session.role !== "admin") return NextResponse.json({ error: "Apenas administradores" }, { status: 403 });
  if (!env.zernioKey) return NextResponse.json({ error: "Integração de redes sem chave neste ambiente (ZERNIO_API_KEY)." }, { status: 503 });
  try {
    const [inv, owners] = await Promise.all([workspaceInventory(), ownersByFolder()]);
    return NextResponse.json(buildAudit(inv, owners), { headers: { "cache-control": "no-store" } });
  } catch (err) {
    const e = err instanceof ZernioError ? err : null;
    return NextResponse.json({ error: e?.message ?? "Falha ao ler a integração", detail: e?.detail }, { status: e?.status ?? 502 });
  }
}
