import { NextResponse } from "next/server";
import { adminEmailsShape, isPreviewDeployment } from "@/lib/auth-diagnostics";
import { getUser, normalizeEmail, touchUser, updateUser } from "@/lib/members";
import { getSession, startSession } from "@/lib/session";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const user = session.role === "demo" ? null : await getUser(session.uid);
  return NextResponse.json({ session, user, access: accessCheck(session.role) });
}

/**
 * Self-check for the owner: "am I an administrator in THIS deployment?".
 * The role is the one decided on the server from ADMIN_EMAILS for this very
 * request. On Preview deployments only, a non-admin also sees the SHAPE of
 * ADMIN_EMAILS (defined? how many entries?) — never an address or a value —
 * so a variable missing from this environment or branch is easy to spot.
 */
function accessCheck(role: string) {
  const admin = role === "admin";
  const base = {
    role,
    admin,
    note: admin
      ? "Conta administradora: acesso total, sem teste grátis e sem cobrança."
      : role === "demo"
        ? "Conta de demonstração."
        : "Conta de cliente: acesso pelo plano ou pelo teste grátis. Se este é o e-mail do proprietário, ele não está em ADMIN_EMAILS neste ambiente.",
  };
  if (admin || !isPreviewDeployment()) return base;
  const shape = adminEmailsShape();
  return { ...base, preview: { adminEmailsDefined: shape.defined && !shape.empty, adminEmailsEntries: shape.entries, ignoredTokens: shape.ignoredTokens, similarVariableNames: shape.similarNames } };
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
