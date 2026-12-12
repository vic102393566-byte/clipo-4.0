"use client";

import { errorEvent } from "@/lib/feedback";
import { sendFeedback } from "@/lib/feedback-client";
import { userMessage } from "@/lib/user-error";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  BookOpenText,
  Broom,
  CheckCircle,
  ClosedCaptioning,
  CloudArrowDown,
  FilmStrip,
  FileVideo,
  Link as LinkIcon,
  MagicWand,
  MagnifyingGlass,
  Scissors,
  Sparkle,
  UploadSimple,
  UserFocus,
  Warning,
  X,
  YoutubeLogo,
} from "@phosphor-icons/react";
import { hours, refreshUsage, useUsage, videoLeft } from "@/components/shell/useUsage";
import { CaptionStylePicker } from "@/components/editor/CaptionStylePicker";
import { captionFontClass } from "@/engine/captionFonts";
import { styleById } from "@/engine/captions";
import { downloadToBlob } from "@/engine/cloud";
import { CALIBRATION, CATEGORIES, CATEGORY_CAPTION_STYLE, categoryOf, isCategory } from "@/engine/calibration";
import { LANGUAGES, languageLabel } from "@/engine/language";
import { listAudioTracks, type AudioTrackInfo } from "@/engine/media";
import { processVideo, STAGES, type Progress, type StageKey } from "@/engine/pipeline";
import { EDIT_PRESETS, presetById } from "@/engine/presets";
import { EDIT_MODES, editModeById } from "@/engine/editModes";
import { analyzeReference } from "@/engine/reference";
import { LENGTH_PRESETS, type ClipEdits, type ClipLength, type Format, type ProjectSettings } from "@/engine/types";
import { askPermission, notify } from "@/lib/notify";
import type { EditTemplate } from "@/lib/templates";
import { cn, fmt } from "@/lib/utils";
import { DriveImport } from "./DriveImport";

const ROTATING = ["10 cortes virais", "uma semana de posts", "legendas karaokê", "Reels, TikTok e Shorts"];

const RECIPES = [
  { id: "viral", label: "Cortes virais", icon: Scissors, hint: "acha os melhores ganchos" },
  { id: "whole", label: "Corte completo", icon: FilmStrip, hint: "o vídeo inteiro em cortes seguidos" },
  { id: "clean", label: "Limpar gravação", icon: Broom, hint: "tira silêncios, vícios e takes" },
  { id: "captions", label: "Só legendas", icon: ClosedCaptioning, hint: "o vídeo inteiro legendado" },
  { id: "chapters", label: "Capítulos YouTube", icon: YoutubeLogo, hint: "trechos longos na horizontal" },
] as const;
type RecipeId = (typeof RECIPES)[number]["id"];

const FORMATS: { id: Format; label: string; w: number; h: number }[] = [
  { id: "9:16", label: "Vertical", w: 9, h: 16 },
  { id: "1:1", label: "Quadrado", w: 12, h: 12 },
  { id: "4:5", label: "Feed", w: 11, h: 14 },
  { id: "16:9", label: "Horizontal", w: 16, h: 9 },
];

const DEFAULTS: ProjectSettings = {
  // detected by the transcriber: a forced language made Whisper translate (English audio → Portuguese captions)
  language: "auto",
  // captions, titles and descriptions in Brazilian Portuguese; translated only when the audio is in another language
  captionLanguage: "pt",
  clipLength: "auto",
  format: "9:16",
  captionStyle: "marca-texto",
  editPreset: "viral",
  faceTracking: true,
  removeSilence: true,
  removeFillers: true,
  removeRetakes: true,
  keywords: "",
  maxClips: 0, // 0 = Automático: as many good clips as the video has
};

const BRAND_KEY = "clipo-brand-kit";
type BrandKit = Partial<Pick<ProjectSettings, "captionStyle" | "editPreset" | "dictionary" | "cta" | "styleOverrides" | "styleNote" | "format">>;

function loadKit(): BrandKit {
  try {
    return JSON.parse(localStorage.getItem(BRAND_KEY) ?? "{}") as BrandKit;
  } catch {
    return {};
  }
}

