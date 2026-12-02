"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowsInLineHorizontal, ClosedCaptioning, FilmStrip, MagnifyingGlassMinus, MagnifyingGlassPlus, MusicNotes, Scissors, Shapes, Trash, ArrowCounterClockwise } from "@phosphor-icons/react";
import { overlayTimes, type Scene } from "@/engine/compose";
import { TRACKS } from "@/engine/music";
import type { Clip, Project } from "@/engine/types";
import { useSize } from "@/components/charts/useSize";
import { cn, fmt } from "@/lib/utils";

// HyperFrames-style timeline: one row per kind (video, captions, graphics,
// audio), captions on a single track. The video row is made of segments the
// creator can split (S), select and delete (Delete) — a real cut, not a mock.

export type Segment = { s: number; e: number; cut: boolean };

export function segmentsOf(clip: Clip): Segment[] {
  const s0 = clip.start + clip.edits.trimStart;
  const e0 = clip.end + clip.edits.trimEnd;
  const inner = [...new Set(clip.edits.splits)].filter((t) => t > s0 + 0.05 && t < e0 - 0.05).sort((a, b) => a - b);
  const pts = [s0, ...inner, e0];
  const out: Segment[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i];
    const e = pts[i + 1];
    out.push({ s, e, cut: clip.edits.manualCuts.some((c) => c.s <= s + 0.02 && c.e >= e - 0.02) });
  }
  return out;
}

const ROW = 34;
const GAP = 6;
const RULER = 22;

