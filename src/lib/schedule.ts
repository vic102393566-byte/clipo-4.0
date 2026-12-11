// Picking when a post goes out: quick suggestions plus separate date and time fields.
//
// Dates are typed and shown as DD/MM/AAAA and times as 24 h HH:MM, whatever the browser's
// language: the native date picker follows the browser locale (an English browser reads
// "08/12/2026" as August 12), which inverted day and month and refused future dates.
//
// The wall-clock fields are read in the member's time zone (America/Sao_Paulo by default,
// or the one chosen in Settings) and turned into an absolute instant (ISO "…Z") for the server.

export type Slot = { id: string; label: string; at: Date };

export const DEFAULT_TZ = "America/Sao_Paulo";

const pad = (n: number) => String(n).padStart(2, "0");

/** A real IANA zone this runtime knows ("America/Sao_Paulo", "Europe/Lisbon"). */
export function validZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const zoneOr = (tz: unknown) => (validZone(tz) ? tz : DEFAULT_TZ);

type Parts = { y: number; mo: number; d: number; h: number; mi: number };

/** Wall-clock parts of an instant in a zone. */
export function zonedParts(at: Date, tz = DEFAULT_TZ): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zoneOr(tz), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute) };
}

/** Offset of the zone at an instant, in ms (São Paulo: −3 h). */
function offsetMs(at: number, tz: string) {
  const p = zonedParts(new Date(at), tz);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi) - Math.floor(at / 60_000) * 60_000;
}

/** Wall-clock time in a zone → the absolute instant. */
export function fromZoned(y: number, mo: number, d: number, h: number, mi: number, tz = DEFAULT_TZ): Date {
  const zone = zoneOr(tz);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMs(guess, zone);
  const again = guess - offsetMs(t, zone); // daylight-saving edges
  if (again !== t) t = again;
  return new Date(t);
}

/** "08/12/2026" → { y: 2026, mo: 12, d: 8 } — always day first; impossible dates are refused. */
export function parseBrDate(s: string): { y: number; mo: number; d: number } | null {
  const m = /^\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})\s*$/.exec(s);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || y < 2000 || y > 2100) return null;
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) return null; // 31/02 is not 03/03
  return { y, mo, d };
}

/** "18:30", "18h30", "18h", "1830", "9:05" → { h, mi } (24 h). */
export function parseTime(s: string): { h: number; mi: number } | null {
  const m = /^\s*(\d{1,2})\s*(?:[:h]\s*(\d{2})?|(\d{2}))?\s*$/i.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2] ?? m[3] ?? 0);
  if (h > 23 || mi > 59) return null;
  return { h, mi };
}

/** "08/12/2026" of an instant, in the zone. */
export function brDate(at: Date, tz = DEFAULT_TZ) {
  const p = zonedParts(at, tz);
  return `${pad(p.d)}/${pad(p.mo)}/${p.y}`;
}
/** "18:30" of an instant, in the zone. */
export function brTime(at: Date, tz = DEFAULT_TZ) {
  const p = zonedParts(at, tz);
  return `${pad(p.h)}:${pad(p.mi)}`;
}
/** "08/12/2026 às 18:30" */
export const brDateTime = (at: Date, tz = DEFAULT_TZ) => `${brDate(at, tz)} às ${brTime(at, tz)}`;

/** Date (DD/MM/AAAA) + time fields in the member's zone → the instant (null when incomplete or invalid). */
export function fromFields(date: string, time: string, tz = DEFAULT_TZ): Date | null {
  const d = parseBrDate(date);
  const t = parseTime(time);
  if (!d || !t) return null;
  return fromZoned(d.y, d.mo, d.d, t.h, t.mi, tz);
}

/** Typing help: "08122026" → "08/12/2026" as the digits arrive. */
export function maskBrDate(v: string) {
  const n = v.replace(/\D/g, "").slice(0, 8);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4)].filter(Boolean).join("/");
}

