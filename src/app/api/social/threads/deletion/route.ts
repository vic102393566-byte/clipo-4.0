import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cred } from "@/lib/networks/credentials";
import { oauthOrigin } from "@/lib/networks/hub";
import { parseSignedRequest } from "@/lib/networks/meta-signed";
import { forgetOwner } from "@/lib/networks/store";

// Threads app settings: "Uninstall callback URL" and "Delete callback URL" (both may point here).
// Meta POSTs a signed_request (HMAC-SHA256 with the Threads app secret) naming the Threads profile id.
// Clipo forgets that Threads account and its encrypted tokens and answers with a status link and a
// confirmation code, as Meta requires.

export async function POST(req: Request) {
  const body = await req.formData().catch(() => null);
  const data = parseSignedRequest(String(body?.get("signed_request") ?? ""), cred("THREADS_APP_SECRET"));
  if (!data?.user_id || !/^\d+$/.test(String(data.user_id))) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  const removed = await forgetOwner("threads", String(data.user_id));
  const code = randomBytes(9).toString("hex");
  await db.put("threads-deletion", code, { at: new Date().toISOString(), removed });
  const url = `${oauthOrigin(new URL(req.url).origin)}/api/social/threads/deletion?codigo=${code}`;
  return NextResponse.json({ url, confirmation_code: code });
}

/** Human-readable status of a deletion request (the link Meta shows to the person). */
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("codigo") ?? "";
  const rec = /^[0-9a-f]{18}$/.test(code) ? await db.get<{ at: string; removed: number }>("threads-deletion", code) : null;
  const text = rec
    ? `Pedido ${code}: concluído em ${new Date(rec.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}. O Clipo apagou a autorização e os dados da conta do Threads ligada a você (${rec.removed} conta(s)). Vídeos e projetos da sua conta Clipo não são afetados; para apagá-los, use Configurações → Excluir conta ou escreva para o suporte.`
    : "Pedido de exclusão não encontrado. Confira o código recebido do Threads ou escreva para o suporte do Clipo.";
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Exclusão de dados — Clipo</title><body style="font-family:system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;line-height:1.6"><h1>Exclusão de dados do Threads</h1><p>${text.replace(/</g, "&lt;")}</p></body></html>`;
  return new Response(html, { status: rec ? 200 : 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
