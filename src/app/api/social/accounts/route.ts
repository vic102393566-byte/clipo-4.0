import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { accountLimit, allowedIds, displayAccounts, distinctAccounts, pendingConnections, usageOf } from "@/lib/social-limits";
import { directEnabled, disconnect, listAccountsDetailed, socialAvailable } from "@/lib/networks/hub";
import { NETWORK_ORDER, networkStatus } from "@/lib/network-status";
import { tiktokSandboxEnabled } from "@/lib/networks/registry";
import type { Session } from "@/lib/jwt";

/** The real state of each network for this member (Beta transparency on the Conexões page). */
const networks = (s: Session) => Object.fromEntries(NETWORK_ORDER.map((p) => [p, networkStatus(p, { direct: directEnabled(p), admin: s.role === "admin" })]));
import { socialError, socialSession } from "../_shared";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  // TikTok Sandbox (test app) is offered only to administrators, and never in Production
  const sandbox = session.role === "admin" && tiktokSandboxEnabled() ? { tiktokSandbox: true, tiktokOfficial: directEnabled("tiktok") } : {};
  if (session.role === "demo" || !socialAvailable()) return NextResponse.json({ configured: socialAvailable(), demo: session.role === "demo", accounts: [], networks: networks(session), ...sandbox });
  try {
    const [{ accounts, partial }, { limit, plan }] = await Promise.all([listAccountsDetailed(session.uid), accountLimit(session)]);
    const distinct = distinctAccounts(accounts);
    const pending = (await pendingConnections(session.uid, distinct.length).catch(() => [])).length;
    const usage = usageOf(distinct.map((a) => a.id), limit, pending);
    const allowed = allowedIds(accounts, limit);
    // the same channel connected through Zernio and the official integration is shown (and offered for publishing) once
    const shown = displayAccounts(accounts);
    return NextResponse.json({ configured: true, demo: false, accounts: shown, plan, ...usage, overLimit: shown.filter((a) => !allowed.has(a.id)).map((a) => a.id), networks: networks(session), partial, ...sandbox });
  } catch (err) {
    const res = socialError(err, session);
    if (!("tiktokSandbox" in sandbox)) return res;
    // a partner-integration failure must not hide the admin's Sandbox button
    return NextResponse.json({ ...(await res.json()), ...sandbox }, { status: res.status });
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
