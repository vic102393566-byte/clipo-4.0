import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { directEnabled, listAccounts, redirectUri } from "@/lib/networks/hub";
import { providerFor, tiktokSandbox, tiktokSandboxEnabled } from "@/lib/networks/registry";
import { readState } from "@/lib/networks/secure";
import { OwnedElsewhere, saveDirect } from "@/lib/networks/store";
import { DIRECT_PLATFORMS, NetworkError, PREFIX, SANDBOX_PREFIX, type DirectPlatform } from "@/lib/networks/types";
import { getSession } from "@/lib/session";
import { accountLimit } from "@/lib/social-limits";

export const maxDuration = 60;

/**
 * Short technical cause for administrators: the network's own error message and codes only.
 * Never the request (which carries the app secret and the code) and never a token.
 */
function adminCause(e: unknown) {
  const raw = e instanceof NetworkError ? (e.detail ?? e.message) : e instanceof Error ? e.message : "";
  let cause = raw;
  const json = raw.indexOf("{");
  if (json >= 0) {
    try {
      const err = (JSON.parse(raw.slice(json)) as { error?: { message?: string; code?: number; error_subcode?: number; type?: string } | string; error_description?: string }).error;
      if (err && typeof err === "object") cause = [err.message, err.type, err.code != null ? `código ${err.code}` : "", err.error_subcode ? `subcódigo ${err.error_subcode}` : ""].filter(Boolean).join(" · ");
    } catch {}
  }
  return cause.replace(/(access_token|client_secret|fb_exchange_token|code)=[^&\s"]+/gi, "$1=…").slice(0, 500);
}

/**
 * The network sends the member back here after its official login.
 * Checks: signed single-use state, same member as the session, the plan's limit
 * (again, at the moment of saving) and that the account is not another member's.
 * Tokens never reach the browser: they are encrypted and stored on the server.
 */
export async function GET(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const url = new URL(req.url);
  const raw = (await ctx.params).platform;
  if (!(DIRECT_PLATFORMS as string[]).includes(raw)) return NextResponse.redirect(new URL(`/conexoes?erro=nao_configurado&rede=${encodeURIComponent(raw)}`, url.origin), { status: 303 });
  const platform = raw as DirectPlatform;
  const back = (q: string) => NextResponse.redirect(new URL(`/conexoes?${q}`, url.origin), { status: 303 });
  const state = readState(url.searchParams.get("state") ?? "");
  // TikTok Sandbox: same return address, told apart by the signed state; administrators only, never Production
  const sandbox = state?.sandbox === true && platform === "tiktok";
  if (sandbox ? !tiktokSandboxEnabled() : !directEnabled(platform)) return back(`erro=nao_configurado&rede=${platform}`);
  if (url.searchParams.get("error")) return back(`erro=cancelado&rede=${platform}`);

  const session = await getSession();
  if (!session || session.role === "demo" || !state || state.uid !== session.uid || state.platform !== platform) return back("erro=sessao");
  if (sandbox && session.role !== "admin") return back("erro=sessao");
  const used = await db.get<{ uid: string; exp: number }>("net-state", state.nonce);
  if (!used || used.uid !== session.uid) return back("erro=sessao");
  await db.del("net-state", state.nonce); // single use

  const code = url.searchParams.get("code");
  if (!code) return back("erro=sessao");
  const provider = sandbox ? tiktokSandbox : providerFor(platform)!;
  const prefix = sandbox ? SANDBOX_PREFIX : PREFIX[platform];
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
        await saveDirect(session.uid, platform, who, tokens, { sandbox });
        saved++;
      } catch (e) {
        if (e instanceof OwnedElsewhere) return back(`erro=outra_conta&rede=${platform}`);
        throw e;
      }
    }
    return back(saved ? `conectado=${platform}` : `erro=nenhuma_conta&rede=${platform}`);
  } catch (e) {
    console.error("[oauth]", platform, e instanceof NetworkError ? `${e.code} ${e.detail ?? e.message}` : e);
    const reason: Record<string, string> = { scope: "permissao", no_channel: "sem_canal", no_instagram: "sem_instagram", no_page: "sem_pagina", app_credentials: "credenciais_app", redirect_mismatch: "retorno", code_invalid: "sessao" };
    const why = (e instanceof NetworkError && reason[e.code]) || "falha";
    // the owner sees the network's own reason on screen; members only the Portuguese explanation
    const extra = session.role === "admin" ? `&detalhe=${encodeURIComponent(adminCause(e))}` : "";
    return back(`erro=${why}&rede=${platform}${extra}`);
  }
}
