import { NextResponse } from "next/server";
import { getUser, normalizeEmail, touchUser, updateUser } from "@/lib/members";
import { getSession, startSession } from "@/lib/session";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const user = session.role === "demo" ? null : await getUser(session.uid);
  return NextResponse.json({ session, user });
}

export async function PATCH(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo") return NextResponse.json({ ok: true, demo: true });

  const body = (await req.json().catch(() => ({}))) as { name?: unknown; avatar?: unknown; email?: unknown };
  const patch: { name?: string; avatar?: string } = {};
  if (typeof body.name === "string" && body.name.trim().length >= 2) patch.name = body.name.trim().slice(0, 80);
  if (typeof body.avatar === "string") {
    if (body.avatar && (!body.avatar.startsWith("data:image/") || body.avatar.length > 180_000)) {
      return NextResponse.json({ error: "Imagem inválida ou grande demais." }, { status: 400 });
    }
    patch.avatar = body.avatar;
  }
  if (!(await getUser(session.uid))) await touchUser({ email: session.email, name: session.name, picture: session.picture });
  const user = await updateUser(session.uid, patch);
  if (patch.name && session.amr) await startSession({ ...session, amr: session.amr, name: patch.name });

  // e-mail change is a request: access stays bound to the purchase e-mail
  const emailRequest = typeof body.email === "string" && normalizeEmail(body.email) !== session.email ? normalizeEmail(body.email) : null;
  return NextResponse.json({ ok: true, user, emailRequest });
}
