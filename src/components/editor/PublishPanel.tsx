"use client";

import { estimateMb, NETWORK_MAX_MB, networkIssues, outputFps, type ExportQuality } from "@/engine/quality";
import { nowMs } from "@/lib/utils";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CalendarBlank, CheckCircle, Info, PaperPlaneTilt, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo, brandOf, PLATFORM_NAMES } from "@/components/ui/BrandLogo";
import { buildTimeline } from "@/engine/timing";
import type { Clip, Project } from "@/engine/types";
import type { CopyPlatform, PostCopy } from "@/lib/post-copy";
import { agendaHref, describeWhen, fromFields, isFutureEnough, localDate, localTime, quickSlots } from "@/lib/schedule";
import { cn } from "@/lib/utils";

type Account = { id: string; platform: string; username: string; name: string; avatar: string | null; healthy?: boolean };

const TIKTOK_PRIVACY: { id: string; label: string }[] = [
  { id: "PUBLIC_TO_EVERYONE", label: "Todo mundo" },
  { id: "MUTUAL_FOLLOW_FRIENDS", label: "Amigos" },
  { id: "FOLLOWER_OF_CREATOR", label: "Seguidores" },
  { id: "SELF_ONLY", label: "Só eu" },
];

const newRequestId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

const timeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "";
  }
};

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
  const [caption, setCaption] = useState(() => `${clip.title}\n\n${clip.edits.cta.enabled ? clip.edits.cta.text : ""}`.trim());
  const [copy, setCopy] = useState<(PostCopy & { note?: string }) | null>(null);
  const [copyFor, setCopyFor] = useState<CopyPlatform>("tiktok");
  const [edited, setEdited] = useState(false);
  const [schedule, setSchedule] = useState(defaultSchedule);
  const [date, setDate] = useState(() => localDate(new Date(Date.now() + 2 * 3600_000)));
  const [time, setTime] = useState(() => localTime(new Date(Math.ceil((Date.now() + 2 * 3600_000) / 900_000) * 900_000)));
  const [slots] = useState(() => quickSlots());
  const whenDate = fromFields(date, time);
  const [privacy, setPrivacy] = useState<string>("");
  const [busy, setBusy] = useState<"ai" | "send" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [postId, setPostId] = useState<string | undefined>(undefined);
  const [published, setPublished] = useState(false);
  const [limit, setLimit] = useState<number | null>(null);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // one id per attempt: a double click or a network retry never creates two posts
  const requestId = useRef(newRequestId());
  const tz = timeZone();

  useEffect(() => {
    fetch("/api/social/accounts")
      .then((r) => r.json())
      .then((j: { configured: boolean; demo: boolean; accounts: Account[]; limit?: number | null }) => {
        setState({ configured: j.configured, demo: j.demo });
        // accounts past the plan's limit (in connection order) are shown but cannot publish
        const list = j.accounts ?? [];
        const allowed = j.limit ? list.slice(0, j.limit) : list;
        setAccounts(list);
        setLimit(j.limit ?? null);
        setChosen(allowed.filter((a) => a.healthy !== false).map((a) => a.id));
      })
      .catch(() => setAccounts([]));
  }, []);

  const clipText = () =>
    project.words
      .filter((w) => w.s >= clip.start + clip.edits.trimStart && w.e <= clip.end + clip.edits.trimEnd)
      .map((w) => w.w)
      .join(" ");

  async function writeCaption(auto = false) {
    setBusy("ai");
    if (!auto) setError(null);
    const r = await fetch("/api/ai/copy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: clip.title, text: clipText(), language: project.detectedLanguage ?? project.settings.language }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as (PostCopy & { note?: string; error?: string }) | null;
    setBusy(null);
    if (!r?.ok || !j?.variants) {
      if (!auto) setError(j?.error ?? "Não consegui gerar o texto agora.");
      return;
    }
    setCopy(j);
    setCaption(j.variants[copyFor].caption);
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
  const mb = quality ? estimateMb(quality, outputFps(project.file.fps), buildTimeline(project, clip).duration) : 0;
  const issues = quality ? networkIssues(quality, clip.edits.format, chosenAccounts.map((a) => a.platform), mb) : [];
  const nameOf = (p: string) => p[0].toUpperCase() + p.slice(1);
  const wide = issues.filter((x) => x.why === "width").map((x) => nameOf(x.platform));
  const heavy = issues.filter((x) => x.why === "size").map((x) => `${nameOf(x.platform)} aceita até ${NETWORK_MAX_MB[x.platform]} MB`);

  function pickVariant(p: CopyPlatform) {
    setCopyFor(p);
    if (copy && (!edited || confirm("Trocar pelo texto sugerido para esta rede? Suas alterações na legenda serão substituídas."))) {
      setCaption(copy.variants[p].caption);
      setEdited(false);
    }
  }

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
    if (hasTikTok && !privacy) {
      setError("Escolha quem pode ver o vídeo no TikTok.");
      return;
    }
    setBusy("send");
    setError(null);
    const scheduledFor = at ? at.toISOString() : null;
    const r = await fetch("/api/social/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        caption,
        title: copy?.variants.youtube.title || clip.title,
        videoUrl,
        projectId: project.id,
        clipId: clip.id,
        hook: clip.hook,
        durationSec: buildTimeline(project, clip).duration,
        captionStyle: clip.edits.captionStyle,
        preset: clip.edits.preset,
        format: clip.edits.format,
        thumb: project.thumb,
        scheduledFor,
        timezone: tz,
        requestId: requestId.current,
        allowDuplicate,
        tiktokPrivacy: hasTikTok ? privacy : undefined,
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

  if (published) return <PublishedNote when={done} partial={partial} postId={postId} onViewAgenda={onViewAgenda} />;

  const variants: CopyPlatform[] = ["tiktok", "instagram", "youtube"];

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

      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-3">Legenda do post</span>
        <button type="button" onClick={() => void writeCaption()} disabled={busy !== null} className="btn btn-soft btn-sm h-7 px-2.5 text-xs">
          <Sparkle weight="fill" className="size-3.5 text-butter" /> {busy === "ai" ? "Escrevendo…" : copy ? "Gerar de novo" : "Gerar descrição e hashtags"}
        </button>
      </div>
      {copy && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="text-[11px] text-ink-4">Texto pensado para:</span>
          {variants.map((p) => (
            <button key={p} type="button" onClick={() => pickVariant(p)} className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", copyFor === p ? "bg-ink text-bg" : "bg-surface-3 text-ink-3")}>
              {PLATFORM_NAMES[p] ?? p}
            </button>
          ))}
        </div>
      )}
      <textarea
        value={caption}
        onChange={(e) => {
          setCaption(e.target.value);
          setEdited(true);
        }}
        rows={5}
        maxLength={2200}
        className="input mt-1.5 h-auto resize-none py-2 text-sm"
      />
      {copy && (
        <p className="mt-1 flex gap-1 text-[11px] leading-snug text-ink-4">
          <Info className="mt-px size-3.5 shrink-0" />
          {copy.source === "ia" ? `Sugestão da IA (${copy.provider ?? "IA"}) a partir da fala do corte — revise antes de publicar.` : (copy.note ?? "Sugestão gerada pelas regras do Clipo a partir das palavras do corte.")} O mesmo texto vai para todas as redes marcadas.
        </p>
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
                    setDate(localDate(sl.at));
                    setTime(localTime(sl.at));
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
              <input type="date" value={date} min={localDate(new Date())} onChange={(e) => setDate(e.target.value)} className="input text-sm" aria-label="Data" />
            </label>
            <label className="block">
              <span className="sr-only">Horário</span>
              <input type="time" value={time} step={300} onChange={(e) => setTime(e.target.value)} className="input w-[7.5rem] text-sm" aria-label="Horário" />
            </label>
          </div>
          <p className={cn("text-xs", whenDate && !isFutureEnough(whenDate) ? "text-danger" : "text-ink-3")} data-testid="schedule-summary">
            {!whenDate ? "Escolha a data e o horário." : isFutureEnough(whenDate) ? `Vai ao ar ${describeWhen(whenDate)}.` : "Esse horário já passou — escolha um horário no futuro."}
          </p>
          <p className="text-[11px] text-ink-4">
            Horário do seu aparelho{tz ? ` (${tz.replace(/_/g, " ")})` : ""}. As redes recebem o mesmo instante, convertido automaticamente.
          </p>
        </div>
      )}

      {hasTikTok && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-ink-3">Quem pode ver no TikTok?</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {TIKTOK_PRIVACY.map((p) => (
              <button key={p.id} type="button" onClick={() => setPrivacy(p.id)} aria-pressed={privacy === p.id} className={cn("rounded-xl border px-2 py-1.5 text-xs font-semibold", privacy === p.id ? "border-accent bg-accent-soft" : "border-line text-ink-3")}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] leading-snug text-ink-4">
            Ao publicar no TikTok você confirma que revisou o vídeo e concorda com a{" "}
            <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer" className="underline">
              Confirmação de Uso de Música
            </a>{" "}
            do TikTok. Contas privadas só aceitam opções restritas.
          </p>
        </div>
      )}
      {error && (
        <p className="mt-2 flex gap-1.5 text-xs text-danger">
          <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0" /> {error}
        </p>
      )}
      <button type="button" onClick={() => void send()} disabled={(!videoUrl && !cloudFailed) || !chosen.length || busy !== null} className="btn btn-primary mt-3 w-full">
        <PaperPlaneTilt weight="fill" className="size-4" />
        {busy === "send" ? "Enviando…" : !videoUrl ? (cloudFailed ? "Salvar na nuvem de novo para publicar" : "Salvando o vídeo na nuvem…") : schedule ? "Agendar" : "Publicar agora"}
      </button>
    </div>
  );
}

export function PublishedNote({ when, partial = false, postId, onViewAgenda }: { when: string | null; partial?: boolean; postId?: string; onViewAgenda?: () => void }) {
  return (
    <div className="mt-4 flex items-start gap-2 rounded-2xl border border-mint/30 bg-mint-soft p-4 text-sm" data-testid="published-note">
      <CheckCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-mint" />
      <span>
        {when
          ? `Agendado para ${new Date(when).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. O serviço de publicação envia na hora marcada, mesmo com o aparelho desligado; o status muda para publicado quando a rede confirmar.`
          : "Enviado para as redes. Ainda não está publicado: as redes levam alguns minutos para processar o vídeo, e o status muda para publicado só quando elas confirmarem."}{" "}
        {partial && "Uma das redes recusou — veja o motivo na agenda. "}
        <Link href={agendaHref(when, postId)} onClick={onViewAgenda} className="font-semibold underline">
          Ver na agenda
        </Link>
      </span>
    </div>
  );
}
