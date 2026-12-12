"use client";

import { userMessage } from "@/lib/user-error";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowsIn, ArrowsOut, Pause, Play, SpeakerHigh, SpeakerSlash, X } from "@phosphor-icons/react";
import { useSize } from "@/components/charts/useSize";
import { useClipAudio } from "@/components/editor/useClipAudio";
import { useClipPlayer } from "@/components/editor/useClipPlayer";
import type { CaptionFont } from "@/engine/captions";
import { resolveCloudUrl } from "@/engine/cloud";
import { outputSize } from "@/engine/compose";
import type { Clip, Project } from "@/engine/types";
import { cn, fmt } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
  project: Project;
  clip: Clip;
  /** the original video on this device (live edit, exactly as exported) */
  fileUrl: string | null;
  fonts: Record<CaptionFont, string> | null;
  /** a file already rendered with the current edits (played as it is when the original is not here) */
  renderedUrl?: string | null;
  startFullscreen?: boolean;
};

/**
 * "Assistir": the finished clip, full screen if wanted, without opening the
 * editor or downloading anything. Plays the edit live through the same
 * compositor as the export (cuts, captions, framing, effects, music and
 * narration); when the original video is not on this device, plays the
 * rendered file from the member's private cloud instead.
 */
export function ClipWatch(props: Props) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => setMounted(true));
  }, []);
  if (!props.open || !mounted) return null;
  return createPortal(<Watch {...props} />, document.body);
}

