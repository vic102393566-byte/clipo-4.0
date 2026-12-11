import { createHmac, randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sanitizeEvent, type StoredFeedback } from "@/lib/feedback";
import { getSession } from "@/lib/session";

/**
 * Anonymous feedback (lib/feedback.ts). Needs a session only to keep the endpoint from the open
 * internet; the stored events carry no member id, e-mail or content. Up to 20 events per call and
 * 120 per member per minute (counted under an HMAC of the id, overwritten each minute).
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  // the demonstration account would only add noise
  if (session.role === "demo") return new NextResponse(null, { status: 204 });
  const text = await req.text();
  if (text.length > 16_000) return NextResponse.json({ error: "Envio grande demais" }, { status: 413 });
  let body: { events?: unknown } | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Formato inválido" }, { status: 400 });
  }
  const events = (Array.isArray(body?.events) ? body.events : []).slice(0, 20).map(sanitizeEvent).filter((e): e is NonNullable<typeof e> => e !== null);
  if (!events.length) return new NextResponse(null, { status: 204 });

  const who = createHmac("sha256", process.env.AUTH_SECRET ?? "clipo").update(`fb:${session.uid}`).digest("hex").slice(0, 24);
  const minute = Math.floor(Date.now() / 60_000);
  const rate = await db.get<{ minute: number; n: number }>("fb-rate", who);
  const n = rate?.minute === minute ? rate.n : 0;
  if (n + events.length > 120) return NextResponse.json({ error: "Muitos envios. Tente daqui a pouco." }, { status: 429 });
  await db.put("fb-rate", who, { minute, n: n + events.length });

  const day = new Date().toISOString().slice(0, 10);
  await Promise.all(
    events.map((e) => {
      const id = `${day}-${randomBytes(6).toString("hex")}`;
      return db.put<StoredFeedback>("fb-events", id, { ...e, day, id });
    }),
  );
  return NextResponse.json({ ok: true, saved: events.length });
}
