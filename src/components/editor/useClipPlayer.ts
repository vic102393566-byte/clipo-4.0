"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CaptionFont } from "@/engine/captions";
import { buildScene, drawFrame, ensureFonts, type Scene } from "@/engine/compose";
import { cropPath } from "@/engine/face";
import { createSfxPlayer } from "@/engine/sfx";
import type { Clip, Project } from "@/engine/types";

type Options = {
  project: Project;
  clip: Clip;
  fileUrl: string | null;
  canvas: HTMLCanvasElement | null;
  width: number;
  height: number;
  fonts: Record<CaptionFont, string> | null;
  muted?: boolean;
  loop?: boolean;
  onEnded?: () => void;
};

/**
 * Plays a clip through the shared compositor: a hidden <video> provides frames
 * and audio, cuts are skipped live (jump cuts), the canvas shows the final look.
 */
export function useClipPlayer({ project, clip, fileUrl, canvas, width, height, fonts, muted = false, loop = true, onEnded }: Options) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [tOut, setTOut] = useState(0);
  const [ready, setReady] = useState(false);

  const cropX = useMemo(() => cropPath(project.faces, project.sceneCuts), [project.faces, project.sceneCuts]);
  const scene: Scene | null = useMemo(
    () => (fonts ? buildScene(project, clip, cropX, fonts) : null),
    [project, clip, cropX, fonts],
  );
  // latest values for the frame loop (written after render, read in callbacks)
  const sceneRef = useRef(scene);
  const canvasRef = useRef(canvas);
  useLayoutEffect(() => {
    sceneRef.current = scene;
    canvasRef.current = canvas;
  }, [scene, canvas]);
  const sfx = useRef<ReturnType<typeof createSfxPlayer> | null>(null);
  useEffect(() => {
    sfx.current = createSfxPlayer();
    return () => sfx.current?.close();
  }, []);

  // one hidden video element per player
  useEffect(() => {
    if (!fileUrl) return;
    const v = document.createElement("video");
    v.src = fileUrl;
    v.preload = "auto";
    v.playsInline = true;
    v.crossOrigin = "anonymous";
    v.muted = muted;
    videoRef.current = v;
    const onReady = () => setReady(true);
    v.addEventListener("loadeddata", onReady);
    return () => {
      v.pause();
      v.removeEventListener("loadeddata", onReady);
      v.removeAttribute("src");
      v.load();
      videoRef.current = null;
      setReady(false);
    };
  }, [fileUrl, muted]);

  const draw = useCallback(() => {
    const v = videoRef.current;
    const s = sceneRef.current;
    const cv = canvasRef.current;
    if (!v || !s || !cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    if (cv.width !== width || cv.height !== height) {
      cv.width = width;
      cv.height = height;
    }
    const hasFrame = v.readyState >= 2;
    drawFrame(ctx, width, height, hasFrame ? v : null, v.videoWidth, v.videoHeight, v.currentTime, s);
    // canvas is read through its ref; listed so a new canvas redraws
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, width, height]);

  // fonts first, then redraw whenever the scene changes
  useEffect(() => {
    if (!fonts) return;
    let alive = true;
    ensureFonts(fonts, clip.edits.captionStyle).then(() => alive && draw());
    return () => {
      alive = false;
    };
  }, [fonts, clip.edits.captionStyle, draw]);

  useEffect(() => {
    if (!playing) draw();
  }, [scene, draw, playing, ready]);

  const seekOut = useCallback((t: number) => {
    const v = videoRef.current;
    const s = sceneRef.current;
    if (!v || !s) return;
    v.currentTime = s.timeline.toSource(t);
    setTOut(t);
    sfx.current?.reset(t);
    const onSeeked = () => {
      draw();
      v.removeEventListener("seeked", onSeeked);
    };
    v.addEventListener("seeked", onSeeked);
  }, [draw]);

  // put the playhead at the clip start when the clip changes
  useEffect(() => {
    if (ready) seekOut(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, clip.id]);

  const tickRef = useRef<() => void>(() => {});
  const tick = useCallback(() => {
    const v = videoRef.current;
    const s = sceneRef.current;
    if (!v || !s) return;
    const t = v.currentTime;
    const out = s.timeline.toOutput(t);
    if (out === null) {
      const next = s.timeline.nextKept(t);
      if (next === null || t >= s.timeline.ranges[s.timeline.ranges.length - 1].e) {
        if (loop) v.currentTime = s.timeline.ranges[0].s;
        else {
          v.pause();
          setPlaying(false);
          onEnded?.();
          return;
        }
      } else v.currentTime = next;
    } else {
      setTOut(out);
      if (!v.muted) void sfx.current?.tick(out, s.cues);
    }
    draw();
    rafRef.current = requestAnimationFrame(() => tickRef.current());
  }, [draw, loop, onEnded]);
  useLayoutEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  const play = useCallback(async () => {
    const v = videoRef.current;
    const s = sceneRef.current;
    if (!v || !s) return;
    if (s.timeline.toOutput(v.currentTime) === null) v.currentTime = s.timeline.ranges[0].s;
    sfx.current?.reset(s.timeline.toOutput(v.currentTime) ?? 0);
    try {
      await v.play();
      setPlaying(true);
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setPlaying(false);
    }
  }, [tick]);

  const pause = useCallback(() => {
    videoRef.current?.pause();
    cancelAnimationFrame(rafRef.current);
    setPlaying(false);
    draw();
  }, [draw]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  /** live audio controls without recreating the video element */
  const setMuted = useCallback((m: boolean) => {
    if (videoRef.current) videoRef.current.muted = m;
  }, []);
  const setVolume = useCallback((vol: number) => {
    if (videoRef.current) videoRef.current.volume = vol;
  }, []);

  return {
    playing,
    ready,
    tOut,
    duration: scene?.timeline.duration ?? clip.end - clip.start,
    scene,
    video: videoRef,
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    seekOut,
    setMuted,
    setVolume,
    redraw: draw,
  };
}
