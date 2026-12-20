import { NextResponse } from "next/server";
import { sandboxConnectUrl } from "@/lib/networks/hub";
import { tiktokSandboxEnabled } from "@/lib/networks/registry";
import { getSession } from "@/lib/session";
import { socialError } from "../../_shared";

// TikTok Sandbox login page, for administrators testing the integration before the app review.
// The official TikTok app, its tokens and the members' accounts are not touched: sandbox accounts
// are saved with their own prefix and owner index (lib/networks/store.ts).

export async function GET(req: Request) {
  // its own checks only: it does not depend on the partner integration or other networks being on
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const g = { session };
  if (g.session.role !== "admin") return NextResponse.json({ error: "Disponível só para administradores." }, { status: 403 });
  if (!tiktokSandboxEnabled()) return NextResponse.json({ error: "O Sandbox do TikTok não está configurado neste ambiente.", code: "not_configured" }, { status: 409 });
  try {
    return NextResponse.json({ url: await sandboxConnectUrl(g.session.uid, new URL(req.url).origin), provider: "sandbox" });
  } catch (err) {
    return socialError(err, g.session);
  }
}
