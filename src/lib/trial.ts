import "server-only";
import { createHmac, randomBytes } from "crypto";
import { db } from "./db";
import { getMember, normalizeEmail, setMemberStatus, type Member } from "./members";

// Free trial: 24 h from activation, 2 h of raw video, the basic plan's features,
// no card. One per person: the registry below is never deleted.

export const TRIAL_MS = 24 * 3_600_000;
export const TRIAL_SECONDS = 2 * 3600;
export const TRIAL_PLAN_NAME = "Teste grátis";
export const TRIAL_DEVICE_COOKIE = "clipo_td";
const IP_WINDOW_MS = 7 * 24 * 3_600_000;
const MAX_TRIALS_PER_IP = 2;

type TrialRecord = { email: string; canonical: string; startedAt: string; endsAt: string; via: "email" | "google"; ip?: string; device?: string };

/** Same inbox, different spellings: gmail ignores dots and "+tags"; most providers ignore "+tags". */
export function canonicalEmail(raw: string) {
  const email = normalizeEmail(raw);
  const at = email.lastIndexOf("@");
  if (at < 1) return email;
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  local = local.split("+")[0];
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com", "10minutemail.net", "tempmail.com",
  "temp-mail.org", "temp-mail.io", "tempmailo.com", "tempail.com", "yopmail.com", "yopmail.net", "trashmail.com", "getnada.com",
  "nada.email", "dispostable.com", "maildrop.cc", "throwawaymail.com", "fakeinbox.com", "mintemail.com", "emailondeck.com",
  "mohmal.com", "minuteinbox.com", "burnermail.io", "mailnesia.com", "spamgourmet.com", "mytemp.email", "tempr.email", "discard.email",
]);

export const isDisposable = (email: string) => {
  const domain = normalizeEmail(email).split("@")[1] ?? "";
  return [...DISPOSABLE].some((d) => domain === d || domain.endsWith(`.${d}`));
};

const hashIp = (ip: string) => createHmac("sha256", process.env.AUTH_SECRET ?? "clipo").update(`ip:${ip}`).digest("hex").slice(0, 32);

/** The client address as seen by the platform's proxy (first hop of x-forwarded-for). */
export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "").trim() || "unknown";
}

export type Eligibility = { ok: true } | { ok: false; reason: string; code: "member" | "used" | "disposable" | "ip" | "device" };

export async function trialEligibility(email: string, ctx: { ip: string; device?: string | null }, now = Date.now()): Promise<Eligibility> {
  const canonical = canonicalEmail(email);
  if (isDisposable(email)) return { ok: false, code: "disposable", reason: "Use um e-mail permanente para o teste grátis." };
  const member = (await getMember(email)) ?? (await getMember(canonical));
  if (member) {
    return member.status === "trial" || member.source === "trial"
      ? { ok: false, code: "used", reason: "Este e-mail já usou o teste grátis. Assine para continuar criando." }
      : { ok: false, code: "member", reason: "Este e-mail já tem uma conta no Clipo. Entre com ele." };
  }
  if (await db.get<TrialRecord>("trials", canonical)) return { ok: false, code: "used", reason: "Este e-mail já usou o teste grátis. Assine para continuar criando." };
  if (ctx.device && (await db.get("trial_devices", ctx.device))) {
    return { ok: false, code: "device", reason: "Este aparelho já usou um teste grátis. Assine para continuar criando." };
  }
  const ipDoc = await db.get<{ at: number[] }>("trial_ips", hashIp(ctx.ip));
  if (ctx.ip !== "unknown" && (ipDoc?.at ?? []).filter((t) => now - t < IP_WINDOW_MS).length >= MAX_TRIALS_PER_IP) {
    return { ok: false, code: "ip", reason: "Muitos testes grátis foram ativados nesta rede. Assine ou fale com o suporte." };
  }
  return { ok: true };
}

/** Activates the trial after the e-mail was proven (code or Google). Returns the device id to remember. */
export async function activateTrial(email: string, ctx: { ip: string; device?: string | null; via: TrialRecord["via"]; name?: string }, now = Date.now()) {
  const eligible = await trialEligibility(email, ctx, now);
  if (!eligible.ok) return eligible;
  const canonical = canonicalEmail(email);
  const device = ctx.device || randomBytes(16).toString("hex");
  const startedAt = new Date(now).toISOString();
  const endsAt = new Date(now + TRIAL_MS).toISOString();
  await db.put<TrialRecord>("trials", canonical, { email: normalizeEmail(email), canonical, startedAt, endsAt, via: ctx.via, ip: hashIp(ctx.ip), device });
  await db.put("trial_devices", device, { canonical, at: startedAt });
  const ipKey = hashIp(ctx.ip);
  const ipDoc = await db.get<{ at: number[] }>("trial_ips", ipKey);
  await db.put("trial_ips", ipKey, { at: [...(ipDoc?.at ?? []).filter((t) => now - t < IP_WINDOW_MS), now] });
  const member = await setMemberStatus(email, "trial", "trial_started", { name: ctx.name, plan: TRIAL_PLAN_NAME, source: "trial" }, `teste grátis até ${endsAt}`);
  member.accessUntil = endsAt;
  await db.put("members", member.email, member);
  return { ok: true as const, member, device, endsAt };
}

export type TrialState = { endsAt: string; expired: boolean; remainingMs: number };

/** Trial window of a member (null when the member is not on a trial). */
export function trialState(m: Member | null, now = Date.now()): TrialState | null {
  if (!m || m.status !== "trial") return null;
  const end = Date.parse(m.accessUntil ?? "");
  const endsAt = Number.isNaN(end) ? new Date(now).toISOString() : m.accessUntil!;
  const remainingMs = Number.isNaN(end) ? 0 : Math.max(0, end - now);
  return { endsAt, expired: remainingMs <= 0, remainingMs };
}
