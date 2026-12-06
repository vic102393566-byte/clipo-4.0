"use client";

import { useEffect, useRef } from "react";
import type { Scene } from "@/engine/compose";
import { musicPreviewUrl } from "@/engine/music";
import type { Clip } from "@/engine/types";

/**
 * The clip's extra audio layers, kept in step with the live player: the music
 * track (ducked under speech) and the AI narration (the original audio dips
 * under it). Shared by the editor and the "Assistir" player, so both sound
 * like the exported file.
 */
export function useClipAudio({
  clip,
  scene,
  playing,
  tOut,
  duration,
  muted,
  volume = 1,
  setVideoVolume,
}: {
  clip: Clip;
  scene: Scene | null;
  playing: boolean;
  tOut: number;
  duration: number;
  muted: boolean;
  /** master volume 0–1 (the player's volume control) */
  volume?: number;
  setVideoVolume: (v: number) => void;
}) {
  // ---------- music ----------
  const musicRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const id = clip.edits.music.track;
    const remote = clip.edits.music.url;
    musicRef.current?.pause();
    musicRef.current = null;
    if (!id && !remote) return;
    let alive = true;
    let url = "";
    musicPreviewUrl(id ?? "", duration + 1, remote).then((u) => {
      if (!alive) return URL.revokeObjectURL(u);
      url = u;
      const a = new Audio(u);
      a.loop = true;
      musicRef.current = a;
    });
    return () => {
      alive = false;
      musicRef.current?.pause();
      if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
    };
  }, [clip.edits.music.track, clip.edits.music.url, duration]);

  // ---------- narration ----------
  const voiceRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    voiceRef.current?.pause();
    voiceRef.current = clip.edits.voice?.url ? new Audio(clip.edits.voice.url) : null;
    return () => voiceRef.current?.pause();
  }, [clip.edits.voice?.url]);

  useEffect(() => {
    const a = voiceRef.current;
    const vo = clip.edits.voice;
    const speaking = !!a && !!vo && playing && !muted && tOut < vo.duration;
    setVideoVolume(Math.max(0, Math.min(1, volume * (speaking ? 0.3 : 1))));
    if (!a || !vo) return;
    if (speaking) {
      a.volume = Math.min(1, vo.volume * volume);
      if (Math.abs(a.currentTime - tOut) > 0.3) a.currentTime = tOut;
      if (a.paused) void a.play().catch(() => {});
    } else if (!a.paused) a.pause();
  }, [playing, tOut, muted, volume, clip.edits.voice, setVideoVolume]);

  useEffect(() => {
    const a = musicRef.current;
    if (!a) return;
    if (playing && !muted) {
      if (Math.abs(a.currentTime - tOut) > 0.35) a.currentTime = tOut % Math.max(1, a.duration || duration);
      if (a.paused) void a.play().catch(() => {});
      const speaking = scene?.pages.some((p) =>
        p.words.some((w) => {
          const o = scene.timeline.toOutput(w.s);
          const o2 = scene.timeline.toOutput(w.e);
          return o !== null && o2 !== null && tOut >= o && tOut <= o2;
        }),
      );
      a.volume = Math.min(1, clip.edits.music.volume * (clip.edits.music.duck && speaking ? 0.35 : 1) * 1.6 * volume);
    } else if (!a.paused) a.pause();
  }, [playing, tOut, muted, volume, scene, clip.edits.music, duration]);
}