export function CreateView({ transcription, provider, ai = false, aiProvider }: { transcription: boolean; provider: string | null; ai?: boolean; aiProvider?: string | null }) {
  const router = useRouter();
  const usage = useUsage();
  const [file, setFile] = useState<File | null>(null);
  const [cloudUrl, setCloudUrl] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [recipe, setRecipe] = useState<RecipeId>("viral");
  const [settings, setSettings] = useState<ProjectSettings>({ ...DEFAULTS, useAI: ai });
  const [progress, setProgress] = useState<Record<StageKey, Progress> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rot, setRot] = useState(0);
  const [tracks, setTracks] = useState<AudioTrackInfo[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // dubbed videos carry one audio track per language: let the creator pick which one is used
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(() => alive && setTracks([]));
    if (!file) return;
    listAudioTracks(file)
      .then((t) => {
        if (!alive) return;
        setTracks(t);
        const primary = t.findIndex((x) => x.primary);
        setSettings((s) => ({ ...s, audioTrack: t.length > 1 ? Math.max(0, primary) : undefined }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [file]);

  const [templates, setTemplates] = useState<EditTemplate[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  function pickTemplate(t: EditTemplate | null) {
    setTemplateId(t?.id ?? null);
    if (!t) return setSettings((s) => ({ ...s, styleOverrides: undefined, styleNote: undefined }));
    setSettings((s) => ({
      ...s,
      editPreset: t.edits.preset ?? s.editPreset,
      captionStyle: t.edits.captionStyle ?? s.captionStyle,
      format: t.edits.format ?? s.format,
      styleOverrides: t.edits,
      styleNote: `Modelo: ${t.name}`,
    }));
  }

  // the brand kit (saved in Settings) pre-fills the choices
  useEffect(() => {
    const kit = loadKit();
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { brand?: BrandKit & { templates?: EditTemplate[]; defaultTemplate?: string } } | null) => {
        const { templates: list = [], defaultTemplate, ...brand } = j?.brand ?? {};
        const merged = { ...kit, ...brand };
        setTemplates(list);
        setSettings((s) => ({ ...s, ...Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined && v !== null && v !== "")) }));
        // the creator's default template wins over the loose brand choices
        const def = list.find((t) => t.id === defaultTemplate);
        if (def) pickTemplate(def);
      })
      .catch(() => setSettings((s) => ({ ...s, ...kit })));
  }, []);

  useEffect(() => {
    const t = setInterval(() => setRot((r) => (r + 1) % ROTATING.length), 2600);
    return () => clearInterval(t);
  }, []);

  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const pick = useCallback((f: File | undefined | null, fromCloud?: string) => {
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)) {
      setError("Envie um arquivo de vídeo (MP4, MOV ou WebM).");
      return;
    }
    setError(null);
    setFile(f);
    setCloudUrl(fromCloud ?? null);
    setUrl(URL.createObjectURL(f));
    setDuration(null);
  }, []);

  function applyRecipe(id: RecipeId) {
    setRecipe(id);
    setSettings((s) => {
      // the format the creator picked is never changed behind their back
      if (id === "whole") return { ...s, wholeVideo: true, clipLength: s.clipLength === "auto" ? "medium" : s.clipLength, maxClips: 99 };
      s = { ...s, wholeVideo: false };
      if (id === "clean") return { ...s, clipLength: "xl", maxClips: 3, removeSilence: true, removeFillers: true, removeRetakes: true };
      if (id === "captions") return { ...s, clipLength: "xl", maxClips: 1 };
      if (id === "chapters") return { ...s, format: "16:9", clipLength: "xl", maxClips: 6 };
      return { ...s, clipLength: "auto", maxClips: 0 };
    });
  }

  const set = <K extends keyof ProjectSettings>(k: K, v: ProjectSettings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  // free caption translation offered by the server (no paid service)
  const [canTranslate, setCanTranslate] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/ai/translate")
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((j: { available?: boolean }) => live && setCanTranslate(!!j.available))
      .catch(() => live && setCanTranslate(false));
    return () => {
      live = false;
    };
  }, []);

  const remaining = usage?.remainingSeconds ?? null;
  const trial = usage?.trial ?? null;
  // the free trial's 2 h are exact and its 24 h block everything; paid plans keep their 30 s slack
  const overLimit = (trial?.expired ?? false) || (remaining !== null && duration !== null && duration > remaining + (trial ? 0 : 30));

  async function start() {
    if (!file) return;
    if (overLimit)
      return setError(
        trial?.expired
          ? "Seu teste grátis de 24 horas terminou. Assine um plano para continuar processando vídeos."
          : trial
            ? "Esse vídeo passa das horas que restam no seu teste grátis. Assine um plano ou envie um trecho menor."
            : "Esse vídeo passa das horas que restam no seu plano este mês. Faça upgrade em Planos ou envie um trecho menor.",
      );
    setError(null);
    void askPermission();
    const init = Object.fromEntries(STAGES.map((s) => [s.key, { stage: s.key, progress: 0 }])) as Record<StageKey, Progress>;
    setProgress(init);
    try {
      const project = await processVideo(
        file,
        settings,
        (p) =>
          setProgress((prev) => {
            if (!prev) return prev;
            const next = { ...prev, [p.stage]: p };
            // everything before the current stage is complete
            const idx = STAGES.findIndex((s) => s.key === p.stage);
            STAGES.forEach((s, i) => {
              if (i < idx) next[s.key] = { ...next[s.key], progress: 1 };
            });
            return next;
          }),
        { cloudUrl: cloudUrl ?? undefined },
      );
      void refreshUsage();
      notify("ready", "Seus cortes estão prontos", `${project.clips.length} cortes de “${project.name}”`, `/projetos/${project.id}`);
      setTimeout(() => router.push(`/projetos/${project.id}`), 700);
    } catch (e) {
      setError(userMessage(e, "Algo deu errado ao processar o vídeo."));
      sendFeedback(errorEvent("process", e));
      setProgress(null);
    }
  }

  const minutes = duration ? Math.max(1, Math.ceil(duration / 60)) : null;

  return (
    <div className={cn("mx-auto max-w-[1180px] px-4 py-6 sm:px-6 lg:px-10 lg:py-10", captionFontClass)}>
      <AnimatePresence mode="wait">
        {progress ? (
          <Processing key="processing" progress={progress} fileName={file?.name ?? ""} thumbUrl={url} />
        ) : (
          <motion.div key="form" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.4 }}>
            {/* hero */}
            <div className="mx-auto max-w-3xl text-center">
              <p className="eyebrow mb-4">Novo projeto</p>
              <h1 className="text-[2.1rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[3.2rem]">
                Um vídeo longo vira{" "}
                <span className="relative inline-grid align-bottom">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={rot}
                      initial={{ y: "60%", opacity: 0, filter: "blur(6px)" }}
                      animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
                      exit={{ y: "-60%", opacity: 0, filter: "blur(6px)" }}
                      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                      className="hl col-start-1 row-start-1 whitespace-nowrap"
                    >
                      {ROTATING[rot]}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </h1>
              <p className="mx-auto mt-4 max-w-xl text-ink-3">
                Envie o vídeo bruto. O Clipo transcreve, a IA avalia cada trecho, corta no ponto certo, legenda, enquadra e edita no ritmo que você escolher.
              </p>
            </div>

            {!transcription && (
              <div className="mx-auto mt-6 flex max-w-3xl gap-3 rounded-2xl border border-warning/30 bg-[color-mix(in_oklab,var(--warning)_10%,transparent)] p-4 text-sm">
                <Warning weight="fill" className="mt-0.5 size-5 shrink-0 text-warning" />
                <p className="text-ink-2">
                  <strong className="text-ink">Transcrição no próprio aparelho.</strong> A fala é transcrita no seu navegador: pode demorar um pouco mais, e na primeira vez o Clipo baixa o modelo de voz (~80 MB).
                </p>
              </div>
            )}

            {/* recipes: wrap instead of scrolling, so nothing is cut at the edges */}
            <div className="mx-auto mt-8 flex max-w-3xl flex-wrap justify-center gap-2">
              {RECIPES.map((r) => {
                const Icon = r.icon;
                const on = recipe === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => applyRecipe(r.id)}
                    title={r.hint}
                    aria-pressed={on}
                    className={cn(
                      "flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-all sm:px-4",
                      on ? "border-transparent bg-ink text-bg" : "border-line-2 text-ink-2 hover:border-line-3 hover:text-ink",
                    )}
                  >
                    <Icon weight={on ? "fill" : "regular"} className="size-4" />
                    {r.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-center text-xs text-ink-4">{RECIPES.find((r) => r.id === recipe)?.hint}</p>

            <div className={cn("mt-6 grid gap-5", file && "lg:grid-cols-[1fr_420px]")}>
              {/* drop zone / preview */}
              <div className="min-w-0">
                {!file ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      pick(e.dataTransfer.files?.[0]);
                    }}
                    className={cn(
                      "relative mx-auto max-w-3xl overflow-hidden rounded-[28px] border-2 border-dashed p-6 text-center transition-all sm:p-12",
                      dragging ? "scale-[1.01] border-accent bg-accent-soft" : "border-line-3 bg-surface",
                    )}
                  >
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_50%_0%,var(--accent-soft),transparent_70%)]" />
                    <div className="relative">
                      <div className="mx-auto grid size-16 place-items-center rounded-[22px] bg-accent text-accent-ink shadow-[0_18px_40px_-14px_var(--accent)] [animation:float_3s_ease-in-out_infinite]">
                        <UploadSimple weight="bold" className="size-7" />
                      </div>
                      <p className="mt-5 text-xl font-semibold tracking-[-0.02em]">Arraste seu vídeo bruto aqui</p>
                      <p className="mt-1 text-sm text-ink-3">MP4, MOV ou WebM · de 15 segundos a 2 horas</p>
                      <button type="button" onClick={() => inputRef.current?.click()} className="btn btn-primary btn-lg mt-6 max-w-full">
                        <FileVideo weight="fill" className="size-5" /> Escolher vídeo
                      </button>
                      <input ref={inputRef} type="file" accept="video/*,.mov,.mkv" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
                      <div className="mx-auto mt-5 flex max-w-md items-center gap-3 text-xs text-ink-4">
                        <span className="h-px flex-1 bg-line" /> ou cole um link <span className="h-px flex-1 bg-line" />
                      </div>
                      <LinkImport onFile={pick} onError={setError} />
                    </div>
                  </div>
                ) : (
                  <div className="card overflow-hidden">
                    <div className="relative bg-black">
                      <video
                        src={url ?? undefined}
                        className="mx-auto max-h-[460px] w-full object-contain"
                        controls
                        playsInline
                        preload="metadata"
                        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
                      />
                    </div>
                    <div className="flex items-center gap-3 p-4">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2">
                        <FileVideo weight="fill" className="size-5 text-accent" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{file.name}</p>
                        <p className="text-xs text-ink-3">
                          {fmt.bytes(file.size)}
                          {duration ? ` · ${fmt.time(duration)} min` : ""}
                          {cloudUrl ? " · já está na sua nuvem" : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn btn-soft btn-icon btn-sm"
                        aria-label="Remover vídeo"
                        onClick={() => {
                          setFile(null);
                          setUrl(null);
                          setCloudUrl(null);
                        }}
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  </div>
                )}

                {error && (
                  <p className="mx-auto mt-4 flex max-w-3xl items-center gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-ink" role="alert">
                    <Warning weight="fill" className="size-4 shrink-0 text-danger" /> {error}
                  </p>
                )}

                {file && <ReferenceCard settings={settings} setSettings={setSettings} ai={ai} />}

                {!file && (
                  <ol className="mx-auto mt-10 grid max-w-3xl gap-3 sm:grid-cols-3">
                    {[
                      { n: "1", t: "Envie o vídeo bruto", d: "do celular, da câmera ou por link" },
                      { n: "2", t: "A IA avalia cada trecho", d: "nota por gancho, clareza, conteúdo e ritmo" },
                      { n: "3", t: "Revise e publique", d: "edição, legenda, agenda e publicação" },
                    ].map((s) => (
                      <li key={s.n} className="flex gap-3 rounded-2xl border border-line p-4">
                        <span className="font-display text-2xl font-bold text-accent">{s.n}</span>
                        <span>
                          <span className="block text-sm font-semibold">{s.t}</span>
                          <span className="block text-[13px] text-ink-3">{s.d}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* options */}
              {file && (
                <motion.aside initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="card flex min-w-0 flex-col gap-6 p-5">
                  <Field label="Formato">
                    <div className="grid grid-cols-4 gap-1.5">
                      {FORMATS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => set("format", f.id)}
                          aria-pressed={settings.format === f.id}
                          className={cn(
                            "flex flex-col items-center gap-1.5 rounded-xl border py-2.5 text-[11px] font-medium transition-colors",
                            settings.format === f.id ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-3 hover:border-line-3",
                          )}
                        >
                          <span className="rounded-[3px] border-2 border-current" style={{ width: f.w * 1.6, height: f.h * 1.6 }} />
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </Field>

                  <Field label="Duração dos cortes">
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(LENGTH_PRESETS) as ClipLength[]).map((k) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => set("clipLength", k)}
                          className={cn(
                            "rounded-xl border px-3 py-2 text-left transition-colors",
                            settings.clipLength === k ? "border-accent bg-accent-soft" : "border-line hover:border-line-3",
                            k === "auto" && "col-span-2",
                          )}
                        >
                          <span className="block text-sm font-semibold">{LENGTH_PRESETS[k].label}</span>
                          <span className="block text-[11px] text-ink-3">{LENGTH_PRESETS[k].hint}</span>
                        </button>
                      ))}
                    </div>
                  </Field>

                  {templates.length > 0 && (
                    <Field label="Meus modelos">
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" onClick={() => pickTemplate(null)} className={cn("chip cursor-pointer", !templateId && "border-accent bg-accent-soft")}>
                          Nenhum
                        </button>
                        {templates.map((t) => (
                          <button key={t.id} type="button" onClick={() => pickTemplate(t)} className={cn("chip cursor-pointer", templateId === t.id && "border-accent bg-accent-soft")}>
                            {t.name}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[11px] text-ink-4">Legenda, CTA, enquadramento, zoom, transições e sons salvos no editor.</p>
                    </Field>
                  )}

                  <Field label="Tipo de edição">
                    <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Tipo de edição">
                      {EDIT_MODES.map((m) => {
                        const on = editModeById(settings.editMode).id === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => set("editMode", m.id)}
                            className={cn("rounded-xl border px-3 py-2 text-left transition-colors", on ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
                          >
                            <span className="block text-[13px] font-semibold">{m.name}</span>
                            <span className="line-clamp-2 block text-[11px] leading-snug text-ink-4">{m.hint}</span>
                          </button>
                        );
                      })}
                    </div>
                    {editModeById(settings.editMode).id === "cuts" && (
                      <p className="mt-1.5 text-[11px] text-ink-4">Sem zooms, transições, cartões, emojis, sons, música ou filtro. O enquadramento vertical continua. Dá para ligar qualquer efeito depois no editor.</p>
                    )}
                  </Field>

                  <Field label="Estilo de edição">
                    <div className="grid grid-cols-2 gap-1.5">
                      {EDIT_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setTemplateId(null);
                            setSettings((s) => ({ ...s, editPreset: p.id, captionStyle: p.captionStyle, styleOverrides: undefined, styleNote: undefined }));
                          }}
                          className={cn("rounded-xl border px-3 py-2 text-left transition-colors", settings.editPreset === p.id && !settings.styleOverrides ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
                        >
                          <span className="block text-[13px] font-semibold">{p.name}</span>
                          <span className="line-clamp-2 block text-[11px] leading-snug text-ink-4">{p.description}</span>
                        </button>
                      ))}
                    </div>
                    {settings.styleOverrides && <p className="mt-2 text-xs text-mint">{templateId ? `Usando o modelo “${templates.find((t) => t.id === templateId)?.name ?? ""}”.` : "Usando o estilo aprendido do vídeo de referência."}</p>}
                  </Field>

                  <Field label="Tipo de conteúdo">
                    <select
                      value={settings.category ?? "auto"}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (!isCategory(v)) return set("category", undefined);
                        // the category suggests the caption look most of its references use; the creator can change it
                        setSettings((s) => ({ ...s, category: v, captionStyle: s.styleOverrides ? s.captionStyle : CATEGORY_CAPTION_STYLE[v] }));
                      }}
                      className="input text-sm"
                      aria-label="Tipo de conteúdo"
                    >
                      <option value="auto">Automático (pelo estilo de edição: {CALIBRATION[categoryOf(settings.editPreset)].label})</option>
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CALIBRATION[c].label} — {CALIBRATION[c].hint}
                        </option>
                      ))}
                    </select>
                    {(() => {
                      const cal = CALIBRATION[categoryOf(settings.editPreset, settings.category)];
                      return (
                        <p className="mt-1.5 text-[11px] text-ink-4">
                          Ajusta ritmo, pausas, zoom, posição da legenda e final. Calibrado em {cal.evidence.videos} vídeos de referência
                          {cal.evidence.level === "baixa" ? " (amostra pequena: ajustes leves)" : ""}.
                        </p>
                      );
                    })()}
                  </Field>

                  <Field label={settings.captions === false ? "Legenda · desligada" : `Legenda · ${styleById(settings.captionStyle).name}`}>
                    <div className="mb-2 flex gap-1.5" role="radiogroup" aria-label="Legendas">
                      {[
                        { on: true, label: "Com legendas" },
                        { on: false, label: "Sem legendas" },
                      ].map((o) => {
                        const active = (settings.captions !== false) === o.on;
                        return (
                          <button
                            key={o.label}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => set("captions", o.on ? undefined : false)}
                            className={cn("chip cursor-pointer", active && "border-accent bg-accent-soft")}
                          >
                            {o.label}
                          </button>
                        );
                      })}
                    </div>
                    {settings.captions === false ? (
                      <p className="text-[11px] text-ink-4">Os cortes saem sem legenda na tela. A transcrição continua sendo feita (para escolher os cortes e escrever os textos), e dá para ligar a legenda depois no editor.</p>
                    ) : (
                      <CaptionStylePicker value={settings.captionStyle} onChange={(v) => set("captionStyle", v)} compact />
                    )}
                  </Field>

                  <Field label="Idioma do áudio">
                    {tracks.length > 1 && (
                      <>
                        <select
                          value={settings.audioTrack ?? 0}
                          onChange={(e) => {
                            const idx = Number(e.target.value);
                            const t = tracks[idx];
                            setSettings((s) => ({ ...s, audioTrack: idx, language: t?.language && LANGUAGES.some((l) => l.id === t.language) ? t.language : "auto" }));
                          }}
                          className="input text-sm"
                          aria-label="Faixa de áudio"
                        >
                          {tracks.map((t) => (
                            <option key={t.index} value={t.index} disabled={!t.canDecode}>
                              Faixa {t.index + 1}: {t.language ? languageLabel(t.language) : "idioma não informado"}
                              {t.name ? ` · ${t.name}` : ""}
                              {t.primary ? " (original/padrão)" : ""}
                              {!t.canDecode ? " — não suportada" : ""}
                            </option>
                          ))}
                        </select>
                        <p className="mb-2 mt-1.5 text-[11px] text-ink-4">Este vídeo tem {tracks.length} faixas de áudio (original e dublagens). O corte, as legendas e a exportação usam a faixa escolhida.</p>
                      </>
                    )}
                    <label className="block">
                      <span className="mb-1 block text-[11px] font-semibold text-ink-3">Idioma do áudio original</span>
                      <select value={settings.language} onChange={(e) => set("language", e.target.value)} className="input text-sm" aria-label="Idioma do áudio original">
                        {LANGUAGES.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.id === "auto" ? "Detectar automaticamente (recomendado)" : `Falado em ${l.label}`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="mt-2 block">
                      <span className="mb-1 block text-[11px] font-semibold text-ink-3">Idioma das legendas, títulos e descrições</span>
                      <select
                        value={settings.captionLanguage ?? ""}
                        onChange={(e) => set("captionLanguage", e.target.value || undefined)}
                        className="input text-sm"
                        aria-label="Idioma das legendas, títulos e descrições"
                        data-testid="caption-language"
                      >
                        <option value="">Igual ao áudio (sem tradução)</option>
                        {LANGUAGES.filter((l) => l.id !== "auto").map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.id === "pt" ? "Português do Brasil" : l.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="mt-1.5 text-[11px] text-ink-4">
                      O áudio original é mantido (sem dublagem). Se o vídeo for falado em outro idioma, as legendas, os títulos e os ganchos são traduzidos automaticamente, de graça; a descrição sai no idioma escolhido.
                    </p>
                    {canTranslate === false && settings.captionLanguage && (
                      <p className="mt-1 text-[11px] text-ink-3">A tradução automática não está disponível agora: se o áudio estiver em outro idioma, as legendas sairão no idioma falado e o Clipo avisa.</p>
                    )}
                  </Field>

                  <Field label="Inteligência e limpeza">
                    <div className="space-y-1">
                      {ai && <Toggle on={!!settings.useAI} onChange={(v) => set("useAI", v)} icon={<Sparkle className="size-4" />} label="IA avalia cada corte" hint={`${aiProvider ?? "IA"} lê a fala, dá nota e escreve o gancho`} />}
                      <Toggle on={settings.faceTracking} onChange={(v) => set("faceTracking", v)} icon={<UserFocus className="size-4" />} label="Rastrear rosto" hint="mantém você no centro do vertical" />
                      <Toggle on={settings.removeSilence} onChange={(v) => set("removeSilence", v)} icon={<Scissors className="size-4" />} label="Cortar silêncios" hint="cortes dinâmicos (jump cut)" />
                      <Toggle on={settings.removeFillers} onChange={(v) => set("removeFillers", v)} icon={<Broom className="size-4" />} label="Remover vícios" hint={`"né", "ééé", "hum"`} />
                      <Toggle on={settings.removeRetakes} onChange={(v) => set("removeRetakes", v)} icon={<MagicWand className="size-4" />} label="Remover takes repetidos" hint="mantém só a última tentativa" />
                    </div>
                  </Field>

                  <Field label="Buscar momentos sobre (opcional)">
                    <div className="relative">
                      <MagnifyingGlass className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
                      <input value={settings.keywords} onChange={(e) => set("keywords", e.target.value)} placeholder="ex.: investimento, rotina, erro" className="input pl-10 text-sm" />
                    </div>
                  </Field>

                  <Field label="Dicionário (opcional)">
                    <div className="relative">
                      <BookOpenText className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
                      <input
                        value={settings.dictionary ?? ""}
                        onChange={(e) => set("dictionary", e.target.value)}
                        placeholder="nomes e termos: Clipo, Nubank, CDI…"
                        className="input pl-10 text-sm"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-ink-4">Ajuda a transcrição a escrever certo nomes próprios e gírias.</p>
                  </Field>

                  {!settings.wholeVideo && (
                    <Field label={settings.maxClips > 0 ? `Quantidade máxima: ${settings.maxClips} cortes` : "Quantidade: automática (recomendado)"}>
                      <label className="mb-2 flex items-center gap-2 text-xs text-ink-3">
                        <input type="checkbox" checked={settings.maxClips === 0} onChange={(e) => set("maxClips", e.target.checked ? 0 : 10)} />
                        Automático: só os cortes que se sustentam sozinhos, sem completar número
                      </label>
                      {settings.maxClips > 0 && <input type="range" min={1} max={20} value={settings.maxClips} onChange={(e) => set("maxClips", Number(e.target.value))} className="range" aria-label="Quantidade máxima de cortes" />}
                    </Field>
                  )}

                  <div className="mt-auto space-y-2 border-t border-line pt-5">
                    <button type="button" onClick={start} disabled={overLimit} className="btn btn-primary btn-lg w-full">
                      <Sparkle weight="fill" className="size-5" /> Gerar cortes <ArrowRight weight="bold" className="size-4" />
                    </button>
                    <p className="text-center text-xs text-ink-4">
                      {minutes ? `Usa ${minutes} min da sua franquia` : "Calculando a duração…"}
                      {usage && !usage.unlimited && remaining !== null ? (trial ? ` · restam ${videoLeft(remaining)} de vídeo no teste` : ` · restam ${hours(remaining)} h este mês`) : ""}
                      {" · "}
                      {transcription ? `transcrição por ${provider}` : "transcrição no aparelho"}
                    </p>
                    {overLimit && (
                      <Link href="/planos" className="btn btn-soft btn-sm w-full">
                        {trial ? "Assinar para continuar" : "Ver planos com mais horas"}
                      </Link>
                    )}
                  </div>
                </motion.aside>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function LinkImport({ onFile, onError }: { onFile: (f: File, cloudUrl?: string) => void; onError: (e: string | null) => void }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<{ phase: "idle" | "copying" | "downloading"; progress: number }>({ phase: "idle", progress: 0 });
  // link import copies the file into the member's cloud: say it upfront when the cloud is off
  const [storage, setStorage] = useState<boolean | null>(null);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { storage?: boolean } | null) => setStorage(c ? Boolean(c.storage) : null))
      .catch(() => setStorage(null));
  }, []);

  async function go(drive?: { fileId: string; token: string }) {
    if (!drive && !value.trim()) return;
    onError(null);
    setState({ phase: "copying", progress: 0 });
    try {
      const r = await fetch("/api/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(drive ? { drive } : { url: value.trim() }) });
      const j = (await r.json().catch(() => null)) as { url?: string; name?: string; contentType?: string; error?: string } | null;
      if (!r.ok || !j?.url) throw new Error(j?.error ?? "Não consegui importar esse link.");
      setState({ phase: "downloading", progress: 0 });
      const blob = await downloadToBlob(j.url, (p) => setState({ phase: "downloading", progress: p }));
      onFile(new File([blob], j.name ?? "video.mp4", { type: j.contentType ?? blob.type ?? "video/mp4" }), j.url);
      setValue("");
    } catch (e) {
      onError(userMessage(e, "Falha ao importar."));
      sendFeedback(errorEvent("import", e));
    } finally {
      setState({ phase: "idle", progress: 0 });
    }
  }

  const busy = state.phase !== "idle";
  return (
    <div className="mx-auto mt-4 max-w-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
        className="relative"
      >
        <LinkIcon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={busy}
          inputMode="url"
          placeholder="Link do Google Drive, Dropbox ou do arquivo"
          className="input h-12 rounded-full pl-10 pr-28 text-sm"
          aria-label="Link do vídeo"
        />
        <button type="submit" disabled={busy || !value.trim()} className="btn btn-primary btn-sm absolute right-1.5 top-1/2 h-9 -translate-y-1/2 rounded-full px-4">
          {busy ? "…" : "Importar"}
        </button>
      </form>
      {busy && (
        <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-ink-3">
          <CloudArrowDown className="size-4" />
          {state.phase === "copying" ? "Copiando o vídeo para a sua nuvem…" : `Trazendo para o editor… ${Math.round(state.progress * 100)}%`}
        </p>
      )}
      {storage !== false && <DriveImport disabled={busy} onImport={(d) => go({ fileId: d.fileId, token: d.token })} />}
      {storage === false && <p className="mt-2 text-[11px] text-butter">A importação pela nuvem não está disponível agora. Enviar o arquivo do aparelho funciona normalmente.</p>}
      <p className="mt-2 text-[11px] text-ink-4">O vídeo vai direto para a sua nuvem no Clipo, sem precisar salvar no aparelho. YouTube, Instagram e TikTok não liberam o arquivo por link: use o original (ex.: YouTube Studio → Baixar) ou coloque-o no Google Drive.</p>
    </div>
  );
}

