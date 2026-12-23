"use client";

import { detectFillers, detectRetakes, detectSilences, energyProfile, backgroundOf, sentences } from "./analysis";
import { calibrationFor, categoryOf } from "./calibration";
import { cloudEnabled, uploadToCloud } from "./cloud";
import { trackFaces } from "./face";
import { ContentBoxCollector } from "./contentBox";
import { autoClipCap, cutEstimator, findClips, findClipsBySilence, selectClips, splitWholeVideo, type Candidate, type CutEstimator } from "./hooks";
import { bedUnder, detectStutters } from "./speech";
import { expectedLanguage, languageLabel, languageNotice, needsTranslation, transcriptionLanguage, translationNotice } from "./language";
import { translateProject } from "./translate";
import { extractAudio, keepAudioTrack, listAudioTracks, poster, probe } from "./media";
import { defaultEdits } from "./presets";
import { keepsOriginal, originalCandidate, originalEdits } from "./editModes";
import { totalOf } from "./scoring";
import { getProject, persistStorage, saveFile, saveProject } from "./store";
import { transcribeLocally } from "./localTranscribe";
import { transcribe, TranscriptionUnavailable, UsageLimitError } from "./transcribe";
import type { ClipScore, Project, ProjectSettings } from "./types";
import type { HookType } from "@/lib/social";

export type StageKey = "read" | "audio" | "silence" | "transcribe" | "hooks" | "faces" | "done";

export const STAGES: { key: StageKey; label: string; hint: string }[] = [
  { key: "read", label: "Lendo o vídeo", hint: "formato, duração e qualidade" },
  { key: "audio", label: "Extraindo o áudio", hint: "direto no seu navegador" },
  { key: "silence", label: "Mapeando silêncios e energia", hint: "onde a voz sobe e onde há pausas" },
  { key: "transcribe", label: "Transcrevendo cada palavra", hint: "legendas com tempo exato" },
  { key: "hooks", label: "Encontrando os ganchos", hint: "frases que param o scroll" },
  { key: "faces", label: "Enquadrando cada cena", hint: "rostos, elementos principais e gameplay" },
];

export type Progress = { stage: StageKey; progress: number; detail?: string };

/** Source files above this size stay only on the device (the free storage tier is small). */
export const CLOUD_SOURCE_LIMIT = 400 * 1024 * 1024;

