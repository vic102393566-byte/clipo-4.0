"use client";

import { estimateMb, NETWORK_MAX_MB, networkIssues, outputFps, type ExportQuality } from "@/engine/quality";
import { nowMs } from "@/lib/utils";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CalendarBlank, CheckCircle, Info, PaperPlaneTilt, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo, brandOf, PLATFORM_NAMES } from "@/components/ui/BrandLogo";
import { buildTimeline } from "@/engine/timing";
import type { Clip, Project } from "@/engine/types";
import { COPY_PLATFORMS, LIMITS, type CopyPlatform, type PostCopy } from "@/lib/post-copy";
import { languageLabel } from "@/engine/language";
import { agendaHref, brDate, brDateTime, brTime, DEFAULT_TZ, describeWhen, fromFields, isFutureEnough, maskBrDate, maskTime, parseBrDate, parseTime, quickSlots, zoneLabel } from "@/lib/schedule";
import { useTimeZone } from "@/lib/useTimeZone";
import { NO_TIKTOK_CHOICES, postOptions, tiktokProblem, type TikTokChoices } from "@/lib/tiktok-post";
import { TikTokOptions, type TikTokInfoState } from "./TikTokOptions";
import { cn } from "@/lib/utils";

type Account = { id: string; platform: string; username: string; name: string; avatar: string | null; healthy?: boolean };

// YouTube's Required Minimum Functionality: the creator picks the visibility on every upload
const YOUTUBE_PRIVACY: { id: "public" | "unlisted" | "private"; label: string; hint: string }[] = [
  { id: "public", label: "Público", hint: "qualquer pessoa pode ver e encontrar" },
  { id: "unlisted", label: "Não listado", hint: "só quem tiver o link" },
  { id: "private", label: "Privado", hint: "só você" },
];

const newRequestId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);


export type PublishedInfo = { postId: string; status: string };

