import "server-only";
import { NextResponse } from "next/server";
import { invalidateAccess } from "./access";
import { isAdminEmail } from "./admin-emails";
import { logLoginDiagnostic } from "./auth-diagnostics";
import { env } from "./env";
import { getMember, hasAccess, resolveAccess, touchUser, type Member } from "./members";
import { startSession } from "./session";

// The free-trial routes recognise administrators and paying subscribers, so a
// click on "teste grátis" never locks them out with "you already used the
// trial". Trial accounts are NOT recognised here: they keep getting the trial
// refusal on these routes (and sign in through the normal login), so nothing
// on the trial path can ever look like — or become — a second trial.

const isPaying = (m: Member | null) => hasAccess(m) && m!.status !== "trial";

/** Read-only check (no writes): admin or subscriber with access right now. */
export async function hasExistingAccess(email: string) {
  if (isAdminEmail(email, env.adminEmails)) return true;
  return isPaying(await getMember(email));
}

/**
 * Called once the e-mail is PROVEN (Google or code). Signs in admins and
 * paying subscribers normally and returns the response; returns null for
 * everyone else, so the caller applies the unchanged trial rules
 * (one per person, device and network).
 */
export async function signInIfMember(email: string, via: "google" | "email_code", profile: { name?: string; picture?: string } = {}) {
  if (!(await hasExistingAccess(email))) return null;
  const access = await resolveAccess(email, profile.name);
  if (!access.ok) return null;
  invalidateAccess(email);
  const user = await touchUser({ email, name: profile.name ?? access.member.name, picture: profile.picture });
  await startSession({ uid: user.id, email: user.email, name: user.name, picture: user.picture, role: access.role, amr: via });
  logLoginDiagnostic("trial_route_existing_access", { via, role: access.role, memberStatus: access.member.status });
  return NextResponse.json({ ok: true, redirect: "/dashboard", existing: true });
}
