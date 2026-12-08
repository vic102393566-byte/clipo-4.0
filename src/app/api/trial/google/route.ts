import { NextResponse } from "next/server";
import { logLoginDiagnostic } from "@/lib/auth-diagnostics";
import { env } from "@/lib/env";
import { verifyGoogleCredential } from "@/lib/google-id";
import { signInIfMember } from "@/lib/member-login";
import { startTrialSession } from "@/lib/trial-session";

// Free trial with a Google account: Google already proved the e-mail.
// Admins and accounts with access are signed in normally; everyone else goes
// through the trial rules (one per person, device and network).

export async function POST(req: Request) {
  if (!env.googleClientId) {
    logLoginDiagnostic("google_client_id_missing", { route: "trial_google" });
    return NextResponse.json({ ok: false, error: "O login com Google não está disponível no momento. Entre com o código enviado ao seu e-mail." }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { credential?: unknown };
  if (typeof body.credential !== "string") return NextResponse.json({ ok: false, error: "Credencial do Google ausente." }, { status: 400 });
  const id = await verifyGoogleCredential(body.credential);
  if (id === "invalid") return NextResponse.json({ ok: false, error: "Não conseguimos validar sua conta Google. Tente de novo." }, { status: 401 });
  if (id === "unverified") return NextResponse.json({ ok: false, error: "Esta conta Google não tem e-mail verificado." }, { status: 403 });

  const member = await signInIfMember(id.email, "google", { name: id.name, picture: id.picture });
  if (member) return member;

  const res = await startTrialSession(req, id.email, "google", { name: id.name, picture: id.picture });
  const out = (await res.clone().json().catch(() => ({}))) as { code?: string };
  logLoginDiagnostic(res.ok ? "trial_started" : "trial_refused", { route: "trial_google", httpStatus: res.status, trialCode: out.code ?? null });
  return res;
}
