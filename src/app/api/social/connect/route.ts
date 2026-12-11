import { NextResponse } from "next/server";
import { accountLimit, distinctAccounts, releaseConnection, reserveConnection } from "@/lib/social-limits";
import { connectUrl, directEnabled, listAccounts } from "@/lib/networks/hub";
import { isSocialPlatform } from "@/lib/zernio";
import { socialError, socialSession } from "../_shared";
import { contas } from "@/lib/plans";
import { networkStatus } from "@/lib/network-status";

/** Returns the network's official login page for this member (within the plan's account limit). */
export async function GET(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const url = new URL(req.url);
  const platform = url.searchParams.get("platform") ?? "";
  if (!isSocialPlatform(platform)) return NextResponse.json({ error: "Rede não suportada" }, { status: 400 });
  try {
    const [{ limit, plan }, all] = await Promise.all([accountLimit(g.session), listAccounts(g.session.uid)]);
    const accounts = distinctAccounts(all);
    // reconnecting an account whose authorization expired or was revoked never needs a new slot: it renews
    // the same account (with the plan full, this was blocked). A different account authorized there ends up
    // past the limit and does not publish.
    const reconnect = accounts.some((a) => a.platform === platform && a.healthy === false);
    // Beta: networks without a working integration are never offered (an expired account can still renew)
    const status = networkStatus(platform, { direct: directEnabled(platform), admin: g.session.role === "admin" });
    if (!status.connectable && !(reconnect && status.stage === "review"))
      return NextResponse.json({ error: status.note, code: "unavailable", kind: "rede", stage: status.stage }, { status: 409 });
    const slot = reconnect ? { ok: true as const, at: undefined } : await reserveConnection(g.session.uid, accounts.length, limit, platform);
    if (!slot.ok)
      return NextResponse.json(
        {
          error:
            slot.used >= slot.limit
              ? `Seu plano ${plan} permite ${contas(slot.limit)} conectadas e você já usa ${slot.used}. Desconecte uma conta ou faça upgrade em Planos.`
              : `Há uma conexão em andamento (aberta há pouco, talvez em outra aba). Conclua-a ou aguarde alguns minutos: seu plano ${plan} permite ${contas(slot.limit)}.`,
          code: "limit",
          kind: "plano",
          used: slot.used,
          limit: slot.limit,
        },
        { status: 402 },
      );
    try {
      return NextResponse.json({ url: await connectUrl(g.session.uid, platform, url.origin), provider: directEnabled(platform) ? "official" : "zernio", reconnect });
    } catch (err) {
      // the login page was never reached: the slot goes back (a retry must show the real error, not "in progress")
      if (slot.at) await releaseConnection(g.session.uid, platform, slot.at).catch(() => undefined);
      throw err;
    }
  } catch (err) {
    return socialError(err, g.session);
  }
}
