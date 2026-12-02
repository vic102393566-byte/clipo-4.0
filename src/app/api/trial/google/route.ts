import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { verifyGoogleCredential } from "@/lib/google-id";
import { startTrialSession } from "@/lib/trial-session";

// Free trial with a Google account: Google already proved the e-mail.

export async function POST(req: Request) {
  if (!env.googleClientId) return NextResponse.json({ ok: false, error: "Login com Google ainda não foi configurado." }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as { credential?: unknown };
  if (typeof body.credential !== "string") return NextResponse.json({ ok: false, error: "Credencial do Google ausente." }, { status: 400 });
  const id = await verifyGoogleCredential(body.credential);
  if (id === "invalid") return NextResponse.json({ ok: false, error: "Não conseguimos validar sua conta Google. Tente de novo." }, { status: 401 });
  if (id === "unverified") return NextResponse.json({ ok: false, error: "Esta conta Google não tem e-mail verificado." }, { status: 403 });
  return startTrialSession(req, id.email, "google", { name: id.name, picture: id.picture });
}
