"use client";

import { errorEvent } from "@/lib/feedback";
import { sendFeedback } from "@/lib/feedback-client";
import { userMessage } from "@/lib/user-error";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle, CloudCheck, DownloadSimple, WarningCircle, X } from "@phosphor-icons/react";
import { PublishPanel, type PublishedInfo } from "@/components/editor/PublishPanel";
import { captionFontClass } from "@/engine/captionFonts";
import type { CaptionFont } from "@/engine/captions";
import { resolveCloudUrl } from "@/engine/cloud";
import { ensureCloudRender, type CloudRender, type RenderStage } from "@/engine/cloudRender";
import { resolveFonts } from "@/engine/compose";
import type { ExportQuality } from "@/engine/export";
import type { Clip, Project } from "@/engine/types";
import { cn } from "@/lib/utils";
import { QUALITY_LABEL } from "@/engine/quality";
import { useQualityOptions } from "@/components/editor/QualityPicker";

type State =
  | { kind: "preparing"; stage: RenderStage }
  | { kind: "ready"; render: CloudRender }
  | { kind: "error"; message: string };

const STEPS: { id: RenderStage["step"]; label: string }[] = [
  { id: "render", label: "Renderizar" },
  { id: "upload", label: "Salvar na nuvem" },
];

/**
 * Publish or schedule a clip without downloading it: the finished MP4 is made
 * (or reused) and kept in the member's private cloud, then sent to the
 * networks from there. Downloading to the device is a separate button.
 */
export function PublishDialog({
  open,
  onClose,
  project,
  clip,
  defaultSchedule = false,
  onRendered,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  clip: Clip;
  defaultSchedule?: boolean;
  onRendered: (r: CloudRender) => void;
  onPublished?: (when: string | null, platforms: string[], post?: PublishedInfo) => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => setMounted(true));
  }, []);
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>{open && <Dialog onClose={onClose} project={project} clip={clip} defaultSchedule={defaultSchedule} onRendered={onRendered} onPublished={onPublished} />}</AnimatePresence>,
    document.body,
  );
}

