import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { isProjectId, MAX_PROJECT_SECONDS, meterProject, usageSummary, UsageLimitExceeded } from "@/lib/usage";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  return NextResponse.json(await usageSummary(session));
}

/**
 * Charges a project's video duration before it is processed on the device.
 * Idempotent per project: calling it again (retry, reprocess) never bills twice.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { seconds?: unknown; projectId?: unknown };
  const seconds = Math.min(MAX_PROJECT_SECONDS, Math.max(0, Number(body.seconds) || 0));
  if (!seconds) return NextResponse.json({ error: "Duração inválida" }, { status: 400 });
  if (!isProjectId(body.projectId)) return NextResponse.json({ error: "Projeto inválido" }, { status: 400 });
  try {
    await meterProject(session, body.projectId, seconds, "processing");
  } catch (err) {
    if (err instanceof UsageLimitExceeded) return NextResponse.json({ error: err.message, code: "limit", summary: err.summary }, { status: 402 });
    throw err;
  }
  return NextResponse.json(await usageSummary(session));
}