export function Timeline({
  project,
  clip,
  scene,
  tOut,
  selected,
  onSelect,
  onSeekSource,
  onTrim,
  onSplit,
  onDelete,
  onRestore,
}: {
  project: Project;
  clip: Clip;
  scene: Scene | null;
  tOut: number;
  selected: number | null;
  onSelect: (i: number | null) => void;
  onSeekSource: (tSrc: number) => void;
  onTrim: (edge: "start" | "end", tSrc: number) => void;
  onSplit: () => void;
  onDelete: (i: number) => void;
  onRestore: (i: number) => void;
}) {
  const [ref, { width }] = useSize<HTMLDivElement>();
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<null | "start" | "end" | "seek">(null);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<number | null>(null);
  const compact = width > 0 && width < 640;
  const LABEL_W = compact ? 40 : 92;

  const s0 = clip.start + clip.edits.trimStart;
  const e0 = clip.end + clip.edits.trimEnd;
  const playhead = scene ? scene.timeline.toSource(tOut) : s0;
  const fullS = Math.max(0, s0 - 4);
  const fullE = Math.min(project.file.duration, e0 + 4);
  const span = (fullE - fullS) / zoom;
  const c = center ?? (zoom > 1 ? playhead : (fullS + fullE) / 2);
  const winS = Math.max(fullS, Math.min(fullE - span, c - span / 2));
  const winE = winS + span;
  const innerW = Math.max(0, width - LABEL_W - 12);
  const x = (t: number) => LABEL_W + ((t - winS) / (winE - winS || 1)) * innerW;
  const tAt = (px: number) => winS + ((px - LABEL_W) / (innerW || 1)) * (winE - winS);

  const segments = useMemo(() => segmentsOf(clip), [clip]);

  // ctrl/⌘ + wheel zooms, sideways wheel pans
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => Math.max(1, Math.min(16, z * (e.deltaY < 0 ? 1.25 : 0.8))));
      } else if (zoom > 1 && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)) {
        e.preventDefault();
        const d = (e.shiftKey ? e.deltaY : e.deltaX) / Math.max(1, innerW);
        setCenter((cur) => (cur ?? c) + d * span);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoom, innerW, span, c]);

  const bars = useMemo(() => {
    const out: { t: number; v: number }[] = [];
    const a = Math.floor(winS * 10);
    const b = Math.ceil(winE * 10);
    const step = Math.max(1, Math.round((b - a) / 220));
    for (let i = a; i < b; i += step) {
      const db = project.energy[i] ?? -70;
      out.push({ t: i / 10, v: Math.max(0.04, Math.min(1, (db + 62) / 50)) });
    }
    return out;
  }, [project.energy, winS, winE]);

  const ticks = useMemo(() => {
    const s = winE - winS;
    const step = s > 120 ? 20 : s > 60 ? 10 : s > 24 ? 5 : s > 10 ? 2 : 1;
    const out: number[] = [];
    for (let t = Math.ceil(winS / step) * step; t <= winE; t += step) out.push(t);
    return out;
  }, [winS, winE]);

  const rows = [
    { key: "video", label: "Vídeo", icon: FilmStrip },
    { key: "captions", label: "Legendas", icon: ClosedCaptioning },
    { key: "graphics", label: "Gráficos", icon: Shapes },
    { key: "audio", label: "Áudio", icon: MusicNotes },
  ] as const;
  const rowAt = (y: number) => {
    const i = Math.floor((y - RULER) / (ROW + GAP));
    return i >= 0 && i < rows.length ? rows[i].key : null;
  };

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (px < LABEL_W) return;
    const t = tAt(px);
    const near = (edge: number) => Math.abs(x(edge) - px) < 9;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (py > RULER && near(s0)) return void (drag.current = "start");
    if (py > RULER && near(e0)) return void (drag.current = "end");
    drag.current = "seek";
    const row = rowAt(py);
    if (row === "video") {
      const i = segments.findIndex((sg) => t >= sg.s && t <= sg.e);
      onSelect(i >= 0 ? i : null);
    } else if (row === "captions" && scene) {
      const page = scene.pages.find((p) => t >= p.s - 0.05 && t <= p.e + 0.05);
      if (page) {
        drag.current = null;
        return onSeekSource(page.s);
      }
    }
    onSeekSource(Math.max(fullS, Math.min(fullE, t)));
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const t = Math.max(winS, Math.min(winE, tAt(e.clientX - rect.left)));
    if (drag.current === "seek") onSeekSource(t);
    else onTrim(drag.current, t);
  }
  const onPointerUp = () => {
    drag.current = null;
  };

  const music = clip.edits.music.url ? { name: clip.edits.music.label ?? "Trilha da IA" } : TRACKS.find((m) => m.id === clip.edits.music.track);
  const ov = overlayTimes(scene?.timeline.duration ?? e0 - s0, clip.edits);
  const hookEnd = scene ? scene.timeline.toSource(ov.hookEnd) : s0;
  const ctaStart = scene && ov.ctaStart !== null ? scene.timeline.toSource(ov.ctaStart) : null;
  const ctaEnd = scene && ov.ctaEnd !== null ? scene.timeline.toSource(ov.ctaEnd) : e0;
  const sfxMarks = scene && clip.edits.sfx !== "off" ? scene.sfx.map((ev) => scene.timeline.toSource(ev.t)) : [];
  const sel = selected !== null ? segments[selected] : null;
  const height = RULER + rows.length * (ROW + GAP) + 4;

  return (
    <div ref={ref}>
      {/* toolbar */}
      <div className="mb-2 flex items-center gap-1.5">
        <button type="button" onClick={onSplit} className="btn btn-soft btn-sm h-8 gap-1.5 px-2.5 text-xs" title="Dividir no cursor (S)">
          <Scissors className="size-4" /> {!compact && "Dividir"}
        </button>
        {sel && !sel.cut && (
          <button type="button" onClick={() => onDelete(selected!)} className="btn btn-soft btn-sm h-8 gap-1.5 px-2.5 text-xs text-danger" title="Apagar o pedaço selecionado (Delete)">
            <Trash className="size-4" /> {!compact && "Apagar pedaço"}
          </button>
        )}
        {sel?.cut && (
          <button type="button" onClick={() => onRestore(selected!)} className="btn btn-soft btn-sm h-8 gap-1.5 px-2.5 text-xs" title="Restaurar o pedaço">
            <ArrowCounterClockwise className="size-4" /> {!compact && "Restaurar pedaço"}
          </button>
        )}
        <span className="ml-1 truncate font-mono text-[11px] text-ink-4">
          {sel ? `${fmt.timecode(sel.s)} → ${fmt.timecode(sel.e)}` : `${segments.length} ${segments.length === 1 ? "pedaço" : "pedaços"} · clique para selecionar`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} disabled={zoom <= 1} className="btn btn-soft btn-icon btn-sm size-8" aria-label="Afastar">
            <MagnifyingGlassMinus className="size-4" />
          </button>
          <span className="w-10 text-center font-mono text-[11px] text-ink-3">{zoom.toFixed(zoom < 10 ? 1 : 0)}x</span>
          <button type="button" onClick={() => setZoom((z) => Math.min(16, z * 1.5))} className="btn btn-soft btn-icon btn-sm size-8" aria-label="Aproximar">
            <MagnifyingGlassPlus className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setCenter(null);
            }}
            className="btn btn-soft btn-icon btn-sm size-8"
            aria-label="Ajustar ao corte"
            title="Ajustar ao corte"
          >
            <ArrowsInLineHorizontal className="size-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="relative touch-none select-none overflow-hidden"
        style={{ height }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="slider"
        aria-label="Linha do tempo"
        aria-valuemin={0}
        aria-valuemax={Math.round(scene?.timeline.duration ?? 0)}
        aria-valuenow={Math.round(tOut)}
      >
        {width > 0 && (
          <>
            {/* ruler */}
            <div className="absolute inset-x-0 top-0 h-5 cursor-pointer">
              {ticks.map((t) => (
                <span key={t} className="absolute top-0 -translate-x-1/2 font-mono text-[10px] text-ink-4" style={{ left: x(t) }}>
                  {fmt.time(t)}
                </span>
              ))}
            </div>

            {rows.map((r, i) => {
              const Icon = r.icon;
              const top = RULER + i * (ROW + GAP);
              return (
                <div key={r.key} className="absolute inset-x-0" style={{ top, height: ROW }}>
                  <div className="absolute left-0 top-0 flex h-full items-center gap-1.5 rounded-lg bg-surface-2 px-2 text-[11px] font-medium text-ink-3" style={{ width: LABEL_W - 8 }} title={r.label}>
                    <Icon className="size-3.5 shrink-0" /> {!compact && r.label}
                  </div>
                  <div className="absolute top-0 h-full rounded-lg bg-surface-2/50" style={{ left: LABEL_W, right: 12 }} />

                  {r.key === "video" &&
                    segments.map((sg, j) => {
                      const kept = scene?.timeline.ranges.filter((k) => k.e > sg.s && k.s < sg.e) ?? [];
                      const on = selected === j;
                      return (
                        <div key={`${sg.s}-${sg.e}`} className="absolute top-0 h-full" style={{ left: x(sg.s), width: Math.max(2, x(sg.e) - x(sg.s)) }}>
                          <div
                            className={cn("absolute inset-0 rounded-md", on && "ring-2 ring-butter")}
                            style={{ backgroundImage: "repeating-linear-gradient(135deg, transparent 0 5px, color-mix(in oklab, var(--text) 12%, transparent) 5px 7px)" }}
                          />
                          {!sg.cut &&
                            kept.map((k, n) => (
                              <div
                                key={n}
                                className="absolute top-0 h-full rounded-[5px] bg-[color-mix(in_oklab,var(--accent)_38%,var(--surface-3))] ring-1 ring-inset ring-accent/50"
                                style={{ left: x(Math.max(k.s, sg.s)) - x(sg.s), width: Math.max(1.5, x(Math.min(k.e, sg.e)) - x(Math.max(k.s, sg.s))) }}
                              />
                            ))}
                          {sg.cut && x(sg.e) - x(sg.s) > 46 && <span className="absolute inset-0 grid place-items-center text-[10px] font-semibold text-ink-4">apagado</span>}
                        </div>
                      );
                    })}

                  {r.key === "video" &&
                    scene?.plan?.shots.map((sh, j) => {
                      const a = scene.timeline.toSource(sh.t0 + 0.001);
                      const b = scene.timeline.toSource(Math.max(sh.t0 + 0.002, sh.t1 - 0.001));
                      const w = x(b) - x(a);
                      const label = { wide: "A", medium: "M", close: "C", xclose: "XC", left: "E", right: "D" }[sh.angle];
                      return (
                        <div key={`sh${j}`} className="pointer-events-none absolute top-0 h-full" style={{ left: x(a), width: Math.max(1, w) }} title={`câmera ${label}`}>
                          {j > 0 && <span className={cn("absolute inset-y-0 left-0 w-px", sh.punch ? "bg-butter" : "bg-white/40")} />}
                          {w > 18 && <span className="absolute left-1 top-0.5 font-mono text-[9px] font-semibold text-white/70">{label}</span>}
                        </div>
                      );
                    })}

                  {r.key === "graphics" &&
                    scene?.plan?.overlays
                      .filter((o) => o.kind !== "flash")
                      .map((o, j) => {
                        const a = scene.timeline.toSource(o.t0 + 0.001);
                        const b = scene.timeline.toSource(o.t1);
                        return (
                          <div
                            key={`ov${j}`}
                            className={cn("absolute bottom-1 h-3 overflow-hidden rounded-[4px] px-1 text-[8px] font-bold leading-3", o.kind === "emphasis" ? "bg-accent/85 text-accent-ink" : "bg-butter/85 text-[#120d07]")}
                            style={{ left: x(a), width: Math.max(10, x(b) - x(a)) }}
                            title={o.kind === "emphasis" ? o.lines.map((l) => l.text).join(" ") : o.kind === "badge" ? `#${o.text}` : o.kind === "emoji" ? o.char : ""}
                          >
                            {o.kind === "emphasis" ? "FRASE" : o.kind === "badge" ? `#${o.text}` : o.kind === "emoji" ? o.char : ""}
                          </div>
                        );
                      })}

                  {r.key === "captions" &&
                    scene?.pages.map((p, j) => (
                      <div
                        key={j}
                        className="absolute top-1 bottom-1 cursor-pointer overflow-hidden rounded-[5px] bg-butter/85 px-1 text-[10px] font-semibold leading-[26px] text-[#120d07] hover:bg-butter"
                        style={{ left: x(p.s), width: Math.max(3, x(p.e) - x(p.s) - 1) }}
                        title={p.words.map((w) => w.text).join(" ")}
                      >
                        {p.words.map((w) => w.text).join(" ")}
                      </div>
                    ))}

                  {r.key === "graphics" && (
                    <>
                      {clip.edits.showHookTitle && clip.edits.hookTitle && (
                        <div className="absolute top-1 bottom-1 truncate rounded-[5px] bg-lilac/80 px-1.5 text-[10px] font-semibold leading-[26px] text-[#140d2b]" style={{ left: x(s0), width: Math.max(4, x(hookEnd) - x(s0)) }}>
                          Gancho
                        </div>
                      )}
                      {clip.edits.cta.enabled && ctaStart !== null && (
                        <div className="absolute top-1 bottom-1 truncate rounded-[5px] bg-mint/80 px-1.5 text-[10px] font-semibold leading-[26px] text-[#062b1d]" style={{ left: x(ctaStart), width: Math.max(4, x(ctaEnd) - x(ctaStart)) }}>
                          CTA
                        </div>
                      )}
                    </>
                  )}

                  {r.key === "audio" && (
                    <>
                      <div className="absolute inset-y-1 flex items-center gap-px" style={{ left: LABEL_W, right: 12 }}>
                        {bars.map((b, j) => (
                          <span key={j} className={cn("flex-1 rounded-full", b.t >= s0 && b.t <= e0 ? "bg-ink-3" : "bg-line-3")} style={{ height: `${b.v * 100}%` }} />
                        ))}
                      </div>
                      {music && <div className="absolute bottom-0.5 h-2 rounded-full bg-accent/70" style={{ left: x(s0), width: x(e0) - x(s0) }} title={music.name} />}
                      {sfxMarks.map((t, j) => (
                        <span key={j} className="absolute top-0.5 size-1.5 -translate-x-1/2 rounded-full bg-butter" style={{ left: x(t) }} />
                      ))}
                    </>
                  )}
                </div>
              );
            })}

            {/* split markers */}
            {clip.edits.splits
              .filter((t) => t > s0 && t < e0 && t >= winS && t <= winE)
              .map((t) => (
                <span key={t} className="pointer-events-none absolute w-px bg-butter" style={{ left: x(t), top: RULER, height: ROW }} />
              ))}

            {/* outside the clip */}
            <div className="pointer-events-none absolute bottom-0 bg-bg/55" style={{ top: RULER - 2, left: LABEL_W, width: Math.max(0, x(s0) - LABEL_W) }} />
            <div className="pointer-events-none absolute bottom-0 bg-bg/55" style={{ top: RULER - 2, left: x(e0), right: 12 }} />

            {/* trim handles */}
            {(["start", "end"] as const).map((edge) => (
              <div key={edge} className="absolute bottom-0 w-3 -translate-x-1/2 cursor-ew-resize" style={{ top: RULER, left: x(edge === "start" ? s0 : e0) }} aria-hidden="true">
                <div className="mx-auto h-full w-[4px] rounded-full bg-butter shadow-[0_0_0_2px_var(--bg)]" />
              </div>
            ))}

            {/* playhead */}
            <div className="pointer-events-none absolute bottom-0 top-0 w-px bg-ink" style={{ left: x(playhead) }}>
              <span className="absolute -top-0.5 left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-ink" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