function Dialog({
  onClose,
  project,
  clip,
  defaultSchedule,
  onRendered,
  onPublished,
}: {
  onClose: () => void;
  project: Project;
  clip: Clip;
  defaultSchedule: boolean;
  onRendered: (r: CloudRender) => void;
  onPublished?: (when: string | null, platforms: string[], post?: PublishedInfo) => void;
}) {
  const fontRef = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<State>({ kind: "preparing", stage: { step: "check", progress: 0, label: "Verificando se o vídeo já está na nuvem" } });
  const [downloading, setDownloading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  // the clip as it was when the dialog opened: saving the render must not restart the work
  const [snapshot] = useState(() => ({ project, clip }));
  const qo = useQualityOptions(snapshot.project, snapshot.clip);
  const [chosen, setChosen] = useState<ExportQuality | null>(null);
  // the member's pick here, else the clip's last render, else the best the plan and the source allow
  const quality: ExportQuality = qo.pick(chosen ?? snapshot.clip.exportQuality);
  const settled = qo.settled;
  // the parent passes a new function on every render: read the latest one, never restart the work for it
  const onRenderedRef = useRef(onRendered);
  useEffect(() => {
    onRenderedRef.current = onRendered;
  }, [onRendered]);

  const prepare = useCallback(async () => {
    const el = fontRef.current;
    if (!el) return;
    const fonts: Record<CaptionFont, string> = resolveFonts(el);
    const ac = new AbortController();
    abortRef.current = ac;
    setState({ kind: "preparing", stage: { step: "check", progress: 0, label: "Verificando se o vídeo já está na nuvem" } });
    try {
      const r = await ensureCloudRender({ project: snapshot.project, clip: snapshot.clip, fonts, quality, signal: ac.signal, onStage: (stage) => setState({ kind: "preparing", stage }) });
      if (ac.signal.aborted) return;
      if (!r.reused) onRenderedRef.current(r);
      setState({ kind: "ready", render: r });
    } catch (e) {
      if ((e as Error).name === "AbortError" || ac.signal.aborted) return;
      setState({ kind: "error", message: userMessage(e, "Não foi possível preparar o vídeo.") });
      sendFeedback(errorEvent("publish", e));
    }
  }, [snapshot, quality]);

  useEffect(() => {
    if (!settled) return;
    // next/font variables are applied after the first paint
    const t = setTimeout(() => void prepare(), 0);
    return () => {
      clearTimeout(t);
      abortRef.current?.abort();
    };
  }, [prepare, settled]);

  async function download(url: string) {
    setDownloading(true);
    try {
      // a temporary link that answers "attachment": the browser saves the file itself
      const link = await resolveCloudUrl(url, true);
      const a = document.createElement("a");
      a.href = link;
      a.rel = "noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setDownloading(false);
    }
  }

  const busy = state.kind === "preparing";
  // Esc closes, except while the video is being prepared (closing then would stop it)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <motion.div className="fixed inset-0 z-[85] grid place-items-end bg-black/60 backdrop-blur-sm sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <span ref={fontRef} className={cn("hidden", captionFontClass)} aria-hidden />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Publicar corte"
        initial={{ y: 40, opacity: 0, scale: 0.98 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 34 }}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-line-2 bg-surface p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:rounded-[28px]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow mb-1">{defaultSchedule ? "Agendar" : "Publicar"} · {clip.edits.format}</p>
            <h2 className="text-lg font-bold leading-snug">{clip.title}</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (busy && !confirm("Parar a preparação do vídeo? O que já foi feito será descartado.")) return;
              onClose();
            }}
            className="btn btn-soft btn-icon btn-sm shrink-0"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </button>
        </div>

        {state.kind === "preparing" && (
          <div className="mt-5" data-testid="publish-preparing">
            <ol className="flex gap-2 text-xs">
              {STEPS.map((s) => {
                const order = { check: 0, render: 1, upload: 2 } as const;
                const cur = order[state.stage.step];
                const mine = order[s.id];
                return (
                  <li key={s.id} className={cn("flex flex-1 items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold", mine < cur ? "bg-mint-soft text-mint" : mine === cur ? "bg-accent-soft text-ink" : "bg-surface-2 text-ink-4")}>
                    {mine < cur ? <CheckCircle weight="fill" className="size-3.5" /> : <span className="size-1.5 rounded-full bg-current" />}
                    {s.label}
                  </li>
                );
              })}
            </ol>
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-ink-2">{state.stage.label}</span>
              {state.stage.step !== "check" && <span className="font-mono text-ink-3">{Math.round(state.stage.progress * 100)}%</span>}
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3">
              <motion.div className="h-full rounded-full bg-gradient-to-r from-accent to-butter" animate={{ width: `${Math.max(3, state.stage.progress * 100)}%` }} />
            </div>
            <p className="mt-3 text-xs text-ink-4">
              O vídeo é montado aqui no seu navegador e guardado na sua nuvem privada do Clipo — nada é baixado para o aparelho. Mantenha esta aba aberta até terminar; depois disso a publicação e o agendamento não dependem mais do aparelho.
            </p>
          </div>
        )}

        {state.kind === "error" && (
          <div className="mt-5 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm" role="alert">
            <p className="flex gap-2">
              <WarningCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-danger" /> {state.message}
            </p>
            <button type="button" onClick={() => void prepare()} className="btn btn-soft btn-sm mt-3">
              Tentar de novo
            </button>
          </div>
        )}

        {state.kind === "ready" && (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs" data-testid="publish-ready">
              <span className="flex items-center gap-1.5 rounded-full bg-mint-soft px-3 py-1.5 font-semibold text-mint">
                <CloudCheck weight="fill" className="size-4" /> {state.render.reused ? "Vídeo já salvo na nuvem (sem renderizar de novo)" : "Vídeo pronto e salvo na nuvem"} · {state.render.quality}p
              </span>
              <label className="flex items-center gap-1.5 text-ink-3">
                <span className="sr-only">Resolução</span>
                <select
                  aria-label="Resolução"
                  value={quality}
                  onChange={(ev) => setChosen(ev.target.value as ExportQuality)}
                  className="h-8 rounded-full border border-line bg-surface px-2 text-xs font-semibold text-ink"
                >
                  {qo.options.map((o) => (
                    <option key={o.q} value={o.q} disabled={!o.allowed}>
                      {QUALITY_LABEL[o.q]}
                      {o.reason ? ` — ${o.reason}` : o.upscaled ? " — ampliado" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => void download(state.render.url)} disabled={downloading} className="btn btn-ghost btn-sm h-8">
                <DownloadSimple className="size-4" /> {downloading ? "Gerando link…" : "Baixar para o aparelho (opcional)"}
              </button>
            </div>
            <PublishPanel project={project} clip={clip} videoUrl={state.render.url} defaultSchedule={defaultSchedule} onPublished={onPublished} onViewAgenda={onClose} quality={state.render.quality} />
          </>
        )}
      </motion.div>
    </motion.div>
  );
}
