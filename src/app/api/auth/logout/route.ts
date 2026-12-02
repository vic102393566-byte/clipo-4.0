import { NextResponse } from "next/server";
import { invalidateAccess } from "@/lib/access";
import { revokeMemberSessions } from "@/lib/members";
import { endSession, getSession } from "@/lib/session";

/**
 * Ends this browser's session. With `?todos=1` it also signs the account out of
 * every other device: all tokens signed until now stop working.
 */
export async function POST(req: Request) {
  if (new URL(req.url).searchParams.get("todos") === "1") {
    const session = await getSession();
    if (session && session.role !== "demo") {
      await revokeMemberSessions(session.email);
      invalidateAccess(session.email);
    }
  }
  await endSession();
  return NextResponse.redirect(new URL("/login", req.url), { status: 303 });
}
