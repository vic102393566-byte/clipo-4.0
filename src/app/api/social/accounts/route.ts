import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { getSession } from "@/lib/session";
import { accountLimit, pendingConnections, usageOf } from "@/lib/social-limits";
import { disconnect, listAccounts } from "@/lib/zernio";
import { socialError, socialSession } from "../_shared";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo" || !env.zernioKey) return NextResponse.json({ configured: Boolean(env.zernioKey), demo: session.role === "demo", accounts: [] });
  try {
    const [accounts, { limit, plan }] = await Promise.all([listAccounts(session.uid), accountLimit(session)]);
    const pending = (await pendingConnections(session.uid, accounts.length).catch(() => [])).length;
    return NextResponse.json({ configured: true, demo: false, accounts, plan, ...usageOf(accounts.map((a) => a.id), limit, pending) });
  } catch (err) {
    return socialError(err, session);
  }
}

export async function DELETE(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Conta ausente" }, { status: 400 });
  try {
    await disconnect(g.session.uid, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return socialError(err, g.session);
  }
}
