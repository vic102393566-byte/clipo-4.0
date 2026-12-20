import "server-only";
import { cookies } from "next/headers";
import { revalidateSession } from "./access";
import { SESSION_COOKIE, SESSION_MAX_AGE, signSession, verifySession, type AuthMethod, type Session } from "./jwt";

export type { Session, Role } from "./jwt";

/** The signed session, only while the account still has access (re-checked on every request). */
export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  const session = await verifySession(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const verdict = await revalidateSession(session);
  return verdict.ok ? verdict.session : null;
}

export async function startSession(session: Session & { amr: AuthMethod }) {
  const token = await signSession(session);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function endSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function requireSession() {
  const s = await getSession();
  if (!s) throw new Response("Não autenticado", { status: 401 });
  return s;
}