/**
 * Typing help for the 24 h time field. Digits only, with the colon placed as they arrive
 * ("1830" → "18:30"); a separator the person typed ("9:05", "18h30") is respected, so deleting,
 * replacing or pasting one digit never wipes the others.
 */
export function maskTime(v: string, prev = "") {
  // Backspace right after the colon removes the colon only; the mask would put it back and the
  // field would look frozen, so the hour digit before it goes instead ("18:30" → "1:30")
  const colon = prev.indexOf(":");
  if (colon > 0 && colon < prev.length - 1 && !/[:hH.]/.test(v) && v === prev.slice(0, colon) + prev.slice(colon + 1)) v = `${prev.slice(0, colon - 1)}:${prev.slice(colon + 1)}`;
  const sep = /[:hH.]/.exec(v);
  if (sep) {
    const h = v.slice(0, sep.index).replace(/\D/g, "").slice(-2);
    const m = v.slice(sep.index + 1).replace(/\D/g, "").slice(0, 2);
    return `${h}:${m}`;
  }
  const d = v.replace(/\D/g, "").slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

/** At least one minute ahead (the server refuses the past). */
export const isFutureEnough = (d: Date | null, now = Date.now()) => !!d && d.getTime() >= now + 60_000;

/** The same wall-clock day + `addDays`, at h:m, in the zone. */
function at(now: Date, addDays: number, h: number, m: number, tz: string) {
  const p = zonedParts(now, tz);
  const day = new Date(Date.UTC(p.y, p.mo - 1, p.d + addDays));
  return fromZoned(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, m, tz);
}

/** Quick choices, all in the future: the usual best hours for short videos. */
export function quickSlots(now = new Date(), tz = DEFAULT_TZ): Slot[] {
  const inOneHour = new Date(Math.ceil((now.getTime() + 3600_000) / 900_000) * 900_000);
  const slots: Slot[] = [{ id: "1h", label: "Daqui a 1 hora", at: inOneHour }];
  for (const [id, label, days, h] of [
    ["today-12", "Hoje, 12:00", 0, 12],
    ["today-18", "Hoje, 18:00", 0, 18],
    ["today-21", "Hoje, 21:00", 0, 21],
    ["tomorrow-09", "Amanhã, 09:00", 1, 9],
    ["tomorrow-12", "Amanhã, 12:00", 1, 12],
    ["tomorrow-18", "Amanhã, 18:00", 1, 18],
  ] as const) {
    const d = at(now, days, h, 0, tz);
    if (d.getTime() > now.getTime() + 15 * 60_000) slots.push({ id, label, at: d });
  }
  return slots.slice(0, 5);
}

/** "terça-feira, 08/12/2026, às 18:00" */
export function describeWhen(d: Date, tz = DEFAULT_TZ) {
  const weekday = d.toLocaleDateString("pt-BR", { weekday: "long", timeZone: zoneOr(tz) });
  return `${weekday}, ${brDate(d, tz)}, às ${brTime(d, tz)}`;
}

/** "São Paulo (UTC−03:00)" */
export function zoneLabel(tz = DEFAULT_TZ, at = new Date()) {
  const zone = zoneOr(tz);
  const off = Math.round(offsetMs(at.getTime(), zone) / 60_000);
  const sign = off < 0 ? "−" : "+";
  const a = Math.abs(off);
  return `${zone.split("/").pop()!.replace(/_/g, " ")} (UTC${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)})`;
}

/** Link to the month (and the post) on the Agenda, in the member's zone. */
export function agendaHref(when: string | null, postId?: string, tz = DEFAULT_TZ) {
  const q = new URLSearchParams();
  const d = when ? new Date(when) : new Date();
  if (!Number.isNaN(d.getTime())) {
    const p = zonedParts(d, tz);
    q.set("mes", `${p.y}-${pad(p.mo)}`);
  }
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

/** Server side: only an absolute instant is accepted ("…Z" or "…-03:00"), never a bare wall time. */
export function parseInstant(v: unknown): Date | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
