"use client";

import { cloudEnabled, uploadToCloud } from "./cloud";
import type { CaptionFont } from "./captions";
import { exportClip, fileNameFor, type ExportQuality } from "./export";
import { renderIsCurrent, renderSignature } from "./renderCache";
import { getFile } from "./store";
import type { Clip, Project } from "./types";

// Publishing needs the finished MP4 in the member's private cloud (Zernio
// fetches it through a temporary link). This makes sure it is there: a render
// already stored with the same settings is reused; otherwise the clip is
// rendered here in the browser and uploaded straight to R2. Nothing is saved
// to the device: downloading is a separate, optional action.

export type RenderStage = { step: "check" | "render" | "upload"; progress: number; label: string };

export type CloudRender = {
  url: string;
  sig: string;
  quality: ExportQuality;
  /** true when the stored file already matched the current edits */
  reused: boolean;
  /** the file this one replaces (to delete when nothing points at it any more) */
  previous?: string;
};

export class RenderUnavailable extends Error {}

export async function ensureCloudRender(opts: {
  project: Project;
  clip: Clip;
  fonts: Record<CaptionFont, string>;
  quality: ExportQuality;
  onStage?: (s: RenderStage) => void;
  signal?: AbortSignal;
}): Promise<CloudRender> {
  const { project, clip, fonts, quality, onStage, signal } = opts;
  onStage?.({ step: "check", progress: 0, label: "Verificando se o vídeo já está na nuvem" });
  const sig = await renderSignature(project, clip, quality);
  if (renderIsCurrent(clip, sig)) return { url: clip.exportUrl!, sig, quality, reused: true };
  if (!cloudEnabled()) throw new RenderUnavailable("A nuvem do Clipo não está disponível agora. Tente de novo em instantes.");

  const file = await getFile(project.id);
  if (!file)
    throw new RenderUnavailable(
      clip.exportUrl
        ? "Você mudou este corte depois de salvá-lo, e o vídeo original não está neste aparelho. Abra no aparelho onde enviou o vídeo para salvar a versão nova."
        : "O vídeo original não está neste aparelho. Abra o projeto no aparelho onde você enviou o vídeo.",
    );

  const blob = await exportClip({
    file,
    project,
    clip,
    fonts,
    quality,
    signal,
    onProgress: (p, label) => onStage?.({ step: "render", progress: p, label: label || "Renderizando" }),
  });
  if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
  onStage?.({ step: "upload", progress: 0, label: "Salvando na sua nuvem" });
  const url = await uploadToCloud("exports", `${project.id}-${clip.id}-${fileNameFor(clip)}`, blob, (p) => onStage?.({ step: "upload", progress: p, label: "Salvando na sua nuvem" }));
  return { url, sig, quality, reused: false, previous: clip.exportUrl && clip.exportUrl !== url ? clip.exportUrl : undefined };
}
