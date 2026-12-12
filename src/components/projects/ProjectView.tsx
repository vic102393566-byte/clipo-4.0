"use client";

import { clipContext } from "@/lib/feedback";
import { sendFeedback } from "@/lib/feedback-client";
import { nowMs } from "@/lib/utils";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowCounterClockwise,
  ArrowLeft,
  CaretDown,
  Check,
  CloudArrowUp,
  CloudCheck,
  DeviceMobile,
  DownloadSimple,
  MagnifyingGlass,
  PaperPlaneTilt,
  PencilSimple,
  Play,
  Plus,
  Sparkle,
  ThumbsDown,
  ThumbsUp,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useClipPlayer } from "@/components/editor/useClipPlayer";
import { ClipWatch } from "@/components/player/ClipWatch";
import { PublishDialog } from "@/components/publish/PublishDialog";
import { useToast } from "@/components/ui/Toast";
import { sentences } from "@/engine/analysis";
import { captionFontClass } from "@/engine/captionFonts";
import type { CaptionFont } from "@/engine/captions";
import { outputSize, resolveFonts } from "@/engine/compose";
import { cloudEnabled, deleteCloudFile } from "@/engine/cloud";
import { deleteClip, inTab, isExported, markRendered, publicationFromSend, publicationOf, reconcile, reviewOf, setPublication, setReview, toggleApprove, type ClipTab } from "@/engine/clipState";
import type { CloudRender } from "@/engine/cloudRender";
import { canDropRender } from "@/engine/renderCache";
import { clipAt } from "@/engine/hooks";
import { LANGUAGES, languageLabel, languageSummary } from "@/engine/language";
import { reapplyTranslation, revertTranslation, translateProject } from "@/engine/translate";
import { backupSource } from "@/engine/pipeline";
import { getFile } from "@/engine/store";
import { defaultEdits } from "@/engine/presets";
import { SCORE_LABELS, scoreLevel } from "@/engine/scoring";
import { buildTimeline } from "@/engine/timing";
import { LENGTH_PRESETS, type Clip, type Format, type Project, type ScoreBreakdown } from "@/engine/types";
import { PUBLISH_LABEL } from "@/lib/publish-status";
import { HOOKS } from "@/lib/social";
import { cn, fmt } from "@/lib/utils";
import { useClipPosters } from "./useClipPosters";
import { useProject } from "./useProjects";

const TABS: { id: ClipTab; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "approved", label: "Aprovados" },
  { id: "exported", label: "Renderizados" },
  { id: "scheduled", label: "Agendados" },
  { id: "published", label: "Publicados" },
  { id: "failed", label: "Falhas" },
  { id: "rejected", label: "Rejeitados" },
];

const FORMATS: Format[] = ["9:16", "1:1", "4:5", "16:9"];

