import { publicError } from "@/lib/public-error";
import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { accountPlan, ElevenError, listVoices, mp3Seconds, speak } from "@/lib/eleven";
import { env } from "@/lib/env";
import { userFolder } from "@/lib/folders";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (!env.elevenKey) return NextResponse.json({ enabled: false, voices: [] });
  try {
    const [voices, plan] = await Promise.all([listVoices(), accountPlan().catch(() => null)]);
    return NextResponse.json({ enabled: true, voices, music: !!plan && plan.tier !== "free", credits: plan ? { used: plan.used, limit: plan.limit } : null });
  } catch (err) {
    return NextResponse.json({ enabled: false, voices: [], ...publicError(err, "A narração com IA não está disponível no momento.") });
  }
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const limited = await aiRateLimit(session, "voice");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { text?: string; voiceId?: string } | null;
  const text = String(body?.text ?? "").trim().slice(0, 220);
  if (!text || !body?.voiceId) return NextResponse.json({ error: "Texto e voz são obrigatórios" }, { status: 400 });
  try {
    const audio = await speak(text, body.voiceId);
    const duration = Math.round(mp3Seconds(audio.byteLength) * 10) / 10;
    // members keep it in their cloud; the demo gets it inline
    if (session.role !== "demo" && env.blobToken) {
      const blob = await put(`u/${userFolder(session.uid)}/audio/voz.mp3`, new Blob([audio], { type: "audio/mpeg" }), { access: "public", addRandomSuffix: true, contentType: "audio/mpeg" });
      return NextResponse.json({ url: blob.url, duration });
    }
    return NextResponse.json({ url: `data:audio/mpeg;base64,${Buffer.from(audio).toString("base64")}`, duration });
  } catch (err) {
    const status = err instanceof ElevenError ? err.status : 502;
    return NextResponse.json({ ...publicError(err, "A narração com IA não respondeu agora. Tente de novo em alguns minutos.", session) }, { status: status >= 400 ? status : 502 });
  }
}
