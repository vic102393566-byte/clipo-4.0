import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { userFolder } from "@/lib/folders";
import { safeGet, type SafeResponse } from "@/lib/safe-fetch";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";
import { deleteObject, putStream } from "@/lib/r2";
import { commitServerUpload, dropReservation, R2_SCHEME, requireR2, reserve, StorageError, storageProvider, type Reservation } from "@/lib/storage";

// "Paste a link": the server copies a public video file into the member's
// cloud folder, then the browser processes it like an upload.

export const maxDuration = 300;
const LIMIT = 400 * 1024 * 1024;

type Normalized = { url: string; source: string } | { error: string };

// Platforms whose terms do not offer the video file by link: Clipo never scrapes them.
// The creator downloads their own original from the official app or studio.
const PLATFORM_RULES: { re: RegExp; error: string }[] = [
  {
    re: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/,
    error: "O YouTube não permite baixar vídeos por link. No YouTube Studio, abra Conteúdo → ⋮ → Baixar e envie o arquivo aqui.",
  },
  {
    re: /(^|\.)(tiktok\.com)$/,
    error: "O TikTok não libera o arquivo por link. Salve o vídeo original pelo app do TikTok (ou o arquivo da sua galeria) e envie aqui.",
  },
  {
    re: /(^|\.)(instagram\.com|instagr\.am|threads\.net|threads\.com)$/,
    error: "O Instagram não libera o arquivo por link. Envie o arquivo original da sua galeria ou baixe seus dados pelo app do Instagram.",
  },
  {
    re: /(^|\.)(facebook\.com|fb\.com|fb\.watch|kwai\.com|kw\.ai|twitter\.com|x\.com)$/,
    error: "Essa rede não libera o arquivo por link. Baixe o vídeo original pelo app e envie o arquivo aqui.",
  },
];

/** Hosts this importer can read directly (shown in the UI and used in errors). */
const SUPPORTED_SOURCES = "Google Drive, Dropbox, OneDrive ou um link direto para o arquivo (.mp4, .mov, .webm)";