export function ProjectView({ id }: { id: string }) {
  const { project, fileUrl, update, updateClip } = useProject(id);
  const router = useRouter();
  const toast = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const [fonts, setFonts] = useState<Record<CaptionFont, string> | null>(null);
  const [tab, setTab] = useState<ClipTab>("all");
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  const [sort, setSort] = useState<"score" | "time">("score");

  useEffect(() => {
    if (rootRef.current) setFonts(resolveFonts(rootRef.current));
  }, [project?.id]);

  const posters = useClipPosters(project, fileUrl, fonts);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of TABS) c[t.id] = project?.clips.filter((x) => inTab(x, t.id)).length ?? 0;
    return c;
  }, [project]);

  // the networks are the source of truth for what was scheduled, published or refused
  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!project || project.status !== "ready" || synced.current === project.id) return;
    synced.current = project.id;
    if (!project.clips.some((c) => publicationOf(c) || isExported(c))) return;
    void fetch("/api/social/posts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { posts?: Parameters<typeof reconcile>[1] } | null) => {
        if (!j?.posts) return;
        // only save when the networks report something new
        const probe = { ...project, clips: structuredClone(project.clips) };
        if (reconcile(probe, j.posts)) update((p) => void reconcile(p, j.posts!));
      })
      .catch(() => {});
  }, [project, update]);

  const hits = useMemo(() => {
    if (!project || query.trim().length < 2) return [];
    const q = query.toLowerCase();
    return sentences(project.words)
      .filter((s) => s.text.toLowerCase().includes(q))
      .slice(0, 8);
  }, [project, query]);

  if (project === undefined) {
    return (
      <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:px-10">
        <div className="skeleton h-10 w-72 rounded-xl" />
        <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="skeleton aspect-[9/16] rounded-[22px]" />
          ))}
        </div>
      </div>
    );
  }
  if (project === null) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="text-2xl font-bold">Projeto não encontrado</h1>
        <p className="mt-2 text-ink-3">Ele pode ter sido apagado, ou foi criado em outra conta.</p>
        <Link href="/projetos" className="btn btn-primary mt-6">
          Ver meus projetos
        </Link>
      </div>
    );
  }

  const visible = project.clips
    .filter((c) => inTab(c, tab))
    .sort((a, b) => (sort === "score" && !project.settings.wholeVideo ? b.score - a.score : a.start - b.start));
  const formats = new Set(project.clips.map((c) => c.edits.format));
  const allFormat = formats.size === 1 ? [...formats][0] : null;

  function setFormatAll(f: Format) {
    update((p) => {
      for (const c of p.clips) {
        c.edits.format = f;
        if (f === "16:9") c.edits.captionY = 0.8;
        else if (c.edits.captionY > 0.78) c.edits.captionY = 0.68;
        if (f === "16:9" && p.file.height > p.file.width) c.edits.layout = "blur";
      }
    });
    toast({ title: `Todos os cortes em ${f}`, body: f === "16:9" ? "Horizontal: YouTube e LinkedIn." : "Vertical: Reels, TikTok e Shorts." });
  }

  function createAt(s: number, text: string) {
    if (!project) return;
    const preset = LENGTH_PRESETS[project.settings.clipLength];
    const cand = clipAt({ words: project.words, energy: project.energy, silences: project.silences, start: s, length: project.settings.clipLength, language: project.detectedLanguage });
    const clip: Clip = {
      id: `m${nowMs().toString(36)}`,
      start: cand?.start ?? Math.max(0, s - 0.1),
      end: cand?.end ?? Math.min(project.file.duration, s + preset.ideal),
      title: cand?.title ?? (text.length > 64 ? `${text.slice(0, 61)}…` : text),
      hook: cand?.hook ?? "historia",
      score: cand?.score ?? 0,
      scoreInfo: cand?.scoreInfo,
      reasons: ["criado por você a partir da busca", ...(cand?.reasons ?? [])],
      status: "pending",
      edits: defaultEdits(project.settings, cand?.title ?? text),
    };
    update((p) => {
      p.clips.unshift(clip);
    });
    router.push(`/studio/${project.id}/${clip.id}`);
  }

  return (
    <div ref={rootRef} className={cn("mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9", captionFontClass)}>
      <Link href="/projetos" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> Projetos
      </Link>

      <header className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          {project.thumb && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={project.thumb} alt="" className="hidden h-16 w-28 shrink-0 rounded-xl object-cover sm:block" />
          )}
          <div className="min-w-0">
            <input
              defaultValue={project.name}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== project.name) update((p) => void (p.name = v));
              }}
              className="w-full truncate bg-transparent font-display text-[1.7rem] font-bold tracking-[-0.04em] outline-none focus:underline focus:decoration-accent sm:text-[2.2rem]"
              aria-label="Nome do projeto"
            />
            <p className="mt-0.5 text-sm text-ink-3">
              {fmt.time(project.file.duration)} min · {project.words.length ? `${fmt.int(project.words.length)} palavras transcritas` : "sem transcrição"} ·{" "}
              {project.clips.length} cortes {project.settings.wholeVideo ? "em sequência" : "sugeridos"}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-4">
              <span>Notas: {project.aiProvider ? `IA (${project.aiProvider}) + medidas do áudio` : "regras do Clipo + medidas do áudio"}</span>
              <CloudBadge project={project} />
            </p>
          </div>
        </div>
        <div className="relative w-full lg:w-[360px]">
          <MagnifyingGlass className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-4" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar palavras ou momentos no vídeo…"
            className="input rounded-full pl-10 text-sm"
          />
          <AnimatePresence>
            {hits.length > 0 && (
              <motion.ul
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-80 overflow-y-auto rounded-2xl border border-line-2 bg-surface p-1.5 shadow-[var(--shadow-lg)]"
              >
                {hits.map((h, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => createAt(h.s, h.text)} className="group flex w-full items-start gap-3 rounded-xl p-2.5 text-left hover:bg-surface-2">
                      <span className="mt-0.5 rounded-md bg-surface-3 px-1.5 py-0.5 font-mono text-[11px] text-ink-2">{fmt.time(h.s)}</span>
                      <span className="min-w-0 flex-1 text-sm text-ink-2 [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical] overflow-hidden">{h.text}</span>
                      <span className="hidden shrink-0 items-center gap-1 text-xs font-semibold text-accent group-hover:flex">
                        <Plus className="size-3.5" /> corte
                      </span>
                    </button>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      </header>

      {project.status === "processing" && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-butter/30 bg-butter-soft p-4 text-sm">
          <span className="size-4 shrink-0 animate-[spin_0.9s_linear_infinite] rounded-full border-2 border-butter border-r-transparent" />
          Ainda processando este vídeo… os cortes aparecem aqui assim que ficarem prontos.
        </div>
      )}
      {project.status === "error" && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm">
          <WarningCircle weight="fill" className="size-5 shrink-0 text-danger" /> {project.error ?? "Falha ao processar."}
        </div>
      )}
      {project.notices?.map((n) => (
        <div key={n} className="mt-3 flex items-start gap-3 rounded-2xl border border-butter/40 bg-surface p-3 text-sm text-ink-2">
          <WarningCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-butter" /> {n}
        </div>
      ))}
      {project.status === "ready" && project.words.length > 0 && <CaptionLanguageBox project={project} update={update} />}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-ink-3">Formato de todos:</span>
        <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
          {FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFormatAll(f)}
              aria-pressed={allFormat === f}
              className={cn("rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition-colors", allFormat === f ? "bg-surface text-ink shadow-sm ring-1 ring-line-2" : "text-ink-3 hover:text-ink")}
            >
              {f}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {!project.settings.wholeVideo && (
          <div className="flex gap-1 rounded-xl bg-surface-2 p-1 text-xs font-semibold">
            {(["score", "time"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setSort(k)} className={cn("rounded-lg px-2.5 py-1 transition-colors", sort === k ? "bg-surface text-ink shadow-sm ring-1 ring-line-2" : "text-ink-3 hover:text-ink")}>
                {k === "score" ? "Maior nota" : "Ordem do vídeo"}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="no-scrollbar mt-5 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn("relative shrink-0 px-3.5 pb-3 pt-1 text-sm font-medium transition-colors", tab === t.id ? "text-ink" : "text-ink-3 hover:text-ink")}
          >
            {t.label} <span className="ml-1 font-mono text-xs text-ink-4">{counts[t.id] ?? 0}</span>
            {tab === t.id && <motion.span layoutId="clip-tab" className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-accent" />}
          </button>
        ))}
      </div>

      {tab === "rejected" && visible.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3 text-sm text-ink-3">
          Cortes rejeitados ficam aqui até você recuperar ou excluir.
          <button
            type="button"
            className="btn btn-ghost btn-sm text-danger"
            onClick={() => {
              const ids = visible.map((c) => c.id);
              if (!confirm(`Excluir definitivamente ${ids.length} ${ids.length === 1 ? "corte rejeitado" : "cortes rejeitados"}? Isso não pode ser desfeito.`)) return;
              let blocked = 0;
              update((p) => {
                for (const id of ids) {
                  const c = p.clips.find((x) => x.id === id);
                  if (!deleteClip(p, id).ok) blocked++;
                  else if (c) sendFeedback({ t: "review", v: "deleted", ...clipContext(p, c) });
                }
              });
              toast({ title: "Rejeitados excluídos", body: blocked ? `${blocked} corte(s) com publicação agendada foram mantidos.` : undefined, tone: "info" });
            }}
          >
            <Trash className="size-4" /> Excluir todos definitivamente
          </button>
        </div>
      )}

      {visible.length === 0 ? (
        <p className="py-16 text-center text-ink-3">Nenhum corte nesta aba.</p>
      ) : (
        <motion.ul
          layout
          className="mt-6 grid grid-cols-1 gap-x-3 gap-y-7 min-[340px]:grid-cols-2 sm:gap-x-4 md:grid-cols-3 xl:grid-cols-5"
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.04 } } }}
        >
          <AnimatePresence>
            {visible.map((clip) => (
              <ClipCard
                key={clip.id}
                project={project}
                clip={clip}
                poster={posters[clip.id]}
                fileUrl={fileUrl}
                fonts={fonts}
                hovered={hovered === clip.id}
                onHover={(on) => setHovered((h) => (on ? clip.id : h === clip.id ? null : h))}
                onApprove={() => {
                  const was = reviewOf(clip);
                  updateClip(clip.id, (c) => void toggleApprove(c));
                  sendFeedback({ t: "review", v: was === "approved" ? "pending" : "approved", ...clipContext(project, clip) });
                  if (was !== "approved") toast({ title: "Corte aprovado", body: "Ele vai para a fila de exportação e agenda." });
                }}
                onReject={() => {
                  updateClip(clip.id, (c) => void setReview(c, "rejected"));
                  sendFeedback({ t: "review", v: "rejected", ...clipContext(project, clip) });
                  toast({ title: "Corte rejeitado", body: "Ele foi para a aba Rejeitados. Lá você pode recuperar ou excluir.", tone: "info" });
                }}
                onRecover={() => {
                  updateClip(clip.id, (c) => void setReview(c, "pending"));
                  sendFeedback({ t: "review", v: "pending", ...clipContext(project, clip) });
                  toast({ title: "Corte recuperado", body: "Ele voltou para a revisão.", tone: "info" });
                }}
                onDelete={() => {
                  if (!confirm(`Excluir definitivamente “${clip.title}”? Isso não pode ser desfeito.`)) return;
                  let error: string | null = null;
                  update((p) => {
                    const r = deleteClip(p, clip.id);
                    if (!r.ok) error = r.error;
                  });
                  if (error) toast({ title: "Não foi possível excluir", body: error, tone: "error" });
                  else {
                    sendFeedback({ t: "review", v: "deleted", ...clipContext(project, clip) });
                    // its rendered file leaves the cloud too (frees the member's space)
                    void deleteCloudFile(clip.exportUrl);
                    toast({ title: "Corte excluído", tone: "info" });
                  }
                }}
                onFeedback={(f) => {
                  const off = clip.feedback === f;
                  updateClip(clip.id, (c) => void (c.feedback = off ? undefined : f));
                  // voluntary and anonymous: only the rating and the cut's style/mode/duration range
                  sendFeedback({ t: "rating", v: off ? "none" : f, ...clipContext(project, clip) });
                  if (!off) toast({ title: "Obrigado pela avaliação", body: "Ela é registrada de forma anônima e ajuda a melhorar o motor de edição do Clipo.", tone: "info" });
                }}
                onRendered={(r) => {
                  // the file it replaces is deleted unless a scheduled post still points at it
                  const dropOld = r.previous && canDropRender(clip);
                  updateClip(clip.id, (c) => void markRendered(c, r));
                  if (dropOld) void deleteCloudFile(r.previous);
                }}
                onPublished={(when, platforms, post) => updateClip(clip.id, (c) => void setPublication(c, publicationFromSend(when, platforms, post)))}
              />
            ))}
          </AnimatePresence>
        </motion.ul>
      )}
    </div>
  );
}

