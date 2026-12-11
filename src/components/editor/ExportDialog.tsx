"use client";

import { adjustments, clipContext, errorEvent } from "@/lib/feedback";
import { sendFeedback } from "@/lib/feedback-client";
import { userMessage } from "@/lib/user-error";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle, CloudCheck, CloudArrowUp, DownloadSimple, Export, ShareNetwork, WarningCircle, X } from "@phosphor-icons/react";
import type { CaptionFont } from "@/engine/captions";
import { cloudEnabled, resolveCloudUrl, uploadToCloud } from "@/engine/cloud";
import { exportClip, fileNameFor, type ExportQuality } from "@/engine/export";
import { keepScreenOn } from "@/lib/device";
import { renderIsCurrent, renderSignature } from "@/engine/renderCache";
import { getFile } from "@/engine/store";
import type { Clip, Project } from "@/engine/types";
import { askPermission, notify } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { PublishPanel, type PublishedInfo } from "./PublishPanel";
import { QualityPicker, useQualityOptions } from "./QualityPicker";
import { estimateMb, outputFps } from "@/engine/quality";

export function ExportDialog({
  open,
  onClose,
  project,
  clip,
  fonts,
  onDone,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  clip: Clip;
  fonts: Record<CaptionFont, string> | null;
  /** rendered (and, with a cloud, saved there with the settings it was made from) */
  onDone: (exportUrl?: string, render?: { sig: string; quality: ExportQuality }) => void;
  onPublished?: (when: string | null, platforms: string[], post?: PublishedInfo) => void;
}) {
  const qo = useQualityOptions(project, clip);
  const [chosen, setQuality] = useState<ExportQuality | null>(null);
  // the member's pick, else the last one used for this clip, else the best the plan and the source allow
  const quality = qo.pick(chosen ?? clip.exportQuality);
  const [state, setState] = useState<"idle" | "running" | "done" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState("");
  const [eta, setEta] = useState<number | null>(null);
  const [result, setResult] = useState<{ url: string; blob: Blob } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // the screen stays on while the video is generated: on phones a locked screen or another app pauses
  // the page and the export stops
  useEffect(() => (state === "running" ? keepScreenOn() : undefined), [state]);
  const [cloud, setCloud] = useState<{ status: "off" | "uploading" | "done" | "error"; progress: number; url?: string; error?: string }>({ status: "off", progress: 0 });
  const abortRef = useRef<AbortController | null>(null);
  const started = useRef(0);
  const sigRef = useRef<string | null>(null);
  // a file already in the cloud with exactly these edits and quality: download it, no new render
  const [cloudCurrent, setCloudCurrent] = useState(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void renderSignature(project, clip, quality).then((sig) => alive && setCloudCurrent(renderIsCurrent(clip, sig)));
    return () => {
      alive = false;
    };
  }, [open, project, clip, quality]);

  async function downloadFromCloud(url: string) {
    // a temporary link answered as "attachment": the browser saves the file in Downloads itself
    const link = await resolveCloudUrl(url, true);
    const a = document.createElement("a");
    a.href = link;
    a.rel = "noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      if (result) URL.revokeObjectURL(result.url);
      // reset after the close (a microtask: no state change inside the effect body)
      void Promise.resolve().then(() => {
        setState("idle");
        setProgress(0);
        setError(null);
        setResult(null);
        setCloud({ status: "off", progress: 0 });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function saveToCloud(blob: Blob) {
    if (!cloudEnabled()) return;
    setCloud({ status: "uploading", progress: 0 });
    try {
      const url = await uploadToCloud("exports", `${project.id}-${clip.id}-${fileNameFor(clip)}`, blob, (p) => setCloud({ status: "uploading", progress: p }));
      setCloud({ status: "done", progress: 1, url });
      onDone(url, sigRef.current ? { sig: sigRef.current, quality } : undefined);
    } catch (err) {
      setCloud({ status: "error", progress: 0, error: err instanceof Error ? userMessage(err, "Não foi possível salvar na nuvem.") : undefined });
    }
  }

  async function run() {
    if (!fonts) return;
    setState("running");
    setError(null);
    void askPermission();
    started.current = performance.now();
    setEta(null);
    // what this render is made from, taken before it starts (edits may change meanwhile)
    sigRef.current = await renderSignature(project, clip, quality);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const file = await getFile(project.id);
      if (!file) throw new Error("O vídeo original não está neste aparelho.");
      const blob = await exportClip({
        file,
        project,
        clip,
        fonts,
        quality,
        signal: ac.signal,
        onProgress: (p, l) => {
          setProgress(p);
          setLabel(l);
          // time left is estimated here (not during render) from the elapsed time
          const elapsed = (performance.now() - started.current) / 1000;
          setEta(p > 0.05 ? Math.max(0, elapsed / p - elapsed) : null);
        },
      });
      setResult({ blob, url: URL.createObjectURL(blob) });
      setState("done");
      notify("export", "Exportação concluída", clip.title);
      // anonymous: style, mode and which kinds of manual adjustment (never the content)
      sendFeedback({ t: "export", q: quality, adj: adjustments(clip), ...clipContext(project, clip) });
      onDone();
      void saveToCloud(blob);
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setState("idle");
        return;
      }
      setError(userMessage(e, "Falha ao exportar."));
      sendFeedback(errorEvent("export", e));
      setState("error");
    }
  }

  async function share() {
    if (!result) return;
    const f = new File([result.blob], fileNameFor(clip), { type: "video/mp4" });
    try {
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: clip.title });
    } catch {}
  }

  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const videoUrl = cloud.url ?? clip.exportUrl ?? null;

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-end bg-black/60 backdrop-blur-sm sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Exportar corte"
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-line-2 bg-surface p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:rounded-[28px]"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow mb-1">Exportar · {clip.edits.format}</p>
                <h2 className="text-xl font-bold tracking-[-0.03em]">{clip.title}</h2>
              </div>
              <button type="button" onClick={onClose} className="btn btn-soft btn-icon btn-sm shrink-0" aria-label="Fechar">
                <X className="size-4" />
              </button>
            </div>

            {state === "idle" && (
              <>
                <p className="mt-4 text-sm text-ink-3">
                  O vídeo é renderizado aqui no seu navegador, sem fila.{cloudEnabled() ? " Depois ele fica guardado na sua nuvem do Clipo para publicar e baixar de qualquer aparelho." : ""}
                </p>
                <div className="mt-5">
                  <QualityPicker options={qo.options} value={quality} onChange={setQuality} native={qo.native} />
                  <p className="mt-1 text-xs text-ink-4">Arquivo estimado: ~{estimateMb(quality, outputFps(project.file.fps), Math.max(1, clip.end + clip.edits.trimEnd - clip.start - clip.edits.trimStart))} MB · mantém a taxa de quadros do original</p>
                </div>
                {cloudCurrent && clip.exportUrl ? (
                  <>
                    <button type="button" onClick={() => void downloadFromCloud(clip.exportUrl!)} className="btn btn-primary btn-lg mt-5 w-full">
                      <DownloadSimple weight="bold" className="size-5" /> Baixar MP4 já pronto ({quality}p)
                    </button>
                    <p className="mt-2 text-center text-xs text-ink-4">Este corte já está salvo na sua nuvem com estas edições — não precisa renderizar de novo.</p>
                  </>
                ) : (
                  <button type="button" onClick={run} disabled={!fonts} className="btn btn-primary btn-lg mt-5 w-full">
                    <Export weight="bold" className="size-5" /> Exportar MP4
                  </button>
                )}
                {clip.exportUrl && !cloudCurrent && (
                  <button
                    type="button"
                    onClick={() => {
                      // private R2 files open through a temporary signed link
                      const tab = window.open("", "_blank");
                      if (tab) tab.opener = null;
                      resolveCloudUrl(clip.exportUrl!, true)
                        .then((u) => {
                          if (tab) tab.location.href = u;
                          else window.open(u, "_blank", "noreferrer");
                        })
                        .catch(() => tab?.close());
                    }}
                    className="btn btn-ghost btn-sm mt-2 w-full"
                  >
                    <CloudCheck className="size-4" /> Abrir a versão salva antes das últimas mudanças
                  </button>
                )}
              </>
            )}

            {state === "running" && (
              <div className="mt-6">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-ink-2">{label || "Preparando"}</span>
                  <span className="font-mono text-ink-3">{Math.round(progress * 100)}%</span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-3">
                  <motion.div className="h-full rounded-full bg-gradient-to-r from-accent to-butter" animate={{ width: `${Math.max(3, progress * 100)}%` }} />
                </div>
                <p className="mt-2 text-xs text-ink-4">{eta !== null ? `cerca de ${Math.ceil(eta)} s restantes` : "calculando…"}</p>
                <p className="mt-1 text-xs text-ink-4">No celular, mantenha o Clipo aberto na tela até terminar.</p>
                <button type="button" onClick={() => abortRef.current?.abort()} className="btn btn-ghost btn-sm mt-5">
                  Cancelar
                </button>
              </div>
            )}

            {state === "done" && result && (
              <div className="mt-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-mint">
                  <CheckCircle weight="fill" className="size-5" /> Corte pronto para postar
                </div>
                <video src={result.url} controls playsInline className="mx-auto mt-4 max-h-[40vh] rounded-2xl bg-black" />
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <a href={result.url} download={fileNameFor(clip)} className="btn btn-primary">
                    <DownloadSimple weight="bold" className="size-4" /> Baixar
                  </a>
                  {canShare ? (
                    <button type="button" onClick={share} className="btn btn-ghost">
                      <ShareNetwork className="size-4" /> Compartilhar
                    </button>
                  ) : (
                    <button type="button" onClick={onClose} className="btn btn-ghost">
                      Fechar
                    </button>
                  )}
                </div>
                {cloud.status !== "off" && (
                  <p className={cn("mt-3 flex items-center gap-1.5 text-xs", cloud.status === "error" ? "text-danger" : "text-ink-3")}>
                    {cloud.status === "done" ? <CloudCheck className="size-4 text-mint" /> : <CloudArrowUp className="size-4" />}
                    {cloud.status === "uploading" && `Salvando na sua nuvem… ${Math.round(cloud.progress * 100)}%`}
                    {cloud.status === "done" && "Salvo na sua nuvem do Clipo"}
                    {cloud.status === "error" && (
                      <>
                        Não deu para salvar na nuvem{cloud.error ? ` (${cloud.error})` : ""}.{" "}
                        <button type="button" className="underline" onClick={() => void saveToCloud(result.blob)}>
                          Tentar de novo
                        </button>
                      </>
                    )}
                  </p>
                )}
                {cloudEnabled() && (
                  <PublishPanel
                    project={project}
                    clip={clip}
                    videoUrl={videoUrl}
                    cloudFailed={!videoUrl && cloud.status === "error"}
                    onRetryCloud={() => void saveToCloud(result.blob)}
                    onPublished={onPublished}
                  />
                )}
              </div>
            )}

            {state === "error" && (
              <div className="mt-5 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm">
                <p className="flex gap-2">
                  <WarningCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-danger" /> {error}
                </p>
                <button type="button" onClick={run} className="btn btn-soft btn-sm mt-3">
                  Tentar de novo
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
