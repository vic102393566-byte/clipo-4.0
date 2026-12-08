import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { userFolder } from "@/lib/folders";
import { safeGet, type SafeResponse } from "@/lib/safe-fetch";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";
import { deleteObject, putStream, putStreamMultipart } from "@/lib/r2";
import { commitServerUpload, countOps, dropReservation, R2_SCHEME, requireR2, reserve, StorageError, storageProvider, type Reservation } from "@/lib/storage";
import { NotAVideoError, sniffVideo } from "@/lib/video-sniff";
import { driveFileMeta, driveFileStream, DRIVE_FILE_ID, DriveError } from "@/lib/google-drive";

// Import without downloading by hand: the server copies an authorised video
// file straight into the member's private cloud folder (R2), then the editor
// opens it from there. Three ways in:
//   - a public link to the file (Google Drive, Dropbox, OneDrive, direct .mp4)
//   - a file chosen in the member's own Google Drive (official OAuth + Picker)
// Platforms that do not offer the file by link (YouTube, Instagram, TikTok…)
// are never scraped: the member gets the official way to get their original.

export const maxDuration = 300;
const LIMIT = 400 * 1024 * 1024;
const LIMIT_MB = LIMIT / 1048576;

type Normalized = { url: string; source: string } | { error: string };

// Platforms whose terms do not offer the video file by link: Clipo never scrapes them.
const PLATFORM_RULES: { re: RegExp; error: string }[] = [
  {
    re: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/,
    error: "O YouTube não permite importar vídeos por link. Se o vídeo é seu, baixe o original no YouTube Studio (Conteúdo → ⋮ → Baixar) e envie aqui, ou coloque o arquivo no seu Google Drive e importe por lá.",
  },
  {
    re: /(^|\.)(tiktok\.com)$/,
    error: "O TikTok não libera o arquivo por link. Use o vídeo original da sua galeria (ou salve pelo app do TikTok) e envie aqui, ou coloque no Google Drive e importe por lá.",
  },
  {
    re: /(^|\.)(instagram\.com|instagr\.am|threads\.net|threads\.com)$/,
    error: "O Instagram não libera o arquivo por link. Use o vídeo original da sua galeria (ou baixe seus dados pelo app do Instagram) e envie aqui.",
  },
  {
    re: /(^|\.)(facebook\.com|fb\.com|fb\.watch|kwai\.com|kw\.ai|twitter\.com|x\.com)$/,
    error: "Essa rede não libera o arquivo por link. Use o vídeo original do seu aparelho ou do Google Drive.",
  },
];

/** Hosts this importer can read directly (shown in the UI and used in errors). */
const SUPPORTED_SOURCES = "Google Drive, Dropbox, OneDrive ou um link direto para o arquivo (.mp4, .mov, .webm)";

