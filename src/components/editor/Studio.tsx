"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowsOut,
  CaretLeft,
  CaretRight,
  Check,
  ClosedCaptioning,
  CloudArrowDown,
  CropIcon,
  DeviceMobile,
  Export,
  FrameCorners,
  Lightning,
  MagicWand,
  MusicNotes,
  PaperPlaneTilt,
  Pause,
  Play,
  Scissors,
  SpeakerHigh,
  SpeakerSlash,
  TextAa,
} from "@phosphor-icons/react";
import { useSize } from "@/components/charts/useSize";
import { useProject, type SourceState } from "@/components/projects/useProjects";
import { useToast } from "@/components/ui/Toast";
import { captionFontClass } from "@/engine/captionFonts";
import { markExported, markRendered, publicationFromSend, reviewOf, setPublication, toggleApprove } from "@/engine/clipState";
import { deleteCloudFile } from "@/engine/cloud";
import { canDropRender } from "@/engine/renderCache";
import { PublishDialog } from "@/components/publish/PublishDialog";
import type { CaptionFont } from "@/engine/captions";
import { outputSize, overlayTimes, resolveFonts } from "@/engine/compose";
import { scoreLevel } from "@/engine/scoring";
import type { Clip, ClipEdits, Format } from "@/engine/types";
import { cn, fmt } from "@/lib/utils";
import { ExportDialog } from "./ExportDialog";
import { AudioPanel, CaptionsPanel, EditPanel, FramePanel, HookPanel, StylePanel, TrimPanel } from "./Panels";
import { segmentsOf, Timeline } from "./Timeline";
import { ClipWatch } from "@/components/player/ClipWatch";
import { useClipAudio } from "./useClipAudio";
import { useClipPlayer } from "./useClipPlayer";

const TABS = [
  { id: "style", label: "Legenda", icon: TextAa },
  { id: "edit", label: "Edição", icon: MagicWand },
  { id: "captions", label: "Texto", icon: ClosedCaptioning },
  { id: "frame", label: "Enquadrar", icon: CropIcon },
  { id: "hook", label: "Gancho", icon: Lightning },
  { id: "audio", label: "Áudio", icon: MusicNotes },
  { id: "trim", label: "Corte", icon: Scissors },
] as const;
type Tab = (typeof TABS)[number]["id"];

type ProjectData = NonNullable<ReturnType<typeof useProject>["project"]>;

export function Studio({ projectId, clipId }: { projectId: string; clipId: string }) {
  const { project, fileUrl, source, update, updateClip } = useProject(projectId);
  const clip = project?.clips.find((c) => c.id === clipId);
  const rootRef = useRef<HTMLDivElement>(null);
  const [fonts, setFonts] = useState<Record<CaptionFont, string> | null>(null);

  useEffect(() => {
    if (!rootRef.current) return;
    const el = rootRef.current;
    // next/font variables are ready once the stylesheet is applied
    const t = setTimeout(() => setFonts(resolveFonts(el)), 0);
    return () => clearTimeout(t);
  }, [project?.id]);

  if (project === undefined) return <StudioSkeleton />;
  if (!project || !clip)
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          <h1 className="text-2xl font-bold">Corte não encontrado</h1>
          <Link href="/projetos" className="btn btn-primary mt-5">
            Voltar aos projetos
          </Link>
        </div>
      </div>
    );

  return (
    <div ref={rootRef} className={cn("min-h-dvh", captionFontClass)}>
      <StudioInner project={project} clip={clip} fileUrl={fileUrl} source={source} fonts={fonts} update={update} updateClip={updateClip} />
    </div>
  );
}

function StudioSkeleton() {
  return (
    <div className="grid min-h-dvh grid-rows-[56px_1fr_200px] gap-3 p-3">
      <div className="skeleton rounded-2xl" />
      <div className="skeleton rounded-2xl" />
      <div className="skeleton rounded-2xl" />
    </div>
  );
}

