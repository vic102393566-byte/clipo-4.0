"use client";

import { useEffect, useState } from "react";
import type { CaptionFont } from "@/engine/captions";
import { buildScene, drawFrame, ensureFonts, outputSize } from "@/engine/compose";
import { cropPath } from "@/engine/face";
import type { Project } from "@/engine/types";

/** Renders one composed still per clip with a single shared <video> element. */
export function useClipPosters(project: Project | null | undefined, fileUrl: string | null, fonts: Record<CaptionFont, string> | null) {
  const [posters, setPosters] = useState<Record<string, string>>({});
  const signature = project ? project.clips.map((c) => `${c.id}:${c.start}:${c.edits.captionStyle}:${c.edits.format}:${c.edits.layout}:${c.edits.hookTitle}`).join("|") : "";

  useEffect(() => {
    if (!project || !fileUrl || !fonts || !project.clips.length) return;
    let alive = true;
    const v = document.createElement("video");
    v.src = fileUrl;
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    const cropX = cropPath(project.faces, project.sceneCuts);

    const seek = (t: number) =>
      new Promise<void>((resolve) => {
        const done = () => {
          v.removeEventListener("seeked", done);
          resolve();
        };
        v.addEventListener("seeked", done);
        v.currentTime = t;
        setTimeout(done, 2500);
      });

    (async () => {
      await new Promise<void>((resolve) => {
        if (v.readyState >= 1) resolve();
        else v.addEventListener("loadedmetadata", () => resolve(), { once: true });
      });
      for (const clip of project.clips) {
        if (!alive) return;
        await ensureFonts(fonts, clip.edits.captionStyle);
        const scene = buildScene(project, clip, cropX, fonts);
        const firstWord = scene.pages[0]?.s ?? scene.timeline.ranges[0].s;
        const t = Math.min(scene.timeline.ranges[0].e - 0.05, Math.max(scene.timeline.ranges[0].s + 0.4, firstWord + 0.35));
        await seek(t);
        const { width, height } = outputSize(clip.edits.format, 640);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        const showTitle = { ...scene, clip: { ...clip, edits: { ...clip.edits, showHookTitle: false, progressBar: false } } };
        drawFrame(ctx, width, height, v, v.videoWidth, v.videoHeight, t, showTitle);
        const url = canvas.toDataURL("image/jpeg", 0.78);
        if (alive) setPosters((p) => ({ ...p, [clip.id]: url }));
      }
    })();

    return () => {
      alive = false;
      v.removeAttribute("src");
      v.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, fileUrl, fonts]);

  return posters;
}