function Watch({ onClose, project, clip, fileUrl, fonts, renderedUrl, startFullscreen }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);

  const toggleFull = useCallback(async () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (el.requestFullscreen) await el.requestFullscreen();
      else setFull((f) => !f); // iPhone: no element full screen; the player already fills the screen
    } catch {
      setFull((f) => !f);
    }
  }, []);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => {
      document.removeEventListener("fullscreenchange", on);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);
  useEffect(() => {
    // a microtask: the click that opened the player still counts as the gesture full screen needs
    if (startFullscreen) void Promise.resolve().then(toggleFull);
  }, [startFullscreen, toggleFull]);

  // the players handle Esc themselves; the "not on this device" notice needs it too
  const noPlayer = !fileUrl && !renderedUrl;
  useEffect(() => {
    if (!noPlayer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [noPlayer, onClose]);

  // no page scroll behind the player
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-black/90 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Assistir: ${clip.title}`}>
      <div ref={stageRef} className={cn("relative flex min-h-0 flex-1 flex-col bg-black", full && "fixed inset-0 z-[95]")}>
        <div className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold">{clip.title}</p>
          <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label="Fechar">
            <X className="size-4" />
          </button>
        </div>
        {fileUrl ? (
          <LivePlayer project={project} clip={clip} fileUrl={fileUrl} fonts={fonts} full={full} onToggleFull={toggleFull} onClose={onClose} />
        ) : renderedUrl ? (
          <RenderedPlayer refUrl={renderedUrl} onClose={onClose} />
        ) : (
          <div className="grid flex-1 place-items-center p-6 text-center text-sm text-white/80">
            <p className="max-w-sm">O vídeo original não está neste aparelho e este corte ainda não foi salvo na nuvem. Abra no aparelho onde você enviou o vídeo, ou salve o corte na nuvem por lá.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function LivePlayer({
  project,
  clip,
  fileUrl,
  fonts,
  full,
  onToggleFull,
  onClose,
}: {
  project: Project;
  clip: Clip;
  fileUrl: string;
  fonts: Record<CaptionFont, string> | null;
  full: boolean;
  onToggleFull: () => void;
  onClose: () => void;
}) {
  const [boxRef, box] = useSize<HTMLDivElement>();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const out = outputSize(clip.edits.format, 1920);
  const aspect = out.width / out.height;
  const dispH = Math.max(120, Math.min(box.height, box.width / aspect));
  const dispW = dispH * aspect;
  const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const w = Math.max(180, Math.round(Math.min(out.width, dispW * dpr)));
  const h = Math.round(w / aspect);

  const player = useClipPlayer({ project, clip, fileUrl, canvas, width: w, height: h, fonts, muted: false, loop: false });
  const { playing, ready, tOut, duration, scene, play, toggle, seekOut, setMuted: setVideoMuted, setVolume: setVideoVolume } = player;
  useEffect(() => setVideoMuted(muted), [muted, setVideoMuted, ready]);
  useClipAudio({ clip, scene, playing, tOut, duration, muted, volume, setVideoVolume });

  // opened with a click: start right away (sound allowed after a user gesture)
  const started = useRef(false);
  useEffect(() => {
    if (ready && scene && !started.current) {
      started.current = true;
      void play();
    }
  }, [ready, scene, play]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "k") {
        e.preventDefault();
        toggle();
      } else if (e.key === "ArrowRight") seekOut(Math.min(duration, tOut + 5));
      else if (e.key === "ArrowLeft") seekOut(Math.max(0, tOut - 5));
      else if (e.key === "f") onToggleFull();
      else if (e.key === "m") setMuted((m) => !m);
      else if (e.key === "Escape" && !document.fullscreenElement) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, seekOut, duration, tOut, onToggleFull, onClose]);

  const ended = !playing && tOut >= duration - 0.05;

  return (
    <>
      <div ref={boxRef} className="relative min-h-0 flex-1">
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-black" style={{ width: dispW, height: dispH }}>
          <canvas ref={setCanvas} className="absolute inset-0 size-full" onClick={toggle} data-testid="watch-canvas" />
          {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-white/70">Carregando…</div>}
          {ready && !playing && (
            <button type="button" onClick={toggle} className="absolute left-1/2 top-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white backdrop-blur hover:scale-105" aria-label={ended ? "Assistir de novo" : "Reproduzir"}>
              <Play weight="fill" className="size-7" />
            </button>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 text-white sm:gap-3 sm:px-5">
        <button type="button" onClick={toggle} disabled={!ready} className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-black disabled:opacity-50" aria-label={playing ? "Pausar" : "Reproduzir"}>
          {playing ? <Pause weight="fill" className="size-5" /> : <Play weight="fill" className="size-5" />}
        </button>
        <span className="w-[86px] shrink-0 font-mono text-[11px] text-white/80" data-testid="watch-time">
          {fmt.time(Math.min(tOut, duration))} / {fmt.time(duration)}
        </span>
        <input type="range" className="range min-w-0 flex-1" min={0} max={duration} step={0.01} value={Math.min(tOut, duration)} onChange={(e) => seekOut(Number(e.target.value))} aria-label="Progresso" />
        <button type="button" onClick={() => setMuted((m) => !m)} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/15" aria-label={muted ? "Ativar som" : "Silenciar"}>
          {muted || volume === 0 ? <SpeakerSlash className="size-5" /> : <SpeakerHigh className="size-5" />}
        </button>
        <input
          type="range"
          className="range hidden w-20 sm:block"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            setMuted(v === 0);
          }}
          aria-label="Volume"
        />
        <button type="button" onClick={onToggleFull} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/15" aria-label={full ? "Sair da tela cheia" : "Tela cheia"}>
          {full ? <ArrowsIn className="size-5" /> : <ArrowsOut className="size-5" />}
        </button>
      </div>
    </>
  );
}

/** The rendered MP4 from the member's private cloud, through a temporary link. */
function RenderedPlayer({ refUrl, onClose }: { refUrl: string; onClose: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    resolveCloudUrl(refUrl)
      .then((u) => alive && setSrc(u))
      .catch((e: Error) => alive && setError(userMessage(e, "Não foi possível abrir o vídeo.")));
    return () => {
      alive = false;
    };
  }, [refUrl]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.fullscreenElement && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (error) return <p className="grid flex-1 place-items-center p-6 text-center text-sm text-white/80">{error}</p>;
  if (!src) return <p className="grid flex-1 place-items-center text-sm text-white/70">Carregando…</p>;
  // native controls: play, pause, progress, volume and full screen on every device
  return <video src={src} controls autoPlay playsInline className="min-h-0 w-full flex-1 bg-black object-contain" />;
}
