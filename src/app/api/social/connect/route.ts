import { NextResponse } from "next/server";
import { accountLimit, reserveConnection } from "@/lib/social-limits";
import { connectUrl, isSocialPlatform, listAccounts } from "@/lib/zernio";
import { socialError, socialSession } from "../_shared";

/** Returns the network's official login page for this member (within the plan's account limit). */
export async function GET(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const url = new URL(req.url);
  const platform = url.searchParams.get("platform") ?? "";
  if (!isSocialPlatform(platform)) return NextResponse.json({ error: "Rede não suportada" }, { status: 400 });
  const back = `${url.origin}/conexoes?conectado=${platform}`;
  try {
    const [{ limit, plan }, accounts] = await Promise.all([accountLimit(g.session), listAccounts(g.session.uid)]);
    const slot = await reserveConnection(g.session.uid, accounts.length, limit, platform);
    if (!slot.ok)
      return NextResponse.json(
        {
          error:
            slot.used >= slot.limit
              ? `Seu plano ${plan} permite ${slot.limit} contas conectadas e você já usa ${slot.used}. Desconecte uma conta ou faça upgrade em Planos.`
              : `Há uma conexão em andamento (aberta há pouco, talvez em outra aba). Conclua-a ou aguarde alguns minutos: seu plano ${plan} permite ${slot.limit} contas.`,
          code: "limit",
          used: slot.used,
          limit: slot.limit,
        },
        { status: 402 },
      );
    return NextResponse.json({ url: await connectUrl(g.session.uid, platform, back) });
  } catch (err) {
    return socialError(err, g.session);
  }
}
