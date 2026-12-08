import { publicError } from "@/lib/public-error";
import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { env } from "@/lib/env";
import { userFolder } from "@/lib/folders";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

/** Issues short-lived tokens so the browser uploads straight to Vercel Blob. */
export async function POST(req: Request) {
  if (!env.blobToken) return NextResponse.json({ error: "O envio para a nuvem não está disponível no momento. O vídeo continua no seu aparelho." }, { status: 503 });
  const body = (await req.json()) as HandleUploadBody;
  const session = await getSession();
  // client-token requests come from a member; Vercel's completion callback has no session
  if (session) {
    const blocked = await trialGate(session, { allowExhausted: true });
    if (blocked) return blocked;
  }
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!session) throw new Error("Não autenticado");
        if (session.role === "demo") throw new Error("A conta de demonstração não salva na nuvem");
        const folder = `u/${userFolder(session.uid)}/`;
        if (!pathname.startsWith(folder)) throw new Error("Caminho inválido");
        return {
          // explicit list: no SVG/HTML (they could carry scripts)
          allowedContentTypes: ["video/mp4", "video/quicktime", "video/webm", "video/x-matroska", "video/x-m4v", "video/3gpp", "image/jpeg", "image/png", "image/webp", "audio/mpeg", "audio/mp4", "audio/wav", "audio/webm"],
          maximumSizeInBytes: 4 * 1024 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ uid: session.uid }),
        };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ ...publicError(error, "Não foi possível enviar para a nuvem agora. Tente de novo em alguns minutos.") }, { status: 400 });
  }
}
