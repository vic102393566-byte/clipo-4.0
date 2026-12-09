import "server-only";
import { db } from "./db";
import { getMember } from "./members";
import { accountsFor, planById, planFromName, type PlanId } from "./plans";
import type { Session } from "./jwt";
import { TRIAL_PLAN_NAME, TRIAL_SECONDS, trialState, type TrialState } from "./trial";

// Real metering: every second of audio we transcribe is counted per user and month.

type UsageDoc = { uid: string; month: string; seconds: number; events: { at: string; seconds: number; source: string }[] };

export function monthKey(d = new Date()) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function getUsage(uid: string, month = monthKey()) {
  return (await db.get<UsageDoc>("usage", `${uid}:${month}`)) ?? { uid, month, seconds: 0, events: [] };
}

export async function addUsage(uid: string, seconds: number, source: string) {
  const doc = await getUsage(uid);
  doc.seconds = Math.round((doc.seconds + seconds) * 10) / 10;
  doc.events = [{ at: new Date().toISOString(), seconds: Math.round(seconds), source }, ...doc.events].slice(0, 200);
  await db.put("usage", `${uid}:${doc.month}`, doc);
  return doc;
}

export async function planOf(session: Session): Promise<{ id: PlanId; unlimited: boolean; trial: TrialState | null; accounts: number | null }> {
  if (session.role === "admin") return { id: "agencia", unlimited: true, trial: null, accounts: null };
  if (session.role === "demo") return { id: "criador", unlimited: false, trial: null, accounts: planById("criador").accounts };
  const m = await getMember(session.email);
  const trial = trialState(m);
  // the trial has the basic plan's features; members who subscribed before the current terms keep their accounts
  const id: PlanId = trial ? "criador" : planFromName(m?.plan);
  return { id, unlimited: false, trial, accounts: trial ? planById("criador").accounts : accountsFor(id, m) };
}

// trial consumption lives apart from the monthly counter, so a member who subscribes starts clean
const trialKey = (uid: string) => `${uid}:trial`;
export async function getTrialUsage(uid: string) {
  return (await db.get<UsageDoc>("usage", trialKey(uid))) ?? { uid, month: "trial", seconds: 0, events: [] };
}
async function addTrialUsage(uid: string, seconds: number, source: string) {
  const doc = await getTrialUsage(uid);
  doc.seconds = Math.round((doc.seconds + seconds) * 10) / 10;
  doc.events = [{ at: new Date().toISOString(), seconds: Math.round(seconds), source }, ...doc.events].slice(0, 200);
  await db.put("usage", trialKey(uid), doc);
}

/** Records consumption in the right counter (trial or monthly). */
export async function recordUsage(session: Session, seconds: number, source: string, trial?: TrialState | null) {
  const t = trial === undefined ? (await planOf(session)).trial : trial;
  if (t) await addTrialUsage(session.uid, seconds, source);
  else await addUsage(session.uid, seconds, source);
}

export async function usageSummary(session: Session) {
  const plan = await planOf(session);
  const p = planById(plan.id);
  if (plan.trial) {
    const used = (await getTrialUsage(session.uid)).seconds;
    const remaining = plan.trial.expired ? 0 : Math.max(0, TRIAL_SECONDS - used);
    return {
      plan: p.id,
      planName: TRIAL_PLAN_NAME,
      unlimited: false,
      accounts: plan.accounts,
      usedSeconds: used,
      limitSeconds: TRIAL_SECONDS as number | null,
      remainingSeconds: remaining as number | null,
      periodEnd: plan.trial.endsAt,
      trial: { endsAt: plan.trial.endsAt, expired: plan.trial.expired, remainingMs: plan.trial.remainingMs, exhausted: remaining <= 0 } as TrialInfo | null,
    };
  }
  const usage = await getUsage(session.uid);
  const limitSeconds = plan.unlimited ? Number.POSITIVE_INFINITY : p.hours * 3600;
  const now = new Date();
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return {
    plan: p.id,
    planName: p.name,
    unlimited: plan.unlimited,
    accounts: plan.accounts,
    usedSeconds: usage.seconds,
    limitSeconds: plan.unlimited ? null : limitSeconds,
    remainingSeconds: plan.unlimited ? null : Math.max(0, limitSeconds - usage.seconds),
    periodEnd: periodEnd.toISOString(),
    trial: null as TrialInfo | null,
  };
}

