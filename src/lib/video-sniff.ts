// What the first bytes of a file say it is. A link or a cloud file can claim
// "video/mp4" and be anything (HTML, an executable, an archive): the importer
// only keeps files whose own signature is a video container the editor opens.

export class NotAVideoError extends Error {}

/** MP4/MOV boxes that can open a file (ISO BMFF / QuickTime). */
const BOXES = new Set(["ftyp", "moov", "mdat", "free", "wide", "skip", "pnot"]);

/** "mp4" (MP4, MOV, M4V, 3GP), "webm" (WebM, MKV), or null when the bytes are not a video container. */
export function videoSignature(head: Uint8Array): "mp4" | "webm" | null {
  if (head.length >= 8) {
    const box = String.fromCharCode(head[4], head[5], head[6], head[7]);
    if (BOXES.has(box)) return "mp4";
  }
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return "webm";
  return null;
}

/**
 * Passes the stream through unchanged once its first bytes look like a video;
 * otherwise errors with NotAVideoError before anything is stored past the head.
 */
export function sniffVideo(onReject?: (e: NotAVideoError) => void): TransformStream<Uint8Array, Uint8Array> {
  let head: Uint8Array | null = new Uint8Array(0);
  const check = (ctrl: TransformStreamDefaultController<Uint8Array>) => {
    if (!head) return;
    if (!videoSignature(head)) {
      const e = new NotAVideoError("Esse arquivo não é um vídeo que o Clipo consegue abrir (use MP4, MOV ou WebM).");
      onReject?.(e);
      ctrl.error(e);
      head = null;
      return;
    }
    ctrl.enqueue(head);
    head = null;
  };
  return new TransformStream({
    transform(chunk, ctrl) {
      if (!head) return ctrl.enqueue(chunk);
      const joined = new Uint8Array(head.length + chunk.length);
      joined.set(head);
      joined.set(chunk, head.length);
      head = joined;
      if (head.length >= 12) check(ctrl);
    },
    flush(ctrl) {
      if (head) check(ctrl);
    },
  });
}
