// Picking when a post goes out: quick suggestions plus separate date and time
// fields (a single datetime-local box is hard to use on phones). Everything is
// in the device's time zone; the server receives an ISO instant.

export type Slot = { id: string; label: string; at: Date };

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-06" in local time. */
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "18:30" in local time. */
export const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Local date + time fields → a Date (null when incomplete or invalid). */
export function fromFields(date: string, time: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !t) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0, 0);
  // reject impossible dates that JS would roll over (31/02 → 03/03)
  if (d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
  return d;
}

/** At least one minute ahead (the server refuses the past). */
export const isFutureEnough = (d: Date | null, now = Date.now()) => !!d && d.getTime() >= now + 60_000;

function at(base: Date, addDays: number, h: number, m = 0) {
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Quick choices, all in the future: the usual best hours for short videos. */
export function quickSlots(now = new Date()): Slot[] {
  const inOneHour = new Date(now.getTime() + 3600_000);
  inOneHour.setMinutes(Math.ceil(inOneHour.getMinutes() / 15) * 15, 0, 0);
  const slots: Slot[] = [{ id: "1h", label: "Daqui a 1 hora", at: inOneHour }];
  for (const [id, label, days, h] of [
    ["today-12", "Hoje, 12:00", 0, 12],
    ["today-18", "Hoje, 18:00", 0, 18],
    ["today-21", "Hoje, 21:00", 0, 21],
    ["tomorrow-09", "Amanhã, 09:00", 1, 9],
    ["tomorrow-12", "Amanhã, 12:00", 1, 12],
    ["tomorrow-18", "Amanhã, 18:00", 1, 18],
  ] as const) {
    const d = at(now, days, h);
    if (d.getTime() > now.getTime() + 15 * 60_000) slots.push({ id, label, at: d });
  }
  return slots.slice(0, 5);
}

/** "sábado, 6 de dezembro, às 18:00" */
export function describeWhen(d: Date, locale = "pt-BR") {
  const day = d.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  return `${day}, às ${d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`;
}

/** Link to the month (and the post) on the Agenda. */
export function agendaHref(when: string | null, postId?: string) {
  const q = new URLSearchParams();
  const d = when ? new Date(when) : new Date();
  if (!Number.isNaN(d.getTime())) q.set("mes", `${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  if (postId) q.set("post", postId);
  return `/agenda?${q.toString()}`;
}

/** "2026-12" → first day of that month (local), or null. */
export function monthFromParam(v: string | null): Date | null {
  const m = v ? /^(\d{4})-(\d{2})$/.exec(v) : null;
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return new Date(Number(m[1]), month - 1, 1);
}
