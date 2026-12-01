import { NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { invalidateAccess } from "@/lib/access";
import { env } from "@/lib/env";
import { resolveAccess, touchUser } from "@/lib/members";
import { startSession } from "@/lib/session";

const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export async function POST(req: Request) {
  if (!env.googleClientId) {
    return NextResponse.json({ ok: false, error: "Login com Google ainda não foi configurado." }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { credential?: unknown };
  if (typeof body.credential !== "string") {
    return NextResponse.json({ ok: false, error: "Credencial do Google ausente." }, { status: 400 });
  }

  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(body.credential, GOOGLE_JWKS, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.googleClientId,
    }));
  } catch {
    return NextResponse.json({ ok: false, error: "Não conseguimos validar sua conta Google. Tente de novo." }, { status: 401 });
  }

  const email = typeof payload.email === "string" ? payload.email : "";
  if (!email || payload.email_verified === false) {
    return NextResponse.json({ ok: false, error: "Esta conta Google não tem e-mail verificado." }, { status: 403 });
  }

  const name = typeof payload.name === "string" ? payload.name : undefined;
  const picture = typeof payload.picture === "string" ? payload.picture : undefined;
  const access = await resolveAccess(email, name);
  if (!access.ok) {
    return NextResponse.json({ ok: false, error: access.reason, email, status: access.status }, { status: 403 });
  }

  invalidateAccess(email);
  const user = await touchUser({ email, name, picture });
  await startSession({ uid: user.id, email: user.email, name: user.name, picture: user.picture, role: access.role });
  return NextResponse.json({ ok: true, redirect: "/dashboard" });
}
