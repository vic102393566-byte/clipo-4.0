import { NextResponse } from "next/server";
import { invalidateAccess } from "@/lib/access";
import { logLoginDiagnostic } from "@/lib/auth-diagnostics";
import { env } from "@/lib/env";
import { verifyGoogleCredential } from "@/lib/google-id";
import { resolveAccess, touchUser } from "@/lib/members";
import { startSession } from "@/lib/session";

export async function POST(req: Request) {
  if (!env.googleClientId) {
    logLoginDiagnostic("google_client_id_missing");
    return NextResponse.json({ ok: false, error: "O login com Google não está disponível no momento. Entre com o código enviado ao seu e-mail." }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { credential?: unknown };
  if (typeof body.credential !== "string") {
    return NextResponse.json({ ok: false, error: "Credencial do Google ausente." }, { status: 400 });
  }

  const id = await verifyGoogleCredential(body.credential);
  if (id === "invalid") return NextResponse.json({ ok: false, error: "Não conseguimos validar sua conta Google. Tente de novo." }, { status: 401 });
  if (id === "unverified") return NextResponse.json({ ok: false, error: "Esta conta Google não tem e-mail verificado." }, { status: 403 });
  const { email, name, picture } = id;

  const access = await resolveAccess(email, name);
  if (!access.ok) {
    logLoginDiagnostic("access_denied", { route: "auth_google", inAdminList: false, memberFound: access.status !== null, memberStatus: access.status });
    return NextResponse.json({ ok: false, error: access.reason, email, status: access.status }, { status: 403 });
  }

  invalidateAccess(email);
  const user = await touchUser({ email, name, picture });
  await startSession({ uid: user.id, email: user.email, name: user.name, picture: user.picture, role: access.role, amr: "google" });
  logLoginDiagnostic("login_ok", { route: "auth_google", role: access.role });
  return NextResponse.json({ ok: true, redirect: "/dashboard" });
}
