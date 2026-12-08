import { publicError } from "@/lib/public-error";
import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { compose, ElevenError } from "@/lib/eleven";
import { env } from "@/lib/env";
import { userFolder } from "@/lib/folders";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 120;

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const limited = await aiRateLimit(session, "music");
  if (limited) return limited;
  if (!env.elevenKey) return NextResponse.json({ error: "A criação de trilhas com IA não está disponível no momento. Use uma das trilhas da biblioteca." }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { prompt?: string; seconds?: number } | null;
  const prompt = String(body?.prompt ?? "").trim().slice(0, 200);
  if (!prompt) return NextResponse.json({ error: "Descreva o clima da música" }, { status: 400 });
  const seconds = Math.min(60, Math.max(10, Number(body?.seconds) || 30));
  try {
    const audio = await compose(prompt, seconds);
    if (session.role !== "demo" && env.blobToken) {
      const blob = await put(`u/${userFolder(session.uid)}/audio/trilha.mp3`, new Blob([audio], { type: "audio/mpeg" }), { access: "public", addRandomSuffix: true, contentType: "audio/mpeg" });
      return NextResponse.json({ url: blob.url });
    }
    return NextResponse.json({ url: `data:audio/mpeg;base64,${Buffer.from(audio).toString("base64")}` });
  } catch (err) {
    const status = err instanceof ElevenError ? err.status : 502;
    return NextResponse.json({ ...publicError(err, "A criação de trilhas com IA não está disponível no momento. Use uma das trilhas da biblioteca.", session) }, { status: status >= 400 ? status : 502 });
  }
}
