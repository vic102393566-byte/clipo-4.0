import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { accountLimit, allowedIds, distinctAccounts, pendingConnections, usageOf } from "@/lib/social-limits";
import { disconnect, listAccounts, socialAvailable } from "@/lib/networks/hub";
import { socialError, socialSession } from "../_shared";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo" || !socialAvailable()) return NextResponse.json({ configured: socialAvailable(), demo: session.role === "demo", accounts: [] });
  try {
    const [accounts, { limit, plan }] = await Promise.all([listAccounts(session.uid), accountLimit(session)]);
    const distinct = distinctAccounts(accounts);
    const pending = (await pendingConnections(session.uid, distinct.length).catch(() => [])).length;
    const usage = usageOf(distinct.map((a) => a.id), limit, pending);
    const allowed = allowedIds(accounts, limit);
    return NextResponse.json({ configured: true, demo: false, accounts, plan, ...usage, overLimit: accounts.filter((a) => !allowed.has(a.id)).map((a) => a.id) });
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