export type TrialInfo = { endsAt: string; expired: boolean; remainingMs: number; exhausted: boolean };
export type UsageSummary = Awaited<ReturnType<typeof usageSummary>>;

// ---------------------------------------------------------------- per-project ledger
// Each project is charged once, on the server, for its video duration (the plan
// sells "hours of video per month"). The ledger makes every charge idempotent:
// retries, re-syncs and the transcription of the same audio never bill twice.

type Ledger = { charged: number; transcribed: number; at: string };

const ledgerCol = (uid: string) => `usage_projects:${uid}`;
/** Tolerance so rounding of the last chunk never blocks a member at the limit. */
const SLACK_SECONDS = 30;
export const MAX_PROJECT_SECONDS = 4 * 3600;

export class UsageLimitExceeded extends Error {
  constructor(public summary: UsageSummary) {
    super(limitMessage(summary));
  }
}

export function limitMessage(summary: Pick<UsageSummary, "trial">) {
  if (summary.trial?.expired) return "Seu teste grátis de 24 horas terminou. Assine um plano para continuar processando vídeos.";
  if (summary.trial) return "Você usou as 2 horas de vídeo do teste grátis. Assine um plano para continuar processando vídeos.";
  return "Você usou todas as horas do seu plano neste mês. Faça upgrade em Planos para continuar.";
}

export async function projectLedger(uid: string, projectId: string) {
  return db.get<Ledger>(ledgerCol(uid), projectId);
}

async function chargeTo(session: Session, projectId: string, target: (l: Ledger) => number, source: string, patch: (l: Ledger) => Partial<Ledger> = () => ({})) {
  const prev = (await projectLedger(session.uid, projectId)) ?? { charged: 0, transcribed: 0, at: new Date().toISOString() };
  const goal = Math.min(MAX_PROJECT_SECONDS, Math.max(0, target(prev)));
  const delta = Math.round(Math.max(0, goal - prev.charged) * 10) / 10;
  if (delta > 0) {
    const summary = await usageSummary(session);
    // an ended trial blocks any new processing; otherwise the plan's remaining hours (with a small slack)
    if (summary.trial?.expired) throw new UsageLimitExceeded(summary);
    const slack = summary.trial ? 0 : SLACK_SECONDS; // the trial's 2 h are exact
    if (summary.remainingSeconds !== null && summary.remainingSeconds + slack < delta) throw new UsageLimitExceeded(summary);
    await recordUsage(session, delta, source, summary.trial);
  }
  const next: Ledger = { ...prev, ...patch(prev), charged: Math.max(prev.charged, goal), at: new Date().toISOString() };
  await db.put(ledgerCol(session.uid), projectId, next);
  return { charged: delta, total: next.charged };
}

/** Charges a project up to `seconds` of video (only the part not charged yet). */
export function meterProject(session: Session, projectId: string, seconds: number, source: string) {
  return chargeTo(session, projectId, () => seconds, source);
}

/** Server transcription: the audio the server actually received is always covered. */
export function meterTranscription(session: Session, projectId: string, seconds: number, source: string) {
  return chargeTo(
    session,
    projectId,
    (l) => l.transcribed + seconds,
    source,
    (l) => ({ transcribed: l.transcribed + seconds }),
  );
}

/** Projects created before the ledger existed were billed by the old flow; never bill them again. */
export function ledgerApplies(createdAt: string | undefined) {
  const since = Date.parse(process.env.USAGE_LEDGER_SINCE ?? "2026-12-01T00:00:00Z");
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isNaN(t) || Number.isNaN(since) || t >= since;
}

export const isProjectId = (id: unknown): id is string => typeof id === "string" && /^p_[a-z0-9]{4,24}$/.test(id);
