import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { directEnabled, listAccounts, redirectUri } from "@/lib/networks/hub";
import { providerFor } from "@/lib/networks/registry";
import { readState } from "@/lib/networks/secure";
import { OwnedElsewhere, saveDirect } from "@/lib/networks/store";
import { NetworkError, PREFIX } from "@/lib/networks/types";
import { getSession } from "@/lib/session";
import { accountLimit } from "@/lib/social-limits";

export const maxDuration = 60;

/**
 * The network sends the member back here after its official login.
 * Checks: signed single-use state, same member as the session, the plan's limit
 * (again, at the moment of saving) and that the account is not another member's.
 * Tokens never reach the browser: they are encrypted and stored on the server.
 */
export async function GET(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const url = new URL(req.url);
  const platform = (await ctx.params).platform;
  const back = (q: string) => NextResponse.redirect(new URL(`/conexoes?${q}`, url.origin), { status: 303 });
  if (!directEnabled(platform)) return back(`erro=nao_configurado&rede=${platform}`);
  if (url.searchParams.get("error")) return back(`erro=cancelado&rede=${platform}`);

  const session = await getSession();
  const state = readState(url.searchParams.get("state") ?? "");
  if (!session || session.role === "demo" || !state || state.uid !== session.uid || state.platform !== platform) return back("erro=sessao");
  const used = await db.get<{ uid: string; exp: number }>("net-state", state.nonce);
  if (!used || used.uid !== session.uid) return back("erro=sessao");
  await db.del("net-state", state.nonce); // single use

  const code = url.searchParams.get("code");
  if (!code) return back("erro=sessao");
  const provider = providerFor(platform)!;
  const prefix = PREFIX[platform];
  try {
    const tokens = await provider.exchange({ code, redirectUri: redirectUri(url.origin, platform), verifier: state.verifier });
    const found = await provider.identities(tokens);
    const [{ limit }, accounts] = await Promise.all([accountLimit(session), listAccounts(session.uid)]);
    const have = new Set(accounts.map((a) => a.id));
    const fresh = found.filter((f) => !have.has(`${prefix}${f.externalId}`));
    const room = limit === null ? fresh.length : Math.max(0, limit - accounts.length);
    if (fresh.length && room === 0) {
      await provider.revoke?.(tokens).catch(() => {});
      return back(`erro=limite&rede=${platform}`);
    }
    let saved = 0;
    // reconnecting an account already here refreshes its tokens; new ones only up to the plan's limit
    for (const who of [...found.filter((f) => !fresh.includes(f)), ...fresh.slice(0, room)]) {
      try {
        await saveDirect(session.uid, platform, who, tokens);
        saved++;
      } catch (e) {
        if (e instanceof OwnedElsewhere) return back(`erro=outra_conta&rede=${platform}`);
        throw e;
      }
    }
    return back(saved ? `conectado=${platform}` : `erro=nenhuma_conta&rede=${platform}`);
  } catch (e) {
    console.error("[oauth]", platform, e instanceof NetworkError ? `${e.code} ${e.detail ?? e.message}` : e);
    const reason: Record<string, string> = { scope: "permissao", no_channel: "sem_canal", no_instagram: "sem_instagram", no_page: "sem_pagina" };
    return back(`erro=${(e instanceof NetworkError && reason[e.code]) || "falha"}&rede=${platform}`);
  }
}
