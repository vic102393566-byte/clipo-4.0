import "server-only";
import { NextResponse } from "next/server";
import { invalidateAccess } from "./access";
import { touchUser } from "./members";
import { startSession } from "./session";
import { activateTrial, clientIp, TRIAL_DEVICE_COOKIE } from "./trial";

/** Activates the trial for a proven e-mail and opens the session (shared by the code and Google flows). */
export async function startTrialSession(req: Request, email: string, via: "email" | "google", profile: { name?: string; picture?: string } = {}) {
  const device = readCookie(req, TRIAL_DEVICE_COOKIE);
  const result = await activateTrial(email, { ip: clientIp(req), device, via, name: profile.name });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.reason, code: result.code, upgrade: "/assinar" }, { status: 403 });
  invalidateAccess(email);
  const user = await touchUser({ email, name: profile.name ?? result.member.name, picture: profile.picture });
  await startSession({ uid: user.id, email: user.email, name: user.name, picture: user.picture, role: "member", amr: via === "google" ? "google" : "email_code" });
  const res = NextResponse.json({ ok: true, redirect: "/criar", trialEndsAt: result.endsAt });
  // marks this browser: a second trial from it is refused even with another e-mail
  res.cookies.set(TRIAL_DEVICE_COOKIE, result.device, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 400 * 86_400 });
  return res;
}

export function readCookie(req: Request, name: string) {
  const raw = req.headers.get("cookie") ?? "";
  const hit = raw.split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}