function id() {
  return `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export async function processVideo(
  file: File,
  settings: ProjectSettings,
  onProgress: (p: Progress) => void,
  opts?: { onCreated?: (id: string) => void; cloudUrl?: string },
): Promise<Project> {
  onProgress({ stage: "read", progress: 0.1 });
  // several audio tracks (original + dubbed versions): keep only the one the creator picked,
  // so the preview, the transcript, the captions and the export all use the same language
  let audioMeta: Project["audio"];
  let trackLanguage: string | null = null;
  const tracks = await listAudioTracks(file).catch(() => []);
  const notices: string[] = [];
  // a track asked for (by index) that this file does not have: say so instead of silently using another
  if (settings.audioTrack !== undefined && settings.audioTrack !== null && !tracks[settings.audioTrack] && settings.audioTrack > 0) {
    const main = tracks.find((t) => t.primary) ?? tracks[0];
    notices.push(
      `A faixa de áudio escolhida não existe neste arquivo${tracks.length ? ` (ele tem ${tracks.length === 1 ? "só 1 faixa" : `${tracks.length} faixas`})` : ""}. ` +
        `Usamos a faixa principal${main?.language ? ` (${languageLabel(main.language)})` : ""}.`,
    );
  }
  if (tracks.length > 1) {
    const want = tracks[settings.audioTrack ?? tracks.findIndex((t) => t.primary)] ?? tracks.find((t) => t.primary) ?? tracks[0];
    trackLanguage = want.language;
    if (!want.primary) {
      onProgress({ stage: "read", progress: 0.15, detail: "separando a faixa de áudio escolhida" });
      file = await keepAudioTrack(file, want.index, (p) => onProgress({ stage: "read", progress: 0.15 + p * 0.05, detail: "separando a faixa de áudio escolhida" }));
    }
    audioMeta = { tracks: tracks.length, chosen: want.index, language: want.language };
  } else if (tracks.length === 1) trackLanguage = tracks[0].language;
  onProgress({ stage: "read", progress: 0.2 });
  const info = await probe(file);
  if (!info.hasAudio) throw new Error("Esse vídeo não tem trilha de áudio — o Clipo precisa da fala para achar os cortes.");
  if (!info.canDecodeAudio) throw new Error("Seu navegador não consegue ler o áudio deste arquivo. Tente exportar em MP4 (H.264/AAC).");
  if (info.duration < 15) throw new Error("O vídeo precisa ter pelo menos 15 segundos.");

  await persistStorage();
  const projectId = id();
  const project: Project = {
    id: projectId,
    name: file.name.replace(/\.[^.]+$/, ""),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    file: { name: file.name, size: file.size, type: file.type, duration: info.duration, width: info.width, height: info.height, fps: info.fps || undefined },
    status: "processing",
    settings,
    words: [],
    silences: [],
    energy: [],
    faces: [],
    fillers: [],
    retakes: [],
    clips: [],
    transcriptSource: "none",
    audio: audioMeta,
    detectedLanguage: expectedLanguage(settings.language, trackLanguage),
    notices: notices.length ? notices : undefined,
  };
  await saveFile(projectId, file);
  project.thumb = info.hasVideo && info.canDecodeVideo ? await poster(file, info.duration) : undefined;
  await saveProject(project);
  opts?.onCreated?.(projectId);
  onProgress({ stage: "read", progress: 1 });

  // the original goes to the cloud in the background while we analyse it
  if (opts?.cloudUrl) {
    project.cloud = { status: "done", url: opts.cloudUrl };
    await saveProject(project);
  } else if (cloudEnabled() && settings.cloud !== false && file.size <= CLOUD_SOURCE_LIMIT) void backupSource(project, file);

  try {
    // plan hours are charged on the server, once per project, before any processing
    await meterProject(projectId, info.duration);
    const samples = await extractAudio(file, info.duration, (p) => onProgress({ stage: "audio", progress: p }));

    onProgress({ stage: "silence", progress: 0.3 });
    const energy = energyProfile(samples, 0.1);
    // fine-grained pauses (≥ 0.15 s): fast categories cut them, the others keep them
    const silences = detectSilences(energy, 0.1, 0.15);
    project.energy = energy.map((v) => Math.round(v * 10) / 10);
    project.silences = silences;
    onProgress({ stage: "silence", progress: 1 });

    // Whisper always detects; the creator's pick and the track tag are only what we expect to hear
    const expected = expectedLanguage(settings.language, trackLanguage);
    const lang = transcriptionLanguage();
    try {
      const { words, language: heard } = await transcribe(
        samples,
        silences,
        info.duration,
        lang,
        (d, t) => onProgress({ stage: "transcribe", progress: t ? d / t : 0, detail: `${d} de ${t} partes` }),
        settings.dictionary ?? "",
        projectId,
      );
      project.words = words;
      project.transcriptSource = "whisper";
      project.detectedLanguage = heard ?? project.detectedLanguage ?? null;
    } catch (err) {
      if (!(err instanceof TranscriptionUnavailable)) throw err;
      // no server transcriber: run Whisper on the device itself (already charged above)
      try {
        onProgress({ stage: "transcribe", progress: 0, detail: "transcrevendo no seu aparelho (Whisper)" });
        const local = await transcribeLocally(samples, expected ?? lang, (stage, p) =>
          onProgress({
            stage: "transcribe",
            progress: stage === "download" ? p * 0.25 : 0.25 + p * 0.75,
            detail: stage === "download" ? `baixando o modelo de voz (só na 1ª vez) · ${Math.round(p * 100)}%` : `transcrevendo no seu aparelho · ${Math.round(p * 100)}%`,
          }),
        );
        project.words = local.words;
        project.detectedLanguage = local.language ?? project.detectedLanguage ?? null;
        project.transcriptSource = "local";
      } catch (localErr) {
        console.warn("local transcription failed", localErr);
        onProgress({ stage: "transcribe", progress: 1, detail: "transcrição indisponível — cortando pelas pausas" });
      }
    }
    if (project.transcriptSource !== "none") {
      const note = languageNotice(expected, project.detectedLanguage ?? null);
      if (note) project.notices = [...(project.notices ?? []), note];
    }

    onProgress({ stage: "hooks", progress: 0.2 });
    const category = categoryOf(settings.editPreset, settings.category);
    // hesitations plus stutters ("escuta, escuta", "pre- presente"): only cut when the creator keeps "remove fillers" on
    project.fillers = [...new Set([...detectFillers(project.words), ...detectStutters(project.words)])].sort((a, b) => a - b);
    project.retakes = settings.removeRetakes ? detectRetakes(sentences(project.words)) : [];
    const hasWords = project.words.length > 0;
    // everything that cuts or adds is off: the original, whole (engine/editModes.ts)
    const original = keepsOriginal(settings);
    if (original) {
      project.retakes = [];
      project.notices = [...(project.notices ?? []), "Cortes, silêncios, legendas e efeitos desligados: o vídeo foi mantido inteiro, com a duração original."];
    }
    // the chosen length is the clip the creator gets: measured after the pauses, retakes and fillers the edit removes
    const cut = original ? undefined : finalCuts(project, settings);
    let candidates: (Candidate & { hookLine?: string })[] = original
      ? [originalCandidate(info.duration, project.name, project.words)]
      : settings.wholeVideo && hasWords
        ? splitWholeVideo({ words: project.words, energy: project.energy, silences, length: settings.clipLength, category, language: project.detectedLanguage, cut })
        : hasWords
          ? findClips({
              words: project.words,
              energy: project.energy,
              silences,
              duration: info.duration,
              length: settings.clipLength,
              maxClips: settings.maxClips,
              keywords: settings.keywords,
              extra: settings.useAI ? Math.min(8, settings.maxClips > 0 ? settings.maxClips : autoClipCap(info.duration)) : 0,
              category,
              language: project.detectedLanguage,
              cut,
            })
          : findClipsBySilence({ duration: info.duration, silences, energy: project.energy, length: settings.clipLength, maxClips: settings.maxClips > 0 ? settings.maxClips : autoClipCap(info.duration), category });

    // a video shorter than the category's minimum (or with no span of the right length) still
    // gets clips: the whole speech, split on sentences, instead of an empty project
    if (!original && !candidates.length && hasWords)
      candidates = splitWholeVideo({ words: project.words, energy: project.energy, silences, length: settings.clipLength, category, language: project.detectedLanguage, cut });

    // the AI reads every candidate and scores it; the rules keep pace and duration honest
    if (settings.useAI && hasWords && !original) {
      onProgress({ stage: "hooks", progress: 0.45, detail: "a IA está lendo cada corte" });
      const ai = await reviewWithAI(candidates, project.detectedLanguage ?? undefined).catch((e) => {
        console.warn("AI review failed", e);
        return null;
      });
      if (ai) {
        candidates = candidates.map((c, i) => merge(c, ai.results.get(`k${i}`)));
        project.aiProvider = ai.provider;
      }
    }
    // a manual number is a ceiling; "Automático" (0) keeps only the clips that hold up on their own
    if (!settings.wholeVideo && !original) candidates = selectClips(candidates, settings.maxClips, info.duration);

    // automatic music only over a clean voice: never a second track over the original's music/game/crowd,
    // and not when the speech is too dense to tell (the creator can still pick a track)
    const background = backgroundOf(project.energy, project.words);
    const bed = background !== "clean";
    project.clips = candidates.map((c, i) => {
      const made = defaultEdits({ ...settings }, c.hookLine || c.title);
      const edits = original ? originalEdits(made) : made;
      // new projects: pause cuts never go through a word (older projects keep their timeline)
      edits.speechGuard = true;
      // music or a band under this stretch of speech: only long pauses go, so the bed does not skip at every cut
      if (edits.removeSilence && bedUnder(project.energy, project.words, c.start, c.end)) edits.minSilence = Math.max(edits.minSilence, 0.6);
      if (bed && !settings.styleOverrides?.music?.track && !settings.styleOverrides?.music?.url) edits.music = { ...edits.music, track: null };
      if (settings.format === "16:9" && info.height > info.width) edits.layout = "blur";
      return {
        id: `c${i + 1}`,
        start: c.start,
        end: c.end,
        title: c.title,
        hook: c.hook,
        score: c.score,
        scoreInfo: c.scoreInfo,
        reasons: c.reasons,
        hookLine: c.hookLine,
        status: "pending" as const,
        edits,
      };
    });
    // captions, titles and hooks in the language the creator chose (the audio stays original)
    const target = settings.captionLanguage;
    if (project.clips.length && project.words.length && needsTranslation(target, project.detectedLanguage ?? null)) {
      onProgress({ stage: "hooks", progress: 0.9, detail: `traduzindo legendas para ${languageLabel(target!)}` });
      const result = await translateProject(project, target!);
      if (!result.ok) console.warn("caption translation failed", result.error);
      project.notices = [...(project.notices ?? []), translationNotice(target!, project.detectedLanguage ?? null, result)];
    }
    onProgress({ stage: "hooks", progress: 1, detail: `${project.clips.length} cortes encontrados` });
    await saveProject(project);

    if (settings.faceTracking && info.hasVideo && info.canDecodeVideo && project.clips.length) {
      try {
        const cuts: number[] = [];
        const saliency: NonNullable<Project["saliency"]> = [];
        const borders = new ContentBoxCollector();
        const subjects: NonNullable<Project["subjects"]> = [];
        project.faces = await trackFaces(
          file,
          project.clips.map((c) => ({ s: c.start, e: c.end })),
          3, // detections per second (was 2): steadier framing on gestures
          (p) => onProgress({ stage: "faces", progress: p }),
          cuts,
          saliency,
          borders,
          subjects,
        );
        project.sceneCuts = cuts;
        project.saliency = saliency;
        project.subjects = subjects;
        project.contentBox = borders.result();
      } catch (err) {
        console.warn("face tracking failed", err);
      }
    }
    onProgress({ stage: "faces", progress: 1 });

    project.status = "ready";
    await saveProject(project);
    onProgress({ stage: "done", progress: 1 });
    return project;
  } catch (err) {
    project.status = "error";
    project.error = err instanceof Error ? err.message : String(err);
    await saveProject(project);
    throw err;
  }
}

/** The server must accept the charge before any processing on the device (plan hours and free-trial limits). */
async function meterProject(projectId: string, seconds: number) {
  const r = await fetch("/api/usage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seconds, projectId }) }).catch(() => null);
  if (!r) throw new Error("Sem conexão com o servidor para validar seu plano. Verifique a internet e tente de novo.");
  if (r.status === 402) {
    const j = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new UsageLimitError(j?.error ?? "Você usou todas as horas do seu plano neste mês. Faça upgrade em Planos para continuar.");
  }
  if (!r.ok) throw new Error("Não foi possível validar seu plano agora. Tente de novo em instantes.");
}

/** Uploads the original to cloud storage and records where it lives. */
export async function backupSource(project: Project, file: Blob) {
  const setCloud = async (cloud: Project["cloud"]) => {
    project.cloud = cloud;
    const fresh = await getProject(project.id);
    if (fresh && fresh !== project) {
      fresh.cloud = cloud;
      await saveProject(fresh);
    } else await saveProject(project);
  };
  try {
    await setCloud({ status: "uploading", progress: 0 });
    let last = 0;
    const url = await uploadToCloud("videos", `${project.id}-${project.file.name}`, file, (p) => {
      if (p - last < 0.1) return;
      last = p;
      project.cloud = { status: "uploading", progress: p };
    });
    await setCloud({ status: "done", url });
  } catch (err) {
    console.warn("cloud backup failed", err);
    await setCloud({ status: "error", error: err instanceof Error ? err.message : "falha no envio" }).catch(() => {});
  }
}

// ---------------------------------------------------------------- AI review

type AiResult = {
  id: string;
  hook: number;
  clarity: number;
  value: number;
  emotion: number;
  title: string;
  hookLine: string;
  hookType: HookType;
  why: string[];
  keep: boolean;
};

async function reviewWithAI(cands: Candidate[], language?: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 110_000);
  try {
    const r = await fetch("/api/ai/clips", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({ language, candidates: cands.slice(0, 24).map((c, i) => ({ id: `k${i}`, text: c.text, duration: c.end - c.start })) }),
    });
    if (!r.ok) return null;
    const data = (await r.json()) as { provider: string; results: AiResult[] };
    return { provider: data.provider, results: new Map(data.results.map((x) => [x.id, x])) };
  } finally {
    clearTimeout(timer);
  }
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Blends the AI's reading with the measurable signals. */
function merge(c: Candidate, ai: AiResult | undefined): Candidate & { hookLine?: string } {
  if (!ai) return c;
  const b = c.scoreInfo.breakdown;
  const breakdown = {
    hook: r1(0.65 * ai.hook + 0.35 * b.hook),
    clarity: r1(0.6 * ai.clarity + 0.4 * b.clarity),
    value: r1(0.45 * ai.value + 0.25 * ai.emotion + 0.3 * b.value),
    pace: b.pace,
    fit: b.fit,
  };
  let total = totalOf(breakdown);
  const weaknesses = [...c.scoreInfo.weaknesses];
  if (!ai.keep) {
    total = Math.min(total, 40);
    weaknesses.unshift("a IA acha que não funciona sozinho");
  }
  const why = ai.why.map((w) => w.trim()).filter(Boolean);
  const scoreInfo: ClipScore = {
    total,
    breakdown,
    source: "ia",
    strengths: [...why.slice(0, 2), ...c.scoreInfo.strengths].slice(0, 3),
    weaknesses: weaknesses.slice(0, 2),
  };
  return {
    ...c,
    title: ai.title?.trim() || c.title,
    hook: ai.hookType ?? c.hook,
    hookLine: ai.hookLine?.trim() || undefined,
    score: total,
    scoreInfo,
    reasons: scoreInfo.strengths,
  };
}

/** What the timeline of a new clip will remove, with the same edits the clips get (engine/timing.ts). */
function finalCuts(project: Project, settings: ProjectSettings): CutEstimator | undefined {
  const edits = defaultEdits({ ...settings }, "");
  const ranges = [
    ...(settings.removeRetakes ? project.retakes : []),
    ...(settings.removeFillers ? project.fillers.map((i) => project.words[i]).filter(Boolean).map((w) => ({ s: w.s - 0.02, e: w.e + 0.03 })) : []),
  ];
  if (!edits.removeSilence && !ranges.length) return undefined;
  const pad = calibrationFor(edits.preset, settings.category).silence.pad;
  return cutEstimator({ silences: edits.removeSilence ? project.silences : [], minSilence: edits.minSilence, pad, ranges });
}