function ReferenceCard({ settings, setSettings, ai }: { settings: ProjectSettings; setSettings: React.Dispatch<React.SetStateAction<ProjectSettings>>; ai: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ phase: "idle" | "reading" | "thinking"; progress: number; error?: string }>({ phase: "idle", progress: 0 });

  async function learn(f: File | undefined) {
    if (!f) return;
    setState({ phase: "reading", progress: 0 });
    try {
      const stats = await analyzeReference(f, (p) => setState({ phase: "reading", progress: p }));
      setState({ phase: "thinking", progress: 1 });
      const r = await fetch("/api/ai/style", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(stats) });
      const j = (await r.json().catch(() => null)) as { style?: Record<string, unknown> & { preset: string; captionStyle: string; summary: string }; error?: string } | null;
      if (!r.ok || !j?.style) throw new Error(j?.error ?? "A IA não conseguiu ler esse vídeo.");
      const s = j.style;
      const overrides: Partial<ClipEdits> = {
        zoomMode: s.zoomMode as ClipEdits["zoomMode"],
        transition: s.transition as ClipEdits["transition"],
        filter: s.filter as ClipEdits["filter"],
        hookStyle: s.hookStyle as ClipEdits["hookStyle"],
        sfx: s.sfx as ClipEdits["sfx"],
        captionY: Number(s.captionY),
        wordsPerPage: Number(s.wordsPerPage),
        uppercase: Boolean(s.uppercase),
        emojis: Boolean(s.emojis),
        keywordHighlight: Boolean(s.keywordHighlight),
        minSilence: Number(s.minSilence),
      };
      const note = `${s.summary} · ${stats.cutsPerMinute} cortes/min`;
      setSettings((cur) => ({ ...cur, editPreset: s.preset, captionStyle: s.captionStyle, styleOverrides: overrides, styleNote: note }));
      // remember it as the creator's style
      try {
        const kit = JSON.parse(localStorage.getItem(BRAND_KEY) ?? "{}");
        localStorage.setItem(BRAND_KEY, JSON.stringify({ ...kit, editPreset: s.preset, captionStyle: s.captionStyle, styleOverrides: overrides, styleNote: note }));
      } catch {}
      void fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ brand: { editPreset: s.preset, captionStyle: s.captionStyle, styleOverrides: overrides, styleNote: note } }) }).catch(() => {});
      setState({ phase: "idle", progress: 0 });
    } catch (e) {
      setState({ phase: "idle", progress: 0, error: userMessage(e, "Falha ao analisar.") });
    }
  }

  const learned = settings.styleOverrides && settings.styleNote;
  return (
    <div className="mt-4 rounded-[22px] border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lilac/15 text-lilac">
          <MagicWand weight="fill" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{learned ? "Estilo aprendido" : "Edite como o seu vídeo de referência"}</p>
          <p className="mt-0.5 text-[13px] text-ink-3">
            {learned
              ? settings.styleNote
              : `Envie um vídeo editado do jeito que você gosta. O Clipo mede o ritmo dos cortes${ai ? " e a IA lê a legenda, a cor e o enquadramento" : ""} para repetir o estilo.`}
          </p>
          {learned && (
            <p className="mt-1 text-[11px] text-ink-4">
              Receita base: {presetById(settings.editPreset).name} · legenda {styleById(settings.captionStyle).name}
            </p>
          )}
          {state.error && <p className="mt-1 text-xs text-danger">{state.error}</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={state.phase !== "idle" || !ai} onClick={() => ref.current?.click()} className="btn btn-soft btn-sm">
          {state.phase === "reading" ? `Medindo o ritmo… ${Math.round(state.progress * 100)}%` : state.phase === "thinking" ? "A IA está assistindo…" : learned ? "Usar outro vídeo" : "Enviar vídeo de referência"}
        </button>
        {learned && (
          <button type="button" onClick={() => setSettings((s) => ({ ...s, styleOverrides: undefined, styleNote: undefined }))} className="btn btn-ghost btn-sm">
            Não usar
          </button>
        )}
        {!ai && <span className="self-center text-[11px] text-ink-4">precisa da IA ativa</span>}
      </div>
      <input ref={ref} type="file" accept="video/*" className="hidden" onChange={(e) => void learn(e.target.files?.[0])} />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="label mb-2.5">{label}</p>
      {children}
    </div>
  );
}