function StudioInner({
  project,
  clip,
  fileUrl,
  source,
  fonts,
  update,
  updateClip,
}: {
  project: ProjectData;
  clip: Clip;
  fileUrl: string | null;
  source: SourceState;
  fonts: Record<CaptionFont, string> | null;
  update: ReturnType<typeof useProject>["update"];
  updateClip: ReturnType<typeof useProject>["updateClip"];
}) {
  const toast = useToast();
  const router = useRouter();
  const search = useSearchParams();
  const [tab, setTab] = useState<Tab>("style");
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [safe, setSafe] = useState(false);
  const [uiOverlay, setUiOverlay] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVol] = useState(1);
  const [watching, setWatching] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [exportOpen, setExportOpen] = useState(search.get("exportar") === "1");
  const [selected, setSelected] = useState<number | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { ai?: boolean } | null) => setAiEnabled(!!c?.ai))
      .catch(() => {});
  }, []);
  const undo = useRef<ClipEdits[]>([]);
  const redo = useRef<ClipEdits[]>([]);
  // undo/redo sizes mirrored in state, so the buttons never read a ref during render
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const syncHist = useCallback(() => setHist({ undo: undo.current.length, redo: redo.current.length }), []);

  const [boxRef, box] = useSize<HTMLDivElement>();
  const out = outputSize(clip.edits.format, 1920);
  const aspect = out.width / out.height;
  const dispH = Math.max(120, Math.min(box.height - 8, (box.width - 8) / aspect));
  const dispW = dispH * aspect;
  const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const renderW = Math.round(Math.min(out.width, dispW * dpr));
  const renderH = Math.round(renderW / aspect);

  const player = useClipPlayer({ project, clip, fileUrl, canvas, width: renderW, height: renderH, fonts, muted: false });
  const { playing, tOut, duration, scene, toggle, seekOut, setMuted: setVideoMuted, setVolume, ready } = player;

  useEffect(() => {
    setVideoMuted(muted);
  }, [muted, setVideoMuted, fileUrl, ready]);

  // ---------- edits with undo/redo ----------
  const editsRef = useRef(clip.edits);
  useLayoutEffect(() => {
    editsRef.current = clip.edits;
  }, [clip.edits]);
  const lastPush = useRef(0);
  const set = useCallback(
    (patch: Partial<ClipEdits>) => {
      // a slider drag is one undo step, not sixty
      const now = performance.now();
      if (now - lastPush.current > 600) {
        undo.current.push(structuredClone(editsRef.current));
        if (undo.current.length > 80) undo.current.shift();
        redo.current = [];
      }
      lastPush.current = now;
      updateClip(clip.id, (c) => {
        c.edits = { ...c.edits, ...patch };
      });
      syncHist();
    },
    [clip.id, updateClip, syncHist],
  );

  const doUndo = useCallback(() => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(structuredClone(editsRef.current));
    updateClip(clip.id, (c) => void (c.edits = prev));
    lastPush.current = 0;
    syncHist();
  }, [clip.id, updateClip, syncHist]);
  const doRedo = useCallback(() => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(structuredClone(editsRef.current));
    updateClip(clip.id, (c) => void (c.edits = next));
    lastPush.current = 0;
    syncHist();
  }, [clip.id, updateClip, syncHist]);

  // ---------- timeline editing ----------
  const segments = segmentsOf(clip);
  const playheadSrc = scene ? scene.timeline.toSource(tOut) : clip.start;

  const split = useCallback(() => {
    const t = Math.round(playheadSrc * 100) / 100;
    const s0 = clip.start + clip.edits.trimStart;
    const e0 = clip.end + clip.edits.trimEnd;
    if (t < s0 + 0.25 || t > e0 - 0.25) return toast({ title: "Coloque o cursor dentro do corte", body: "Dividir funciona entre o início e o fim do trecho." });
    if (clip.edits.splits.some((x) => Math.abs(x - t) < 0.15)) return;
    lastPush.current = 0;
    set({ splits: [...clip.edits.splits, t].sort((a, b) => a - b) });
    const i = segmentsOf({ ...clip, edits: { ...clip.edits, splits: [...clip.edits.splits, t] } }).findIndex((sg) => t >= sg.s && t < sg.e);
    setSelected(i >= 0 ? i : null);
  }, [playheadSrc, clip, set, toast]);

  const removeSegment = useCallback(
    (i: number) => {
      const sg = segments[i];
      if (!sg || sg.cut) return;
      if (segments.filter((x) => !x.cut).length <= 1) return toast({ title: "Esse é o último pedaço", body: "Não dá para apagar o corte inteiro — use Rejeitar na lista de cortes." });
      lastPush.current = 0;
      set({ manualCuts: [...clip.edits.manualCuts, { s: sg.s, e: sg.e }] });
    },
    [segments, clip.edits.manualCuts, set, toast],
  );
  const restoreSegment = useCallback(
    (i: number) => {
      const sg = segments[i];
      if (!sg) return;
      lastPush.current = 0;
      set({ manualCuts: clip.edits.manualCuts.filter((c) => !(c.s >= sg.s - 0.02 && c.e <= sg.e + 0.02)) });
    },
    [segments, clip.edits.manualCuts, set],
  );

  useEffect(() => {
    void Promise.resolve().then(() => setSelected(null));
  }, [clip.id]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        split();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selected !== null) {
        e.preventDefault();
        if (segments[selected]?.cut) restoreSegment(selected);
        else removeSegment(selected);
      } else if (e.key === "Escape") setSelected(null);
      else if (e.key === "ArrowRight") seekOut(Math.min(duration, tOut + (e.shiftKey ? 5 : 1)));
      else if (e.key === "ArrowLeft") seekOut(Math.max(0, tOut - (e.shiftKey ? 5 : 1)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, doUndo, doRedo, seekOut, tOut, duration, split, selected, segments, removeSegment, restoreSegment]);

  // ---------- music and narration, synced to the player ----------
  useClipAudio({ clip, scene, playing, tOut, duration, muted, volume, setVideoVolume: setVolume });

  // ---------- drag captions, CTA and hook on the preview ----------
  type DragTarget = "caption" | "cta" | "hook";
  const r2 = (v: number) => Math.round(v * 100) / 100;
  // the handle being dragged is marked on the element itself (no render-time ref reads)
  const onDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const what = e.currentTarget.dataset.dragging as DragTarget | undefined;
    if (!what) return;
    const rect = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    const x = Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width));
    const y = Math.min(0.95, Math.max(0.05, (e.clientY - rect.top) / rect.height));
    if (what === "caption") set({ captionY: r2(Math.min(0.92, Math.max(0.1, y))), captionX: r2(Math.abs(x - 0.5) < 0.03 ? 0.5 : x) });
    else if (what === "cta") set({ cta: { ...clip.edits.cta, x: r2(Math.abs(x - 0.5) < 0.03 ? 0.5 : x), y: r2(y) } });
    else set({ hookX: r2(Math.abs(x - 0.5) < 0.03 ? 0 : x - 0.5), hookY: r2(y - 0.2) });
  };
  const dragProps = (what: DragTarget) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.dataset.dragging = what;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: onDrag,
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      delete e.currentTarget.dataset.dragging;
    },
  });
  const ov = overlayTimes(duration, clip.edits);
  const ctaOnScreen = clip.edits.cta.enabled && !!clip.edits.cta.text && ov.ctaStart !== null && tOut >= ov.ctaStart && tOut <= (ov.ctaEnd ?? duration);
  const hookOnScreen = clip.edits.showHookTitle && !!clip.edits.hookTitle && tOut < ov.hookEnd;

  const seekSource = (tSrc: number) => {
    if (!scene) return;
    const o = scene.timeline.toOutput(tSrc);
    if (o !== null) return seekOut(o);
    const next = scene.timeline.nextKept(tSrc);
    seekOut(next !== null ? (scene.timeline.toOutput(next) ?? 0) : Math.max(0, duration - 0.05));
  };

  const onTrim = (edge: "start" | "end", tSrc: number) => {
    if (edge === "start") {
      const v = Math.min(tSrc - clip.start, clip.end + clip.edits.trimEnd - clip.start - 3);
      updateClip(clip.id, (c) => void (c.edits.trimStart = Math.round(v * 100) / 100));
    } else {
      const v = Math.max(tSrc - clip.end, clip.start + clip.edits.trimStart - clip.end + 3);
      updateClip(clip.id, (c) => void (c.edits.trimEnd = Math.round(v * 100) / 100));
    }
  };

  const formatAll = (f: Format) => {
    update((p) => {
      for (const c of p.clips) {
        c.edits.format = f;
        if (f === "16:9") c.edits.captionY = 0.8;
        else if (c.edits.captionY > 0.78) c.edits.captionY = 0.68;
      }
    });
    toast({ title: `Todos os cortes em ${f}`, body: `${project.clips.length} cortes atualizados.` });
  };

  const approved = reviewOf(clip) === "approved";
  const approve = () => {
    updateClip(clip.id, (c) => void toggleApprove(c));
    if (!approved) toast({ title: "Corte aprovado", body: "Pronto para exportar ou agendar." });
  };

  const idx = project.clips.findIndex((c) => c.id === clip.id);
  const prevClip = project.clips[idx - 1];
  const nextClip = project.clips[idx + 1];
  const level = scoreLevel(clip.score);

  const panel = (
    <>
      {tab === "style" && <StylePanel edits={clip.edits} set={set} />}
      {tab === "edit" && <EditPanel edits={clip.edits} set={set} plan={scene?.plan} duration={duration} />}
      {tab === "captions" && <CaptionsPanel project={project} clip={clip} scene={scene} set={set} onSeekSource={seekSource} />}
      {tab === "frame" && <FramePanel edits={clip.edits} set={set} hasFaces={project.faces.some((f) => f.t >= clip.start && f.t <= clip.end)} onFormatAll={project.clips.length > 1 ? formatAll : undefined} contentBox={project.contentBox} />}
      {tab === "hook" && <HookPanel project={project} clip={clip} set={set} aiEnabled={aiEnabled} duration={duration} />}
      {tab === "audio" && <AudioPanel clip={clip} set={set} duration={duration} />}
      {tab === "trim" && <TrimPanel clip={clip} set={set} onSplit={split} onSeekSource={seekSource} />}
    </>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      {/* ---------- top bar ---------- */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-bg-2 px-3 pt-[env(safe-area-inset-top)] sm:px-4">
        <Link href={`/projetos/${project.id}`} className="btn btn-soft btn-icon btn-sm" aria-label="Voltar">
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <input
            defaultValue={clip.title}
            key={clip.id}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== clip.title) updateClip(clip.id, (c) => void (c.title = v));
            }}
            className="w-full truncate bg-transparent text-[15px] font-semibold outline-none focus:underline focus:decoration-accent"
            aria-label="Título do corte"
          />
          <p className="truncate text-[11px] text-ink-4">
            Corte {idx + 1} de {project.clips.length} · <span title="Estimativa do Clipo (gancho, clareza, conteúdo, ritmo e duração) para ordenar os cortes — não garante alcance">nota {clip.score} ({level.label.toLowerCase()})</span> · {fmt.time(duration)} · salvo automaticamente
          </p>
        </div>
        <div className="hidden items-center gap-1 md:flex">
          <button type="button" disabled={!prevClip} onClick={() => prevClip && router.replace(`/studio/${project.id}/${prevClip.id}`)} className="btn btn-soft btn-icon btn-sm" aria-label="Corte anterior">
            <CaretLeft className="size-4" />
          </button>
          <button type="button" disabled={!nextClip} onClick={() => nextClip && router.replace(`/studio/${project.id}/${nextClip.id}`)} className="btn btn-soft btn-icon btn-sm" aria-label="Próximo corte">
            <CaretRight className="size-4" />
          </button>
          <span className="mx-1 h-5 w-px bg-line" />
          <button type="button" onClick={doUndo} disabled={!hist.undo} className="btn btn-soft btn-icon btn-sm" aria-label="Desfazer" title="Desfazer (Ctrl+Z)">
            <ArrowCounterClockwise className="size-4" />
          </button>
          <button type="button" onClick={doRedo} disabled={!hist.redo} className="btn btn-soft btn-icon btn-sm" aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)">
            <ArrowClockwise className="size-4" />
          </button>
        </div>
        <button type="button" onClick={approve} className={cn("btn btn-sm hidden sm:inline-flex", approved ? "bg-mint-soft text-mint" : "btn-ghost")} title={approved ? "Clique para desfazer a aprovação" : undefined}>
          <Check weight="bold" className="size-4" /> {approved ? "Aprovado" : "Aprovar"}
        </button>
        <button type="button" onClick={() => setExportOpen(true)} disabled={!fileUrl} className="btn btn-soft btn-sm" title="Baixar o MP4 para o aparelho (opcional)">
          <Export weight="bold" className="size-4" /> <span className="hidden sm:inline">Baixar</span>
        </button>
        <button type="button" onClick={() => setPublishing(true)} className="btn btn-primary btn-sm" title="Publicar ou agendar sem baixar">
          <PaperPlaneTilt weight="fill" className="size-4" /> Publicar
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* ---------- left: tabs + panel (desktop) ---------- */}
        <aside className="hidden w-[372px] shrink-0 border-r border-line bg-bg-2 lg:flex">
          <nav className="flex w-[72px] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-line py-3 no-scrollbar">
            {TABS.map((t) => {
              const Icon = t.icon;
              const on = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn("relative flex w-[60px] flex-col items-center gap-1 rounded-xl py-2 text-[10.5px] font-medium transition-colors", on ? "text-ink" : "text-ink-3 hover:text-ink")}
                >
                  {on && <motion.span layoutId="studio-tab" className="absolute inset-0 rounded-xl bg-surface-2 ring-1 ring-line-2" />}
                  <Icon weight={on ? "fill" : "regular"} className={cn("relative size-5", on && "text-accent")} />
                  <span className="relative">{t.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="min-w-0 flex-1 overflow-y-auto">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={tab} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} transition={{ duration: 0.16 }}>
                {panel}
              </motion.div>
            </AnimatePresence>
          </div>
        </aside>

        {/* ---------- center: preview ---------- */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[radial-gradient(80%_60%_at_50%_30%,color-mix(in_oklab,var(--surface-2)_70%,transparent),transparent_70%)]">
          <div ref={boxRef} className="relative flex min-h-[38vh] flex-1 items-center justify-center p-3 lg:min-h-0">
            <div className="relative overflow-hidden rounded-[18px] bg-black shadow-[0_30px_80px_-30px_rgba(0,0,0,0.8)] ring-1 ring-white/10" style={{ width: dispW, height: dispH }}>
              <canvas ref={setCanvas} className="absolute inset-0 size-full" onClick={toggle} />

              {source.status !== "local" && !fileUrl && (
                <div className="absolute inset-0 grid place-items-center bg-black/70 p-6 text-center text-sm text-white">
                  {source.status === "downloading" ? (
                    <div>
                      <CloudArrowDown className="mx-auto size-7 text-butter" />
                      <p className="mt-2 font-semibold">Baixando o vídeo da sua nuvem</p>
                      <p className="mt-1 font-mono text-xs text-white/70">{Math.round(source.progress * 100)}%</p>
                    </div>
                  ) : (
                    <p>O vídeo original não está neste aparelho nem na nuvem. Abra no aparelho onde você enviou o vídeo.</p>
                  )}
                </div>
              )}

              {/* platform UI mock, to check what the app covers */}
              {uiOverlay && clip.edits.format !== "16:9" && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute bottom-[12%] right-[3%] flex flex-col items-center gap-[3.2%]" style={{ width: "11%" }}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <span key={i} className="aspect-square w-full rounded-full bg-white/35" />
                    ))}
                  </div>
                  <div className="absolute bottom-[4%] left-[4%] right-[20%] space-y-1.5">
                    <span className="block h-2.5 w-1/3 rounded-full bg-white/45" />
                    <span className="block h-2 w-5/6 rounded-full bg-white/30" />
                    <span className="block h-2 w-2/3 rounded-full bg-white/30" />
                  </div>
                </div>
              )}

              {/* safe zones (title-safe 80%, action-safe 90%) */}
              {safe && (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-[5%] rounded-sm border border-dashed border-white/50" />
                  <div className="absolute inset-[10%] rounded-sm border border-dashed border-butter/80" />
                  {["left-1/2 top-[10%] -translate-x-1/2 h-2 w-px", "left-1/2 bottom-[10%] -translate-x-1/2 h-2 w-px", "top-1/2 left-[10%] -translate-y-1/2 w-2 h-px", "top-1/2 right-[10%] -translate-y-1/2 w-2 h-px"].map((c) => (
                    <span key={c} className={cn("absolute bg-butter", c)} />
                  ))}
                </div>
              )}

              {/* drag handles (paused): caption, hook and CTA move freely; size, font and colours in the side panels */}
              {!playing && project.words.length > 0 && clip.edits.captions !== false && (
                <div
                  className="group absolute h-[11%] w-[80%] -translate-x-1/2 -translate-y-1/2 cursor-move rounded-lg border border-dashed border-transparent hover:border-butter/80"
                  style={{ top: `${clip.edits.captionY * 100}%`, left: `${(clip.edits.captionX ?? 0.5) * 100}%` }}
                  {...dragProps("caption")}
                  title="Arraste para mover a legenda"
                >
                  <span className="absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-butter px-2 py-0.5 text-[10px] font-bold text-[#120d07] group-hover:block">arraste a legenda</span>
                </div>
              )}
              {!playing && hookOnScreen && (
                <div
                  className="group absolute h-[14%] w-[76%] -translate-x-1/2 -translate-y-1/2 cursor-move rounded-lg border border-dashed border-transparent hover:border-lilac"
                  style={{ top: `${(0.2 + (clip.edits.hookY ?? 0)) * 100}%`, left: `${(0.5 + (clip.edits.hookX ?? 0)) * 100}%` }}
                  {...dragProps("hook")}
                  title="Arraste para mover o gancho"
                >
                  <span className="absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-lilac px-2 py-0.5 text-[10px] font-bold text-[#140d2b] group-hover:block">arraste o gancho</span>
                </div>
              )}
              {!playing && ctaOnScreen && (
                <div
                  className="group absolute h-[8%] w-[60%] -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full border border-dashed border-transparent hover:border-mint"
                  style={{ top: `${(clip.edits.cta.y ?? (clip.edits.format === "16:9" ? 0.18 : 0.2)) * 100}%`, left: `${(clip.edits.cta.x ?? 0.5) * 100}%` }}
                  {...dragProps("cta")}
                  title="Arraste para mover o CTA"
                >
                  <span className="absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-mint px-2 py-0.5 text-[10px] font-bold text-[#062b1d] group-hover:block">arraste o CTA</span>
                </div>
              )}

              {!playing && fileUrl && (
                <button type="button" onClick={toggle} className="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition-transform hover:scale-105" aria-label="Reproduzir">
                  <Play weight="fill" className="size-6" />
                </button>
              )}
            </div>
          </div>

          {/* transport */}
          <div className="flex shrink-0 items-center gap-3 px-4 pb-3">
            <button type="button" onClick={toggle} className="btn btn-primary btn-icon" aria-label={playing ? "Pausar" : "Reproduzir"}>
              {playing ? <Pause weight="fill" className="size-5" /> : <Play weight="fill" className="size-5" />}
            </button>
            <span className="w-[92px] shrink-0 font-mono text-xs text-ink-2">
              {fmt.time(tOut)} / {fmt.time(duration)}
            </span>
            <input type="range" className="range flex-1" min={0} max={duration} step={0.01} value={Math.min(tOut, duration)} onChange={(e) => seekOut(Number(e.target.value))} aria-label="Posição" />
            <button type="button" onClick={() => setMuted((m) => !m)} className="btn btn-soft btn-icon btn-sm" aria-label={muted ? "Ativar som" : "Silenciar"}>
              {muted ? <SpeakerSlash className="size-4" /> : <SpeakerHigh className="size-4" />}
            </button>
            <input type="range" className="range hidden w-20 sm:block" min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => (setVol(Number(e.target.value)), setMuted(Number(e.target.value) === 0))} aria-label="Volume" />
            <button
              type="button"
              onClick={() => {
                if (playing) toggle();
                setWatching(true);
              }}
              disabled={!fileUrl}
              className="btn btn-soft btn-icon btn-sm"
              aria-label="Assistir em tela cheia"
              title="Assistir o resultado em tela cheia"
            >
              <ArrowsOut className="size-4" />
            </button>
            <button type="button" onClick={() => setSafe((s) => !s)} className={cn("btn btn-icon btn-sm hidden sm:inline-flex", safe ? "bg-butter-soft text-butter" : "btn-soft")} aria-label="Áreas seguras" title="Áreas seguras">
              <FrameCorners className="size-4" />
            </button>
            <button type="button" onClick={() => setUiOverlay((s) => !s)} className={cn("btn btn-icon btn-sm hidden sm:inline-flex", uiOverlay ? "bg-butter-soft text-butter" : "btn-soft")} aria-label="Simular interface do app" title="Simular interface do TikTok/Reels">
              <DeviceMobile className="size-4" />
            </button>
          </div>

          {/* mobile: timeline + tabs + panel */}
          <div className="border-t border-line lg:hidden">
            <div className="px-3 pt-2 md:hidden">
              <Timeline
                project={project}
                clip={clip}
                scene={scene}
                tOut={tOut}
                selected={selected}
                onSelect={setSelected}
                onSeekSource={seekSource}
                onTrim={onTrim}
                onSplit={split}
                onDelete={removeSegment}
                onRestore={restoreSegment}
              />
            </div>
            <div className="no-scrollbar flex gap-1 overflow-x-auto px-2 py-2">
              {TABS.map((t) => {
                const Icon = t.icon;
                const on = tab === t.id;
                return (
                  <button key={t.id} type="button" onClick={() => setTab(t.id)} className={cn("flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold", on ? "bg-ink text-bg" : "bg-surface-2 text-ink-2")}>
                    <Icon weight={on ? "fill" : "regular"} className="size-4" /> {t.label}
                  </button>
                );
              })}
            </div>
            <div className="max-h-[38vh] overflow-y-auto">{panel}</div>
          </div>
        </section>
      </div>

      {/* ---------- timeline ---------- */}
      <footer className="hidden shrink-0 border-t border-line bg-bg-2 px-3 py-3 md:block">
        <Timeline
          project={project}
          clip={clip}
          scene={scene}
          tOut={tOut}
          selected={selected}
          onSelect={setSelected}
          onSeekSource={seekSource}
          onTrim={onTrim}
          onSplit={split}
          onDelete={removeSegment}
          onRestore={restoreSegment}
        />
      </footer>

      <ClipWatch open={watching} onClose={() => setWatching(false)} project={project} clip={clip} fileUrl={fileUrl} fonts={fonts} startFullscreen />

      <PublishDialog
        open={publishing}
        onClose={() => setPublishing(false)}
        project={project}
        clip={clip}
        onRendered={(r) => {
          const dropOld = r.previous && canDropRender(clip);
          updateClip(clip.id, (c) => void markRendered(c, r));
          if (dropOld) void deleteCloudFile(r.previous);
        }}
        onPublished={(when, platforms, post) => updateClip(clip.id, (c) => void setPublication(c, publicationFromSend(when, platforms, post)))}
      />

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        clip={clip}
        fonts={fonts}
        onDone={(exportUrl, render) => {
          if (exportUrl && render) {
            const previous = clip.exportUrl && clip.exportUrl !== exportUrl ? clip.exportUrl : undefined;
            const dropOld = previous && canDropRender(clip);
            updateClip(clip.id, (c) => void markRendered(c, { url: exportUrl, ...render }));
            if (dropOld) void deleteCloudFile(previous);
          } else updateClip(clip.id, (c) => void markExported(c, exportUrl));
        }}
        onPublished={(when, platforms, post) => updateClip(clip.id, (c) => void setPublication(c, publicationFromSend(when, platforms, post)))}
      />
    </div>
  );
}
