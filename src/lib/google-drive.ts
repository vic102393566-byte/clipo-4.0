import "server-only";

// Official Google Drive access for import: the member picks a file in the
// Google Picker, authorising only that file (scope drive.file, non-sensitive).
// The browser sends the file id and the short-lived access token it got from
// Google; the server reads the file from the Drive API with it, once, and
// never stores or logs the token. Only googleapis.com is called (fixed host:
// no user-supplied address, no SSRF surface).

export const DRIVE_FILE_ID = /^[\w-]{10,200}$/;

export class DriveError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const API = "https://www.googleapis.com/drive/v3/files";

function explain(status: number): DriveError {
  if (status === 401) return new DriveError("A autorização do Google Drive expirou. Escolha o vídeo de novo.", 401);
  if (status === 403) return new DriveError("O Google Drive não permitiu baixar esse arquivo (o dono pode ter bloqueado downloads). Escolha outro arquivo ou envie do aparelho.", 403);
  if (status === 404) return new DriveError("Arquivo não encontrado no seu Google Drive. Escolha o vídeo de novo.", 404);
  if (status === 429) return new DriveError("O Google Drive limitou os acessos agora. Tente de novo em alguns minutos.", 429);
  return new DriveError("O Google Drive não respondeu agora. Tente de novo em alguns minutos.", 502);
}

export type DriveMeta = { name: string; mimeType: string; size: number };

/** Name, type and size of the picked file (also checks the token can read it). */
export async function driveFileMeta(fileId: string, token: string): Promise<DriveMeta> {
  if (!DRIVE_FILE_ID.test(fileId)) throw new DriveError("Arquivo inválido.");
  const r = await fetch(`${API}/${fileId}?fields=name,mimeType,size,capabilities/canDownload&supportsAllDrives=true`, {
    headers: { authorization: `Bearer ${token}` },
    redirect: "error",
  }).catch(() => null);
  if (!r) throw new DriveError("Não foi possível falar com o Google Drive agora.", 502);
  if (!r.ok) throw explain(r.status);
  const j = (await r.json().catch(() => null)) as { name?: string; mimeType?: string; size?: string; capabilities?: { canDownload?: boolean } } | null;
  if (!j) throw new DriveError("O Google Drive respondeu de um jeito inesperado.", 502);
  if (j.capabilities?.canDownload === false) throw explain(403);
  return { name: String(j.name ?? "video.mp4").slice(0, 200), mimeType: String(j.mimeType ?? ""), size: Number(j.size ?? 0) || 0 };
}

/** The file's bytes, streamed (nothing kept in memory beyond what is being copied). */
export async function driveFileStream(fileId: string, token: string): Promise<{ body: ReadableStream<Uint8Array>; cancel: () => void }> {
  if (!DRIVE_FILE_ID.test(fileId)) throw new DriveError("Arquivo inválido.");
  const r = await fetch(`${API}/${fileId}?alt=media&supportsAllDrives=true`, { headers: { authorization: `Bearer ${token}` }, redirect: "follow" }).catch(() => null);
  if (!r) throw new DriveError("Não foi possível falar com o Google Drive agora.", 502);
  if (!r.ok || !r.body) {
    void r.body?.cancel().catch(() => {});
    throw explain(r.status);
  }
  const body = r.body;
  return { body, cancel: () => void body.cancel().catch(() => {}) };
}