function Toggle({ on, onChange, label, hint, icon }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string; icon: React.ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-surface-2" aria-pressed={on}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-2">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block truncate text-[11.5px] text-ink-4">{hint}</span>
      </span>
      <span className="toggle shrink-0" data-on={on} />
    </button>
  );
}

function Processing({ progress, fileName, thumbUrl }: { progress: Record<StageKey, Progress>; fileName: string; thumbUrl: string | null }) {
  const current = useMemo(() => STAGES.find((s) => (progress[s.key]?.progress ?? 0) < 1)?.key ?? "done", [progress]);
  const total = STAGES.reduce((s, st) => s + (progress[st.key]?.progress ?? 0), 0) / STAGES.length;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="mx-auto grid max-w-4xl items-center gap-8 py-6 md:grid-cols-[260px_1fr]">
      <div className="relative mx-auto aspect-[9/16] w-[220px] overflow-hidden rounded-[26px] bg-black shadow-[var(--shadow-lg)] md:w-full">
        {thumbUrl && <video src={thumbUrl} muted autoPlay loop playsInline className="size-full object-cover opacity-70" />}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/40" />
        <div className="absolute inset-x-4 top-4 flex items-center justify-between">
          <span className="rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">Clipo trabalhando</span>
          <span className="font-mono text-xs text-white/80">{Math.round(total * 100)}%</span>
        </div>
        <div className="absolute inset-x-6 bottom-8 flex h-10 items-end justify-center gap-1">
          {Array.from({ length: 18 }).map((_, i) => (
            <span
              key={i}
              className="w-1.5 origin-bottom rounded-full bg-[var(--butter)]"
              style={{ height: `${30 + ((i * 37) % 70)}%`, animation: `wave ${0.7 + (i % 5) * 0.12}s ease-in-out ${i * 0.05}s infinite` }}
            />
          ))}
        </div>
      </div>

      <div>
        <p className="eyebrow mb-2 truncate">{fileName}</p>
        <h2 className="text-[1.8rem] font-bold leading-tight tracking-[-0.04em]">
          Encontrando seus <span className="accent-serif text-accent">melhores momentos</span>
        </h2>
        <p className="mt-1 text-sm text-ink-3">Deixe esta aba aberta — o vídeo é processado no seu aparelho, sem fila.</p>
        <ol className="mt-6 space-y-2.5">
          {STAGES.map((s) => {
            const p = progress[s.key]?.progress ?? 0;
            const done = p >= 1;
            const active = s.key === current;
            return (
              <li key={s.key} className={cn("rounded-2xl border p-3.5 transition-colors", active ? "border-accent/40 bg-accent-soft" : "border-line")}>
                <div className="flex items-center gap-3">
                  {done ? (
                    <CheckCircle weight="fill" className="size-5 shrink-0 text-mint" />
                  ) : active ? (
                    <span className="size-5 shrink-0 animate-[spin_0.9s_linear_infinite] rounded-full border-2 border-accent border-r-transparent" />
                  ) : (
                    <span className="size-5 shrink-0 rounded-full border-2 border-line-3" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm font-semibold", !done && !active && "text-ink-3")}>{s.label}</span>
                    <span className="block text-xs text-ink-4">{progress[s.key]?.detail ?? s.hint}</span>
                  </span>
                  {active && <span className="font-mono text-xs text-ink-2">{Math.round(p * 100)}%</span>}
                </div>
                {active && (
                  <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-surface-3">
                    <motion.div className="h-full rounded-full bg-accent" animate={{ width: `${Math.max(4, p * 100)}%` }} transition={{ ease: "easeOut" }} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </motion.div>
  );
}