function scoreTone(score: number) {
  const l = scoreLevel(score).tone;
  return l === "accent" ? "text-accent" : l === "butter" ? "text-butter" : l === "ink" ? "text-ink-2" : "text-ink-4";
}

/**
 * Caption language: the spoken one by default; optionally translated with a free AI.
 * The audio never changes. Shown only when the server says a free provider exists.
 */
function CaptionLanguageBox({ project, update }: { project: Project; update: (fn: (p: Project) => Project | void) => void }) {
  const spoken = project.detectedLanguage ?? null;
  const current = project.clips.find((c) => c.edits.captionLanguage)?.edits.captionLanguage ?? "";
  const [target, setTarget] = useState(current || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/ai/translate")
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((j: { available?: boolean }) => live && setAvailable(!!j.available))
      .catch(() => live && setAvailable(false));
    return () => {
      live = false;
    };
  }, []);
  const options = LANGUAGES.filter((l) => l.id !== "auto" && l.id !== spoken);

  async function translate() {
    if (!target) return update((p) => revertTranslation(p));
    if (project.captionTranslation?.language === target) return update((p) => void reapplyTranslation(p));
    setBusy(true);
    setError(null);
    // translated on a copy: nothing changes unless every part succeeded
    const copy = structuredClone(project);
    if (copy.clips.some((c) => c.edits.captionLanguage)) revertTranslation(copy);
    const result = await translateProject(copy, target);
    setBusy(false);
    if (!result.ok) return setError(`A tradução não foi concluída: ${result.error} As legendas continuam em ${languageLabel(spoken)}.`);
    update((p) => {
      p.captionTranslation = copy.captionTranslation;
      p.clips.forEach((c, i) => {
        const t = copy.clips[i];
        c.title = t.title;
        c.hookLine = t.hookLine;
        c.edits.hookTitle = t.edits.hookTitle;
        c.edits.captionLanguage = t.edits.captionLanguage;
      });
    });
  }

  const sum = languageSummary(project);
  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface p-3 text-sm">
      <dl className="mb-2.5 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-4" data-testid="language-summary">
        <div>
          <dt className="text-ink-4">Áudio original</dt>
          <dd className="font-semibold text-ink-2">
            {languageLabel(sum.audio.language)}
            {sum.audio.track ? ` · faixa ${sum.audio.track.chosen + 1} de ${sum.audio.track.total}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-ink-4">Transcrição</dt>
          <dd className="font-semibold text-ink-2">{sum.transcript ? languageLabel(sum.transcript) : "sem fala transcrita"}</dd>
        </div>
        <div>
          <dt className="text-ink-4">Legendas</dt>
          <dd className="font-semibold text-ink-2">
            {languageLabel(sum.captions.language)}
            {sum.captions.translated ? " (tradução)" : ""}
          </dd>
        </div>
        <div>
          <dt className="text-ink-4">Títulos e descrições</dt>
          <dd className="font-semibold text-ink-2">{languageLabel(sum.captions.language)} · muda ao publicar</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-ink-3">Idioma das legendas:</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="input h-8 w-auto py-0 text-xs" aria-label="Idioma das legendas">
          <option value="">Original ({languageLabel(spoken)})</option>
          {options.map((l) => (
            <option key={l.id} value={l.id}>
              Traduzir para {l.label}
            </option>
          ))}
        </select>
        <button type="button" disabled={busy || target === current || (!!target && available !== true)} onClick={translate} className="btn btn-soft btn-sm">
          {busy ? "Traduzindo…" : target ? "Aplicar tradução" : "Voltar ao original"}
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-ink-4">
        O áudio original continua em {languageLabel(sum.audio.language ?? spoken)}: o Clipo não faz dublagem nem tradução de voz. Só o texto muda (legendas, títulos e ganchos), com tradução automática gratuita sincronizada por frase: revise antes de publicar.
      </p>
      {available === false && <p className="mt-1 text-xs text-ink-3">A tradução de legendas não está disponível no momento. As legendas ficam no idioma falado.</p>}
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

function CloudBadge({ project }: { project: Project }) {
  const c = project.cloud;
  if (!c)
    return (
      <span className="inline-flex items-center gap-1">
        <DeviceMobile className="size-3.5" /> só neste aparelho
      </span>
    );
  if (c.status === "done")
    return (
      <span className="inline-flex items-center gap-1 text-mint">
        <CloudCheck className="size-3.5" /> original salvo na nuvem
      </span>
    );
  if (c.status === "uploading")
    return (
      <span className="inline-flex items-center gap-1">
        <CloudArrowUp className="size-3.5" /> enviando para a nuvem{c.progress ? ` · ${Math.round(c.progress * 100)}%` : "…"}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-danger" title={c.error}>
      <CloudArrowUp className="size-3.5" /> não foi para a nuvem
      {cloudEnabled() && (
        <button
          type="button"
          className="ml-1 underline"
          onClick={async () => {
            const file = await getFile(project.id);
            if (file) await backupSource(project, file);
          }}
        >
          tentar de novo
        </button>
      )}
    </span>
  );
}

function ScoreBreakdownView({ clip }: { clip: Clip }) {
  const info = clip.scoreInfo;
  if (!info)
    return (
      <ul className="mt-1">
        {clip.reasons.map((r) => (
          <li key={r} className="mt-1 flex gap-1.5 text-xs text-ink-3">
            <span className="mt-1.5 size-1 shrink-0 rounded-full bg-accent" />
            {r}
          </li>
        ))}
      </ul>
    );
  return (
    <div className="mt-2 rounded-2xl border border-line bg-surface p-3">
      <ul className="space-y-1.5">
        {(Object.keys(SCORE_LABELS) as (keyof ScoreBreakdown)[]).map((k) => {
          const v = info.breakdown[k];
          return (
            <li key={k} className="grid grid-cols-[64px_1fr_28px] items-center gap-2 text-[11px]" title={SCORE_LABELS[k].hint}>
              <span className="text-ink-3">{SCORE_LABELS[k].label}</span>
              <span className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <span className={cn("block h-full rounded-full", v >= 7 ? "bg-mint" : v >= 4.5 ? "bg-butter" : "bg-danger")} style={{ width: `${v * 10}%` }} />
              </span>
              <span className="text-right font-mono text-ink-2">{v.toFixed(1)}</span>
            </li>
          );
        })}
      </ul>
      {info.hookRubric && info.hookRubric.length > 0 && (
        <div className="mt-2.5" title="Critérios da primeira frase (0 a 2 cada)">
          <p className="text-[10px] uppercase tracking-wide text-ink-4">Gancho por critério</p>
          <ul className="mt-1 flex flex-wrap gap-1">
            {info.hookRubric.map((c) => (
              <li
                key={c.key}
                className={cn("rounded-full border px-2 py-0.5 text-[10px]", c.score >= 2 ? "border-mint/40 text-ink-2" : c.score === 1 ? "border-butter/40 text-ink-3" : "border-danger/40 text-ink-3")}
              >
                {c.label} · {c.score}/2
              </li>
            ))}
          </ul>
        </div>
      )}
      {info.strengths.length > 0 && (
        <ul className="mt-2.5 space-y-1">
          {info.strengths.map((r) => (
            <li key={r} className="flex gap-1.5 text-xs text-ink-2">
              <Check weight="bold" className="mt-0.5 size-3 shrink-0 text-mint" /> {r}
            </li>
          ))}
        </ul>
      )}
      {info.weaknesses.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {info.weaknesses.map((r) => (
            <li key={r} className="flex gap-1.5 text-xs text-ink-3">
              <WarningCircle className="mt-0.5 size-3 shrink-0 text-butter" /> {r}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[10px] text-ink-4">
        {info.source === "ia" ? "Nota da IA combinada com ritmo e duração medidos no áudio." : "Nota calculada pelas regras do Clipo: gancho, clareza, conteúdo, ritmo e duração."} É uma estimativa para ordenar os cortes, não uma garantia de alcance ou viralização.
      </p>
    </div>
  );
}

function ClipCard({
  project,
  clip,
  poster,
  fileUrl,
  fonts,
  hovered,
  onHover,
  onApprove,
  onReject,
  onRecover,
  onDelete,
  onFeedback,
  onRendered,
  onPublished,
}: {
  project: Project;
  clip: Clip;
  poster?: string;
  fileUrl: string | null;
  fonts: Record<CaptionFont, string> | null;
  hovered: boolean;
  onHover: (on: boolean) => void;
  onApprove: () => void;
  onReject: () => void;
  onRecover: () => void;
  onDelete: () => void;
  onFeedback: (f: "up" | "down") => void;
  onRendered: (r: CloudRender) => void;
  onPublished: (when: string | null, platforms: string[], post?: { postId: string; status: string }) => void;
}) {
  const [why, setWhy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const review = reviewOf(clip);
  const pub = publicationOf(clip);
  const exported = isExported(clip);
  const duration = useMemo(() => buildTimeline(project, clip).duration, [project, clip]);
  const ratio = clip.edits.format === "16:9" ? "aspect-video" : clip.edits.format === "1:1" ? "aspect-square" : clip.edits.format === "4:5" ? "aspect-[4/5]" : "aspect-[9/16]";

  return (
    <motion.li
      layout
      variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }}
      exit={{ opacity: 0, scale: 0.94 }}
      // one per row: the whole video fits on the screen (width follows the screen height for 9:16)
      className="group/card mx-auto w-full min-w-0 max-w-[min(300px,calc((100dvh-12rem)*9/16))] min-[340px]:max-w-none"
    >
      <div
        className={cn("@container relative overflow-hidden rounded-[20px] bg-surface-2 ring-1 ring-line transition-shadow", ratio, hovered && "ring-2 ring-accent/60")}
        onPointerEnter={(e) => e.pointerType === "mouse" && onHover(true)}
        onPointerLeave={() => onHover(false)}
      >
        {poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={poster} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <div className="skeleton absolute inset-0" />
        )}
        {hovered && fileUrl && fonts && <LivePreview project={project} clip={clip} fileUrl={fileUrl} fonts={fonts} />}

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-2.5">
          <span className="flex flex-col items-start gap-1">
            {review !== "pending" && (
              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", review === "approved" ? "bg-mint text-[#062b1d]" : "bg-danger text-white")}>
                {review === "approved" ? "aprovado" : "rejeitado"}
              </span>
            )}
            {exported && review !== "rejected" && (
              // "rendered" is not "downloaded": the file is in the cloud (or was made on this device), not necessarily in Downloads
              <span className="rounded-full bg-butter px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#120d07]" title={clip.exportUrl ? "Vídeo pronto guardado na sua nuvem do Clipo" : "Vídeo renderizado neste aparelho"}>
                {clip.exportUrl ? "na nuvem" : "renderizado"}
              </span>
            )}
            {pub && review !== "rejected" && (
              <span
                title={pub.error ?? undefined}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide",
                  pub.status === "scheduled" && "bg-lilac text-[#160f2e]",
                  pub.status === "processing" && "bg-butter-soft text-butter",
                  (pub.status === "published" || pub.status === "partial") && "bg-accent text-accent-ink",
                  pub.status === "failed" && "bg-danger text-white",
                  pub.status === "canceled" && "bg-surface-3 text-ink-3",
                )}
              >
                {PUBLISH_LABEL[pub.status]}
              </span>
            )}
          </span>
          <span className="ml-auto rounded-full bg-black/55 px-2 py-0.5 font-mono text-[11px] text-white backdrop-blur">{fmt.time(duration)}</span>
        </div>

        {/* "Assistir": the finished clip, without opening the editor or downloading */}
        <button
          type="button"
          onClick={() => {
            onHover(false);
            setWatching(true);
          }}
          className="absolute left-1/2 top-1/2 flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-black/55 px-3 py-2 text-sm font-semibold text-white @[9rem]:pr-4 backdrop-blur transition-opacity hover:bg-black/70 md:opacity-0 md:group-hover/card:opacity-100 md:focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          aria-label={`Assistir ${clip.title}`}
        >
          <Play weight="fill" className="size-4" />
          <span className="hidden @[9rem]:inline">Assistir</span>
        </button>

        {/* quick actions */}
        <div className="absolute inset-x-1.5 bottom-1.5 flex flex-wrap items-center justify-center gap-0.5 rounded-[18px] bg-black/55 p-1 text-white opacity-100 backdrop-blur-md transition-opacity @[12rem]:rounded-full md:opacity-0 md:group-hover/card:opacity-100 [@media(hover:none)]:opacity-100 [&>*]:shrink-0">
          <Link href={`/studio/${project.id}/${clip.id}`} className="grid size-9 place-items-center rounded-full hover:bg-white/15" aria-label="Editar">
            <PencilSimple className="size-4" />
          </Link>
          {review !== "rejected" && (
            <button type="button" onClick={() => setPublishing(true)} className="grid size-9 place-items-center rounded-full hover:bg-white/15" aria-label="Publicar ou agendar" title="Publicar ou agendar (sem baixar)">
              <PaperPlaneTilt className="size-4" />
            </button>
          )}
          <Link href={`/studio/${project.id}/${clip.id}?exportar=1`} className="grid size-9 place-items-center rounded-full hover:bg-white/15" aria-label="Baixar MP4" title="Baixar o MP4 para o aparelho (opcional)">
            <DownloadSimple className="size-4" />
          </Link>
          {review === "rejected" ? (
            <>
              <button type="button" onClick={onRecover} className="grid size-9 place-items-center rounded-full hover:bg-white/15" aria-label="Recuperar" title="Recuperar (volta para a revisão)">
                <ArrowCounterClockwise weight="bold" className="size-4" />
              </button>
              <button type="button" onClick={onDelete} className="grid size-9 place-items-center rounded-full text-[#ffb4a6] hover:bg-danger hover:text-white" aria-label="Excluir definitivamente" title="Excluir definitivamente">
                <Trash weight="bold" className="size-4" />
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={onApprove} className={cn("grid size-9 place-items-center rounded-full hover:bg-white/15", review === "approved" && "bg-mint text-[#062b1d] hover:bg-mint")} aria-label={review === "approved" ? "Desfazer aprovação" : "Aprovar"} title={review === "approved" ? "Desfazer aprovação" : "Aprovar"}>
                <Check weight="bold" className="size-4" />
              </button>
              <button type="button" onClick={onReject} className="grid size-9 place-items-center rounded-full hover:bg-white/15" aria-label="Rejeitar" title="Rejeitar (vai para a aba Rejeitados)">
                <X weight="bold" className="size-4" />
              </button>
            </>
          )}
        </div>
      </div>
      <ClipWatch open={watching} onClose={() => setWatching(false)} project={project} clip={clip} fileUrl={fileUrl} fonts={fonts} renderedUrl={clip.exportUrl} />
      <PublishDialog open={publishing} onClose={() => setPublishing(false)} project={project} clip={clip} onRendered={onRendered} onPublished={onPublished} />

      <div className="mt-3 flex items-start gap-3">
        <span className="flex shrink-0 flex-col items-center" title="Nota de 0 a 100 — veja “Por que esta nota?”">
          <span className={cn("font-display text-[1.9rem] font-bold leading-none tracking-[-0.05em] tabular", scoreTone(clip.score))}>{clip.score}</span>
          <span className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-ink-4">{scoreLevel(clip.score).label.split(" ")[0]}</span>
        </span>
        <div className="min-w-0 flex-1">
          <Link href={`/studio/${project.id}/${clip.id}`} className="line-clamp-2 text-[0.95rem] font-semibold leading-snug [overflow-wrap:anywhere] hover:underline">
            {clip.title}
          </Link>
          <div className="mt-1.5 flex items-center gap-1">
            <span className="chip h-6 min-w-0 truncate text-[11px]">{HOOKS[clip.hook].label}</span>
            <span className="flex-1" />
            <button type="button" onClick={() => onFeedback("up")} className={cn("grid size-8 place-items-center rounded-full text-ink-4 hover:text-ink", clip.feedback === "up" && "bg-mint-soft text-mint")} aria-label="Gostei">
              <ThumbsUp weight={clip.feedback === "up" ? "fill" : "regular"} className="size-3.5" />
            </button>
            <button type="button" onClick={() => onFeedback("down")} className={cn("grid size-8 place-items-center rounded-full text-ink-4 hover:text-ink", clip.feedback === "down" && "bg-danger-soft text-danger")} aria-label="Não gostei">
              <ThumbsDown weight={clip.feedback === "down" ? "fill" : "regular"} className="size-3.5" />
            </button>
          </div>
        </div>
      </div>
      {pub?.status === "failed" || pub?.status === "partial" ? (
        <p className="mt-2 flex gap-1.5 rounded-xl bg-danger-soft p-2 text-[11px] leading-snug text-ink-2">
          <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0 text-danger" />
          <span>
            {pub.error ?? "A rede recusou a publicação."}{" "}
            <Link href={`/agenda?projeto=${project.id}&corte=${clip.id}`} className="font-semibold underline">
              Tentar de novo
            </Link>
          </span>
        </p>
      ) : null}
      {(clip.scoreInfo || clip.reasons.length > 0) && (
        <button type="button" onClick={() => setWhy((w) => !w)} className="mt-2 flex items-center gap-1 text-xs font-medium text-ink-3 hover:text-ink" aria-expanded={why}>
          <Sparkle weight="fill" className="size-3.5 text-butter" /> Por que esta nota?
          <CaretDown className={cn("size-3 transition-transform", why && "rotate-180")} />
        </button>
      )}
      <AnimatePresence>
        {why && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <ScoreBreakdownView clip={clip} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

function LivePreview({ project, clip, fileUrl, fonts }: { project: Project; clip: Clip; fileUrl: string; fonts: Record<CaptionFont, string> }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const { width, height } = outputSize(clip.edits.format, 720);
  const player = useClipPlayer({ project, clip, fileUrl, canvas, width, height, fonts, muted: true });
  const { ready, play } = player;
  useEffect(() => {
    if (ready) void play();
  }, [ready, play]);
  return <canvas ref={setCanvas} className="absolute inset-0 size-full object-cover" />;
}