function normalize(raw: string): Normalized {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { error: "Esse link não parece válido. Copie o link completo, começando com https://." };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return { error: "Use um link que comece com https://." };
  if (u.username || u.password) return { error: "Links com usuário e senha não são aceitos. Compartilhe o arquivo por link público." };
  const host = u.hostname.replace(/^www\./, "");
  const rule = PLATFORM_RULES.find((r) => r.re.test(host));
  if (rule) return { error: rule.error };
  if (host === "drive.google.com" || host === "docs.google.com") {
    if (/\/folders\//.test(u.pathname)) return { error: "Esse é o link de uma pasta. Abra o vídeo no Drive e copie o link do arquivo." };
    const id = u.pathname.match(/\/d\/([\w-]{10,})/)?.[1] ?? u.searchParams.get("id");
    if (!id || !DRIVE_FILE_ID.test(id)) return { error: "Não encontrei o arquivo nesse link do Drive. Abra o vídeo no Drive e use Compartilhar → Copiar link." };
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

function fileName(cd: string, fallback: string) {
  const m = cd.match(/filename\*=UTF-8''([^;]+)/i) ?? cd.match(/filename="?([^";]+)"?/i);
  let name = fallback;
  if (m) {
    try {
      name = decodeURIComponent(m[1]);
    } catch {
      name = m[1];
    }
  }
  if (!/\.(mp4|mov|m4v|webm|mkv)$/i.test(name)) name = `${name.replace(/\.[^.]{1,5}$/, "") || "video"}.mp4`;
  return name.replace(/[^\w.\-]+/g, "-").slice(-80);
}

const VIDEO_TYPE = /^video\/(mp4|quicktime|webm|x-matroska|x-m4v|3gpp)$/;

type Source = { body: ReadableStream<Uint8Array>; length: number; name: string; type: string; source: string; cancel: () => void };

/** Copies an already-opened video stream into the member's cloud folder, checked and capped. */
async function store(uid: string, src: Source) {
  if (src.length > LIMIT) {
    src.cancel();
    return NextResponse.json({ error: `O vídeo tem ${Math.round(src.length / 1048576)} MB. Pela importação, o limite é ${LIMIT_MB} MB por arquivo; envie direto do aparelho ou divida o vídeo.`, code: "too_large" }, { status: 413 });
  }
  let seen = 0;
  // why the stream was stopped (the upload's own error may only say "fetch failed")
  let stop: "not_video" | "too_large" | null = null;
  const counted = src.body
    .pipeThrough(sniffVideo(() => (stop = "not_video")))
    .pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, ctrl) {
          seen += chunk.byteLength;
          if (seen > LIMIT) {
            stop = "too_large";
            ctrl.error(new Error("Arquivo grande demais"));
          } else ctrl.enqueue(chunk);
        },
      }),
    );
  const contentType = VIDEO_TYPE.test(src.type) ? src.type : "video/mp4";
  const failure = (e: unknown) =>
    stop === "not_video" || e instanceof NotAVideoError
      ? NextResponse.json({ error: new NotAVideoError("Esse arquivo não é um vídeo que o Clipo consegue abrir (use MP4, MOV ou WebM).").message, code: "not_video" }, { status: 422 })
      : stop === "too_large"
        ? NextResponse.json({ error: `O vídeo passou do limite de ${LIMIT_MB} MB da importação.`, code: "too_large" }, { status: 413 })
        : NextResponse.json({ error: "Não foi possível copiar o vídeo para a sua nuvem agora. Tente de novo em alguns minutos.", code: "copy_failed" }, { status: 502 });

  if (storageProvider() === "r2") {
    // space reserved first (the real size when known, the import cap when the link does not say)
    let res: Reservation;
    try {
      res = await reserve(uid, { kind: "videos", name: `link-${src.name}`, size: src.length || LIMIT, type: contentType });
    } catch (e) {
      src.cancel();
      if (e instanceof StorageError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
      throw e;
    }
    try {
      if (src.length) {
        await putStream(requireR2(), res.key, counted, src.length, res.type);
        if (seen !== src.length) throw new Error("tamanho diferente");
      } else {
        const out = await putStreamMultipart(requireR2(), res.key, counted, res.type);
        await countOps(out.parts + 1, 0);
      }
      await commitServerUpload(res, seen);
      return NextResponse.json({ url: `${R2_SCHEME}${res.key}`, name: src.name, size: seen, contentType: res.type, source: src.source });
    } catch (e) {
      src.cancel();
      await deleteObject(requireR2(), res.key).catch(() => {});
      await dropReservation(res.id).catch(() => {});
      return failure(e);
    }
  }
  try {
    const blob = await put(`u/${userFolder(uid)}/videos/link-${src.name}`, counted, { access: "public", multipart: true, addRandomSuffix: true, contentType });
    return NextResponse.json({ url: blob.url, name: src.name, size: seen, contentType: blob.contentType, source: src.source });
  } catch (e) {
    src.cancel();
    return failure(e);
  }
}