function normalize(raw: string): Normalized {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { error: "Esse link não parece válido." };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { error: "Use um link http(s)." };
  const host = u.hostname.replace(/^www\./, "");
  const rule = PLATFORM_RULES.find((r) => r.re.test(host));
  if (rule) return { error: rule.error };
  if (host === "drive.google.com" || host === "docs.google.com") {
    if (/\/folders\//.test(u.pathname)) return { error: "Esse é o link de uma pasta. Abra o vídeo no Drive e copie o link do arquivo." };
    const id = u.pathname.match(/\/d\/([\w-]{10,})/)?.[1] ?? u.searchParams.get("id");
    if (!id) return { error: "Não achei o arquivo nesse link do Drive." };
    return { url: `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, source: "Google Drive" };
  }
  if (host === "dropbox.com" || host.endsWith(".dropbox.com")) {
    u.searchParams.set("dl", "1");
    return { url: u.toString(), source: "Dropbox" };
  }
  if (host === "1drv.ms" || host.endsWith("onedrive.live.com")) {
    return { url: `https://api.onedrive.com/v1.0/shares/u!${Buffer.from(u.toString()).toString("base64").replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-")}/root/content`, source: "OneDrive" };
  }
  return { url: u.toString(), source: host };
}

function fileName(r: SafeResponse, url: string) {
  const cd = r.headers.get("content-disposition") ?? "";
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) ?? cd.match(/filename="?([^";]+)"?/i);
  let name = m ? decodeURIComponent(m[1]) : decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  if (!/\.(mp4|mov|m4v|webm|mkv)$/i.test(name)) name = `${name || "video"}.mp4`;
  return name.replace(/[^\w.\-]+/g, "-").slice(-80);
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  // importing brings in a new raw video: blocked when the trial ended or its 2 h are used
  const blocked = await trialGate(session);
  if (blocked) return blocked;
  if (session.role === "demo") return NextResponse.json({ error: "Importar por link usa a nuvem — disponível para assinantes." }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { url?: string } | null;
  // the link is checked first: a YouTube/TikTok link gets the platform's explanation,
  // not a storage message that looks like a configuration problem
  const n = normalize(String(body?.url ?? ""));
  if ("error" in n) return NextResponse.json({ error: n.error }, { status: 422 });
  if (!storageProvider())
    return NextResponse.json(
      {
        error: "A importação por link ainda não está ativa neste Clipo: falta o armazenamento na nuvem (Cloudflare R2 ou Vercel Blob). Envie o arquivo do computador ou do celular — funciona normalmente.",
        code: "storage_not_configured",
      },
      { status: 503 },
    );

  let r: SafeResponse;
  try {
    // the address is checked when the socket connects (no DNS-rebinding window)
    r = await safeGet(n.url);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Não consegui abrir o link" }, { status: 400 });
  }
  // refused below: stop the download instead of leaving the socket open
  const refuse = (error: string, status: number) => {
    void r.body?.cancel().catch(() => {});
    return NextResponse.json({ error }, { status });
  };
  if (!r.ok || !r.body) return refuse(`O link respondeu ${r.status}. Ele está público?`, 400);
  const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("text/html"))
    return refuse(
      n.source === "Google Drive"
        ? "O arquivo do Drive precisa estar compartilhado como “Qualquer pessoa com o link”."
        : `Esse link abre uma página, não um arquivo de vídeo. Use ${SUPPORTED_SOURCES}.`,
      422,
    );
  if (type && !type.startsWith("video/") && type !== "application/octet-stream" && type !== "binary/octet-stream") return refuse(`Esse link não é um vídeo (${type}).`, 422);
  const length = Number(r.headers.get("content-length") ?? 0);
  if (length > LIMIT) return refuse(`O vídeo tem ${Math.round(length / 1048576)} MB — o limite por link é ${LIMIT / 1048576} MB. Envie o arquivo direto.`, 413);

  let seen = 0;
  const counted = r.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctrl) {
        seen += chunk.byteLength;
        if (seen > LIMIT) ctrl.error(new Error("Arquivo grande demais"));
        else ctrl.enqueue(chunk);
      },
    }),
  );
  const name = fileName(r, n.url);
  const contentType = type.startsWith("video/") ? type : "video/mp4";

  // Cloudflare R2 (private): the space is reserved under the global cap first.
  // R2 needs the size up front, so a link without Content-Length is refused here.
  if (storageProvider() === "r2") {
    if (!length) return refuse("Esse link não informa o tamanho do arquivo. Baixe o vídeo e envie direto do aparelho.", 422);
    let res: Reservation;
    try {
      res = await reserve(session.uid, { kind: "videos", name: `link-${name}`, size: length, type: /^video\/(mp4|quicktime|webm|x-matroska|x-m4v|3gpp)$/.test(contentType) ? contentType : "video/mp4" });
    } catch (e) {
      if (e instanceof StorageError) return refuse(e.message, e.status);
      throw e;
    }
    try {
      await putStream(requireR2(), res.key, counted, length, res.type);
      if (seen !== length) throw new Error("tamanho diferente");
      await commitServerUpload(res, seen);
      return NextResponse.json({ url: `${R2_SCHEME}${res.key}`, name, size: seen, contentType: res.type, source: n.source });
    } catch (e) {
      await deleteObject(requireR2(), res.key).catch(() => {});
      await dropReservation(res.id).catch(() => {});
      return NextResponse.json({ error: e instanceof Error && /grande/.test(e.message) ? "O vídeo passou do limite de 400 MB." : "Não consegui copiar o vídeo para a nuvem." }, { status: 502 });
    }
  }
  try {
    const blob = await put(`u/${userFolder(session.uid)}/videos/link-${name}`, counted, {
      access: "public",
      multipart: true,
      addRandomSuffix: true,
      contentType,
    });
    return NextResponse.json({ url: blob.url, name, size: seen, contentType: blob.contentType, source: n.source });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error && /grande/.test(e.message) ? "O vídeo passou do limite de 400 MB." : "Não consegui copiar o vídeo para a nuvem." }, { status: 502 });
  }
}