/** Publish or schedule an exported clip on the member's connected networks. */
export function PublishPanel({
  project,
  clip,
  videoUrl,
  onPublished,
  defaultSchedule = false,
  cloudFailed = false,
  onRetryCloud,
  onViewAgenda,
  quality,
}: {
  project: Project;
  clip: Clip;
  videoUrl: string | null;
  onPublished?: (when: string | null, platforms: string[], post?: PublishedInfo) => void;
  defaultSchedule?: boolean;
  /** the export exists but could not be saved to the cloud (publishing needs its public URL) */
  cloudFailed?: boolean;
  onRetryCloud?: () => void;
  /** "Ver na agenda" was clicked (close the dialog the panel lives in) */
  onViewAgenda?: () => void;
  /** resolution of the file being published (warns when a network does not take it) */
  quality?: ExportQuality;
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [state, setState] = useState<{ configured: boolean; demo: boolean } | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  // one title and one text per network (each network receives its own)
  const [texts, setTexts] = useState<Record<CopyPlatform, { title: string; caption: string }>>(() => {
    const caption = `${clip.title}\n\n${clip.edits.cta.enabled ? clip.edits.cta.text : ""}`.trim();
    return Object.fromEntries(COPY_PLATFORMS.map((p) => [p, { title: clip.title.slice(0, LIMITS[p].title), caption }])) as Record<CopyPlatform, { title: string; caption: string }>;
  });
  const [copy, setCopy] = useState<(PostCopy & { note?: string }) | null>(null);
  const [copyFor, setCopyFor] = useState<CopyPlatform>("youtube");
  const [edited, setEdited] = useState(false);
  // language of titles and descriptions: the captions' language by default (translated or spoken)
  const spoken = project.detectedLanguage ?? (project.settings.language !== "auto" ? project.settings.language : null);
  // the language chosen for captions/texts when the project was created, even if the caption translation failed
  const captionLang = clip.edits.captionLanguage ?? project.settings.captionLanguage ?? spoken ?? "pt";
  const [lang, setLang] = useState(captionLang);
  const langOptions = [...new Set([captionLang, ...(spoken ? [spoken] : []), "pt", "en", "es"])];
  const setText = (p: CopyPlatform, patch: Partial<{ title: string; caption: string }>) => {
    setTexts((t) => ({ ...t, [p]: { ...t[p], ...patch } }));
    setEdited(true);
  };
  const [schedule, setSchedule] = useState(defaultSchedule);
  // the member's zone (Settings; America/Sao_Paulo by default) — never the browser's language
  const [tz] = useTimeZone();
  const [date, setDate] = useState(() => brDate(new Date(Date.now() + 2 * 3600_000), DEFAULT_TZ));
  const [time, setTime] = useState(() => brTime(new Date(Math.ceil((Date.now() + 2 * 3600_000) / 900_000) * 900_000), DEFAULT_TZ));
  const slots = quickSlots(new Date(), tz);
  const whenDate = fromFields(date, time, tz);
  const dateBad = date.length >= 10 && !parseBrDate(date);
  // judged when complete ("18:30" or "9:05"), not while the minutes are still being typed
  const timeBad = (time.length >= 5 || /:\d{2}$/.test(time)) && !parseTime(time);
  // TikTok: privacy, interactions and commercial disclosure chosen by hand, checked against the latest creator info
  const [tt, setTt] = useState<TikTokChoices>(NO_TIKTOK_CHOICES);
  const [ttInfo, setTtInfo] = useState<TikTokInfoState>({ status: "loading" });
  // YouTube: visibility and the "made for kids" declaration, both chosen by the creator (no default answer)
  const [ytPrivacy, setYtPrivacy] = useState<"" | "public" | "unlisted" | "private">("");
  const [ytKids, setYtKids] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<"ai" | "send" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [postId, setPostId] = useState<string | undefined>(undefined);
  const [published, setPublished] = useState(false);
  const [limit, setLimit] = useState<number | null>(null);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // one id per attempt: a double click or a network retry never creates two posts
  const requestId = useRef(newRequestId());

  useEffect(() => {
    fetch("/api/social/accounts")
      .then((r) => r.json())
      .then((j: { configured: boolean; demo: boolean; accounts: Account[]; limit?: number | null; overLimit?: string[] }) => {
        setState({ configured: j.configured, demo: j.demo });
        // accounts past the plan's limit (in connection order) are shown but cannot publish
        const list = j.accounts ?? [];
        const over = new Set(j.overLimit ?? (j.limit ? list.slice(j.limit).map((a) => a.id) : []));
        const allowed = list.filter((a) => !over.has(a.id));
        setAccounts(list);
        setLimit(j.limit ?? null);
        setChosen(allowed.filter((a) => a.healthy !== false).map((a) => a.id));
      })
      .catch(() => setAccounts([]));
  }, []);

  // what the finished clip says: only the ranges kept by the edit (silences, retakes and trims removed);
  // with translated captions and copy in that language, the translated lines of the same ranges
  const clipText = () => {
    const ranges = buildTimeline(project, clip).ranges;
    const inside = (s: number, e: number) => ranges.some((r) => s < r.e && e > r.s);
    const tr = project.captionTranslation;
    if (tr && lang === tr.language && clip.edits.captionLanguage === tr.language)
      return tr.segments.filter((g) => inside(g.s, g.e)).map((g) => g.text).join(" ");
    return project.words.filter((w) => inside(w.s, w.e)).map((w) => w.w).join(" ");
  };

  async function writeCaption(auto = false, more = false) {
    if (!auto && edited && !confirm("Gerar novos textos? O que você editou será substituído.")) return;
    setBusy("ai");
    if (!auto) setError(null);
    const r = await fetch("/api/ai/copy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: clip.title,
        text: clipText(),
        language: lang,
        // language of the text sent (the translation's, or the one heard)
        source: project.captionTranslation && lang === project.captionTranslation.language && clip.edits.captionLanguage === lang ? lang : spoken,
        category: project.settings.category ?? undefined,
        avoid: more && copy ? [...new Set([...copy.titles, ...COPY_PLATFORMS.map((p) => texts[p].title)])] : undefined,
      }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as (PostCopy & { note?: string; error?: string }) | null;
    setBusy(null);
    if (!r?.ok || !j?.variants) {
      if (!auto) setError(j?.error ?? "Não foi possível gerar os textos agora. Tente de novo em instantes ou escreva o seu.");
      return;
    }
    setCopy(j);
    setTexts(Object.fromEntries(COPY_PLATFORMS.map((p) => [p, { title: j.variants[p].title, caption: j.variants[p].caption }])) as Record<CopyPlatform, { title: string; caption: string }>);
    setEdited(false);
  }

  // the description and hashtags are written as soon as the panel opens (the creator reviews them)
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || !accounts?.length || !project.words.length) return;
    autoRan.current = true;
    void writeCaption(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  const chosenAccounts = (accounts ?? []).filter((a) => chosen.includes(a.id));
  const hasTikTok = chosenAccounts.some((a) => a.platform === "tiktok");
  const hasYouTube = chosenAccounts.some((a) => a.platform === "youtube");
  const tiktokIds = chosenAccounts.filter((a) => a.platform === "tiktok").map((a) => a.id);
  const clipSeconds = buildTimeline(project, clip).duration;
  // why TikTok cannot receive this post yet (the button stays off and says why)
  const ttProblem = !hasTikTok
    ? null
    : ttInfo.status === "loading"
      ? "Lendo os dados da sua conta do TikTok…"
      : ttInfo.status === "error"
        ? ttInfo.message
        : tiktokProblem(tt, clipSeconds, ttInfo.info);
  // a scheduled YouTube video goes out as public at the chosen time (private until then)
  const ytVisibility = schedule ? "public" : ytPrivacy;
  const mb = quality ? estimateMb(quality, outputFps(project.file.fps), buildTimeline(project, clip).duration) : 0;
  const issues = quality ? networkIssues(quality, clip.edits.format, chosenAccounts.map((a) => a.platform), mb) : [];
  const nameOf = (p: string) => p[0].toUpperCase() + p.slice(1);
  const wide = issues.filter((x) => x.why === "width").map((x) => nameOf(x.platform));
  const heavy = issues.filter((x) => x.why === "size").map((x) => `${nameOf(x.platform)} aceita até ${NETWORK_MAX_MB[x.platform]} MB`);


  async function send(allowDuplicate = false) {
    if (!videoUrl) {
      if (cloudFailed) onRetryCloud?.();
      return;
    }
    const at = schedule ? whenDate : null;
    if (schedule && !isFutureEnough(at, nowMs())) {
      setError("Escolha uma data e um horário pelo menos 1 minuto no futuro.");
      return;
    }
    if (ttProblem) {
      setError(ttProblem);
      return;
    }
    if (hasYouTube && !ytVisibility) {
      setError("Escolha a visibilidade do vídeo no YouTube: público, não listado ou privado.");
      return;
    }
    if (hasYouTube && ytKids === null) {
      setError("Responda se o vídeo é para crianças. O YouTube exige essa informação em todo vídeo.");
      return;
    }
    setBusy("send");
    setError(null);
    const scheduledFor = at ? at.toISOString() : null;
    const r = await fetch("/api/social/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        caption: texts[primary].caption,
        title: texts.youtube.title || texts[primary].title || clip.title,
        variants: Object.fromEntries(targetPlatforms.map((p) => [p, texts[p]])),
        videoUrl,
        projectId: project.id,
        clipId: clip.id,
        hook: clip.hook,
        durationSec: clipSeconds,
        captionStyle: clip.edits.captionStyle,
        preset: clip.edits.preset,
        format: clip.edits.format,
        thumb: project.thumb,
        scheduledFor,
        timezone: tz,
        requestId: requestId.current,
        allowDuplicate,
        tiktokPrivacy: hasTikTok ? tt.privacy : undefined,
        tiktok: hasTikTok ? postOptions(tt) : undefined,
        youtubePrivacy: hasYouTube ? ytVisibility : undefined,
        youtubeMadeForKids: hasYouTube ? ytKids : undefined,
        targets: chosenAccounts.map((a) => ({ platform: a.platform, accountId: a.id })),
      }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { error?: string; code?: string; status?: string; post?: { _id?: string; status?: string } } | null;
    setBusy(null);
    if (r?.status === 409 && j?.code === "duplicate") {
      if (j.status === "published" && confirm(`${j.error}\n\nPublicar mesmo assim?`)) {
        requestId.current = newRequestId();
        return send(true);
      }
      return setError(j.error ?? "Este corte já foi enviado para esta conta.");
    }
    // the same send is still running (e.g. a retry): keep the id, so the next click gets the first result
    if (r?.status === 409 && j?.code === "in_progress") return setError(j.error ?? "Este corte já está sendo enviado. Aguarde alguns segundos.");
    if (!r?.ok) {
      // a failed attempt gets a new id: the next click is a real retry
      requestId.current = newRequestId();
      return setError(j?.error ?? "Não foi possível publicar. Verifique sua conexão e tente de novo.");
    }
    setPartial(j?.post?.status === "partial");
    setPostId(j?.post?._id);
    setDone(scheduledFor);
    setPublished(true);
    onPublished?.(scheduledFor, [...new Set(chosenAccounts.map((a) => a.platform))], j?.post?._id ? { postId: j.post._id, status: j.post.status ?? (scheduledFor ? "scheduled" : "publishing") } : undefined);
  }

  if (accounts === null) return <div className="skeleton mt-4 h-24 rounded-2xl" />;

  if (!accounts.length)
    return (
      <div className="mt-4 rounded-2xl border border-line bg-surface-2 p-4 text-sm">
        <p className="font-semibold">Publique direto daqui</p>
        <p className="mt-1 text-ink-3">
          {state?.demo
            ? "Na conta de demonstração a publicação fica desligada. Assine para conectar suas redes."
            : !state?.configured
              ? "A publicação automática ainda não foi ativada neste Clipo."
              : "Conecte TikTok, Instagram, YouTube e outras redes uma vez e publique ou agende cada corte com um clique."}
        </p>
        {!state?.demo && state?.configured && (
          <Link href="/conexoes" className="btn btn-soft btn-sm mt-3">
            Conectar redes
          </Link>
        )}
      </div>
    );

  if (published) return <PublishedNote when={done} partial={partial} postId={postId} onViewAgenda={onViewAgenda} tiktok={hasTikTok} />;

  const isCopy = (p: string): p is CopyPlatform => (COPY_PLATFORMS as string[]).includes(p);
  const targetPlatforms = [...new Set(chosenAccounts.map((a) => a.platform).filter(isCopy))];
  // the tabs follow the chosen accounts; with none chosen, all four networks
  const tabs: CopyPlatform[] = targetPlatforms.length ? COPY_PLATFORMS.filter((p) => targetPlatforms.includes(p)) : COPY_PLATFORMS;
  const primary: CopyPlatform = tabs.includes(copyFor) ? copyFor : tabs[0];

  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface-2 p-4">
      <p className="text-sm font-semibold">Publicar nas suas redes</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {accounts.map((a, i) => {
          const on = chosen.includes(a.id);
          const overLimit = limit !== null && i >= limit;
          return (
            <button
              key={a.id}
              type="button"
              disabled={overLimit}
              onClick={() => setChosen((c) => (on ? c.filter((x) => x !== a.id) : [...c, a.id]))}
              className={cn("flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-colors disabled:opacity-40", on ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-3")}
              aria-pressed={on}
              title={overLimit ? `Seu plano publica em até ${limit} contas. Desconecte outra conta ou faça upgrade.` : a.healthy === false ? "A conexão desta conta precisa ser renovada em Conexões" : undefined}
            >
              <BrandLogo brand={brandOf(a.platform)} size={22} />
              {a.username ? `@${a.username.replace(/^@/, "")}` : PLATFORM_NAMES[a.platform] ?? a.platform}
              {a.healthy === false && <WarningCircle weight="fill" className="size-3.5 text-danger" />}
            </button>
          );
        })}
      </div>
      {chosenAccounts.some((a) => a.healthy === false) && (
        <p className="mt-2 text-[11px] text-danger">
          Uma das contas escolhidas está com a conexão expirada. Reconecte em{" "}
          <Link href="/conexoes" className="underline">
            Conexões
          </Link>{" "}
          antes de publicar.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-3">Título, descrição e hashtags</span>
        <div className="flex items-center gap-1.5">
          <select value={lang} onChange={(e) => setLang(e.target.value)} className="input h-7 w-auto py-0 text-[11px]" aria-label="Idioma dos títulos e descrições">
            {langOptions.map((l) => (
              <option key={l} value={l}>
                {languageLabel(l)}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => void writeCaption(false, !!copy)} disabled={busy !== null} className="btn btn-soft btn-sm h-7 px-2.5 text-xs" data-testid="generate-copy">
            <Sparkle weight="fill" className="size-3.5 text-butter" /> {busy === "ai" ? "Escrevendo…" : copy ? "Gerar outras opções" : "Gerar textos"}
          </button>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1" role="tablist" aria-label="Texto por rede">
        {tabs.map((p) => (
          <button key={p} type="button" role="tab" aria-selected={primary === p} onClick={() => setCopyFor(p)} className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", primary === p ? "bg-ink text-bg" : "bg-surface-3 text-ink-3")}>
            {PLATFORM_NAMES[p] ?? p}
          </button>
        ))}
      </div>
      <input
        value={texts[primary].title}
        onChange={(e) => setText(primary, { title: e.target.value })}
        maxLength={LIMITS[primary].title}
        className="input mt-1.5 h-9 text-sm"
        aria-label={`Título para ${PLATFORM_NAMES[primary] ?? primary}`}
        placeholder="Título"
        data-testid="post-title"
      />
      <textarea
        value={texts[primary].caption}
        onChange={(e) => setText(primary, { caption: e.target.value })}
        rows={5}
        maxLength={2200}
        className="input mt-1.5 h-auto resize-none py-2 text-sm"
        aria-label={`Descrição para ${PLATFORM_NAMES[primary] ?? primary}`}
        data-testid="post-caption"
      />
      {copy && (
        <p className="mt-1 flex gap-1 text-[11px] leading-snug text-ink-4" data-testid="copy-note">
          <Info className="mt-px size-3.5 shrink-0" />
          <span>
            {copy.source === "ia" ? "Sugestão da IA a partir da fala do corte. Revise antes de publicar." : (copy.note ?? "Sugestão automática do Clipo a partir das palavras do corte. Revise antes de publicar.")}
            {copy.subject?.topic ? ` Assunto: ${[copy.subject.topic, ...copy.subject.entities.filter((e) => e !== copy.subject.topic)].slice(0, 3).join(", ")}.` : ""} Cada rede recebe o próprio texto.
          </span>
        </p>
      )}
      {copy && copy.titles.length > 1 && (
        <div className="mt-1.5 flex flex-wrap gap-1" aria-label="Outras ideias de título">
          {copy.titles.map((t) => (
            <button key={t} type="button" onClick={() => setText(primary, { title: t.slice(0, LIMITS[primary].title) })} className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-3 hover:text-ink">
              {t}
            </button>
          ))}
        </div>
      )}

      {issues.length > 0 && (
        <p className="mt-2 flex gap-1.5 rounded-xl bg-butter/10 p-2.5 text-xs leading-snug text-ink-2" role="note" data-testid="network-size-warning">
          <Info className="mt-px size-3.5 shrink-0" />
          <span>
            {wide.length > 0 && <>{wide.join(" e ")} aceita no máximo 1920 px de largura: este arquivo em {quality}p pode ser recusado ou reduzido pela rede. </>}
            {heavy.length > 0 && <>{heavy.join("; ")}, e este arquivo deve ter ~{mb} MB. </>}
            Para essa rede, escolha uma resolução menor acima.
          </span>
        </p>
      )}

      <button type="button" onClick={() => setSchedule((s) => !s)} className="mt-2 flex w-full items-center justify-between gap-3 py-1.5 text-left text-sm text-ink-2" aria-pressed={schedule}>
        <span className="flex items-center gap-2">
          <CalendarBlank className="size-4" /> Agendar para depois
        </span>
        <span className="toggle" data-on={schedule} />
      </button>
      {schedule && (
        <div className="mt-1 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {slots.map((sl) => {
              const on = whenDate?.getTime() === sl.at.getTime();
              return (
                <button
                  key={sl.id}
                  type="button"
                  onClick={() => {
                    setDate(brDate(sl.at, tz));
                    setTime(brTime(sl.at, tz));
                    setError(null);
                  }}
                  aria-pressed={on}
                  className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold", on ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-3 hover:border-line-3")}
                >
                  {sl.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="block">
              <span className="sr-only">Data</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="DD/MM/AAAA"
                maxLength={10}
                value={date}
                onChange={(e) => setDate(maskBrDate(e.target.value))}
                className={cn("input text-sm", dateBad && "border-danger")}
                aria-label="Data (DD/MM/AAAA)"
                aria-invalid={dateBad}
                data-testid="schedule-date"
              />
            </label>
            <label className="block">
              <span className="sr-only">Horário</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="HH:MM"
                maxLength={5}
                value={time}
                onChange={(e) => setTime(maskTime(e.target.value, time))}
                onBlur={() => {
                  const t = parseTime(time);
                  if (t) setTime(`${String(t.h).padStart(2, "0")}:${String(t.mi).padStart(2, "0")}`);
                }}
                className={cn("input w-[6rem] text-sm", timeBad && "border-danger")}
                aria-label="Horário (24 horas, HH:MM)"
                aria-invalid={timeBad}
                data-testid="schedule-time"
              />
            </label>
          </div>
          <p className={cn("text-xs", whenDate && !isFutureEnough(whenDate) ? "text-danger" : "text-ink-3")} data-testid="schedule-summary">
            {dateBad
              ? "Data inválida. Use dia/mês/ano, por exemplo 08/12/2026."
              : timeBad
                ? "Horário inválido. Use 24 horas, por exemplo 18:30."
                : !whenDate
                  ? "Escolha a data (DD/MM/AAAA) e o horário (HH:MM)."
                  : isFutureEnough(whenDate)
                    ? `Vai ao ar ${describeWhen(whenDate, tz)}.`
                    : `${brDateTime(whenDate, tz)} já passou — escolha um horário no futuro.`}
          </p>
          <p className="text-[11px] text-ink-4">
            Fuso: {zoneLabel(tz)}. Troque em Configurações. As redes recebem o mesmo instante, convertido automaticamente.
          </p>
        </div>
      )}

      {hasYouTube && (
        <div className="mt-3" data-testid="youtube-options">
          <p className="text-xs font-semibold text-ink-3" id="yt-privacy-label">
            Visibilidade no YouTube
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="group" aria-labelledby="yt-privacy-label">
            {YOUTUBE_PRIVACY.map((p) => {
              const off = schedule && p.id !== "public";
              const on = ytVisibility === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => (setYtPrivacy(p.id), setError(null))}
                  disabled={off}
                  aria-pressed={on}
                  title={p.hint}
                  className={cn("min-h-9 rounded-xl border px-2 py-1.5 text-xs font-semibold disabled:opacity-40", on ? "border-accent bg-accent-soft" : "border-line text-ink-3")}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-ink-4">
            {schedule
              ? "Agendado: o vídeo fica privado até o horário escolhido e então é publicado como público. Para não listado ou privado, publique agora."
              : ytVisibility
                ? `${YOUTUBE_PRIVACY.find((p) => p.id === ytVisibility)!.label}: ${YOUTUBE_PRIVACY.find((p) => p.id === ytVisibility)!.hint}.`
                : "Escolha quem pode ver o vídeo."}
          </p>
          <p className="mt-3 text-xs font-semibold text-ink-3" id="yt-kids-label">
            Este vídeo é para crianças?
          </p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5" role="radiogroup" aria-labelledby="yt-kids-label">
            {[
              { v: true, label: "Sim, é para crianças" },
              { v: false, label: "Não é para crianças" },
            ].map((o) => (
              <button
                key={String(o.v)}
                type="button"
                role="radio"
                aria-checked={ytKids === o.v}
                onClick={() => (setYtKids(o.v), setError(null))}
                className={cn("min-h-9 rounded-xl border px-2 py-1.5 text-xs font-semibold", ytKids === o.v ? "border-accent bg-accent-soft" : "border-line text-ink-3")}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-ink-4">
            O YouTube exige essa resposta em todo vídeo (lei americana COPPA), e ela é sua responsabilidade.{" "}
            <a href="https://support.google.com/youtube/answer/9528076" target="_blank" rel="noopener noreferrer" className="underline">
              Saiba o que conta como conteúdo para crianças
            </a>
            .
          </p>
        </div>
      )}

      {hasTikTok && <TikTokOptions accountIds={tiktokIds} value={tt} onChange={setTt} onInfo={setTtInfo} />}
      {error && (
        <p className="mt-2 flex gap-1.5 text-xs text-danger">
          <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0" /> {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void send()}
        disabled={(!videoUrl && !cloudFailed) || !chosen.length || busy !== null || (Boolean(videoUrl) && ttProblem !== null)}
        title={videoUrl && ttProblem ? ttProblem : undefined}
        className="btn btn-primary mt-3 w-full"
      >
        <PaperPlaneTilt weight="fill" className="size-4" />
        {busy === "send" ? "Enviando…" : !videoUrl ? (cloudFailed ? "Salvar na nuvem de novo para publicar" : "Salvando o vídeo na nuvem…") : schedule ? "Agendar" : "Publicar agora"}
      </button>
      {videoUrl && ttProblem && !error && (
        <p className="mt-1.5 text-center text-[11px] text-ink-4" data-testid="tiktok-blocker">
          {ttProblem}
        </p>
      )}
    </div>
  );
}

export function PublishedNote({ when, partial = false, postId, onViewAgenda, tiktok = false }: { when: string | null; partial?: boolean; postId?: string; onViewAgenda?: () => void; tiktok?: boolean }) {
  const [tz] = useTimeZone();
  return (
    <div className="mt-4 flex items-start gap-2 rounded-2xl border border-mint/30 bg-mint-soft p-4 text-sm" data-testid="published-note">
      <CheckCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-mint" />
      <span>
        {when
          ? `Agendado para ${brDateTime(new Date(when), tz)} (${zoneLabel(tz)}). O serviço de publicação envia na hora marcada, mesmo com o aparelho desligado; o status muda para publicado quando a rede confirmar.`
          : "Enviado para as redes. Ainda não está publicado: as redes levam alguns minutos para processar o vídeo, e o status muda para publicado só quando elas confirmarem."}{" "}
        {partial && "Uma das redes recusou — veja o motivo na agenda. "}
        {tiktok && "No TikTok, pode levar alguns minutos para o vídeo ser processado e aparecer no seu perfil. "}
        <Link href={agendaHref(when, postId, tz)} onClick={onViewAgenda} className="font-semibold underline">
          Ver na agenda
        </Link>
      </span>
    </div>
  );
}