/** A file the member picked in their own Google Drive (official OAuth, drive.file scope). */
async function fromDrive(uid: string, fileId: string, token: string) {
  if (!DRIVE_FILE_ID.test(fileId) || !/^[\w.\-~+/=]{20,4096}$/.test(token)) return NextResponse.json({ error: "Escolha o vídeo de novo no Google Drive." }, { status: 400 });
  try {
    const meta = await driveFileMeta(fileId, token);
    if (!/^video\//.test(meta.mimeType)) return NextResponse.json({ error: `"${meta.name}" não é um vídeo. Escolha um arquivo de vídeo no Drive.`, code: "not_video" }, { status: 422 });
    if (meta.size > LIMIT) return NextResponse.json({ error: `"${meta.name}" tem ${Math.round(meta.size / 1048576)} MB. Pela importação, o limite é ${LIMIT_MB} MB por arquivo.`, code: "too_large" }, { status: 413 });
    const r = await driveFileStream(fileId, token);
    return store(uid, { body: r.body, length: meta.size, name: fileName("", meta.name), type: meta.mimeType, source: "Google Drive", cancel: r.cancel });
  } catch (e) {
    if (e instanceof DriveError) return NextResponse.json({ error: e.message, code: "drive" }, { status: e.status });
    throw e;
  }
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sua sessão expirou. Entre de novo para continuar." }, { status: 401 });
  // importing brings in a new raw video: blocked when the trial ended or its 2 h are used
  const blocked = await trialGate(session);
  if (blocked) return blocked;
  if (session.role === "demo") return NextResponse.json({ error: "Importar pela nuvem está disponível para assinantes. Na demonstração, envie o arquivo do aparelho." }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { url?: string; drive?: { fileId?: string; token?: string } } | null;
  // the link is checked first: a YouTube/TikTok link gets the platform's explanation,
  // not a storage message that looks like a configuration problem
  const n = body?.drive ? null : normalize(String(body?.url ?? ""));
  if (n && "error" in n) return NextResponse.json({ error: n.error, code: "unsupported_link" }, { status: 422 });
  if (!storageProvider())
    return NextResponse.json(
      { error: "A importação pela nuvem não está disponível agora. Envie o arquivo do computador ou do celular, que funciona normalmente.", code: "storage_not_configured" },
      { status: 503 },
    );
  if (body?.drive) return fromDrive(session.uid, String(body.drive.fileId ?? ""), String(body.drive.token ?? ""));
  if (!n) return NextResponse.json({ error: "Cole o link do vídeo." }, { status: 400 });

  let r: SafeResponse;
  try {
    // the address is checked when the socket connects (no DNS-rebinding window), on every redirect
    r = await safeGet(n.url);
  } catch (e) {
    const blockedAddr = e instanceof Error && /não permitido/.test(e.message);
    return NextResponse.json({ error: blockedAddr ? "Esse endereço não pode ser importado." : "Não consegui abrir o link. Confira se ele está completo e público.", code: "fetch_failed" }, { status: 400 });
  }
  // refused below: stop the download instead of leaving the socket open
  const cancel = () => void r.body?.cancel().catch(() => {});
  const refuse = (error: string, status: number, code: string) => {
    cancel();
    return NextResponse.json({ error, code }, { status });
  };
  if (r.status === 401 || r.status === 403) return refuse("Esse arquivo é privado. Compartilhe como “Qualquer pessoa com o link” (ou use Importar do Google Drive) e tente de novo.", 400, "private");
  if (r.status === 404) return refuse("Arquivo não encontrado nesse link. Ele pode ter sido apagado ou movido.", 400, "not_found");
  if (r.status === 429) return refuse("O serviço do arquivo limitou os downloads agora (muitos acessos). Tente de novo mais tarde ou importe pelo Google Drive conectado.", 429, "rate_limited");
  if (!r.ok || !r.body) return refuse(`O link não respondeu como esperado (código ${r.status}). Confira se ele está público.`, 400, "bad_status");
  const type = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type.startsWith("text/html"))
    return refuse(
      n.source === "Google Drive"
        ? "O Google Drive não liberou o arquivo: ele precisa estar compartilhado como “Qualquer pessoa com o link”, ou o Drive bloqueou downloads por excesso de acessos. Você também pode usar Importar do Google Drive."
        : `Esse link abre uma página, não um arquivo de vídeo. Use ${SUPPORTED_SOURCES}.`,
      422,
      "not_file",
    );
  if (type && !type.startsWith("video/") && type !== "application/octet-stream" && type !== "binary/octet-stream") return refuse("Esse link não aponta para um arquivo de vídeo.", 422, "not_video");
  const length = Number(r.headers.get("content-length") ?? 0) || 0;
  const name = fileName(r.headers.get("content-disposition") ?? "", (() => {
    try {
      return decodeURIComponent(new URL(n.url).pathname.split("/").pop() ?? "");
    } catch {
      return "video";
    }
  })());
  return store(session.uid, { body: r.body, length, name, type, source: n.source, cancel });
}
