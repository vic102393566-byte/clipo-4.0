"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarBlank, CheckCircle, PaperPlaneTilt, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo, brandOf, PLATFORM_NAMES } from "@/components/ui/BrandLogo";
import { buildTimeline } from "@/engine/timing";
import type { Clip, Project } from "@/engine/types";
import { cn } from "@/lib/utils";

type Account = { id: string; platform: string; username: string; name: string; avatar: string | null };

function localInput(d: Date) {
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 16);
}

/** Publish or schedule an exported clip on the member's connected networks. */
export function PublishPanel({
  project,
  clip,
  videoUrl,
  onPublished,
  defaultSchedule = false,
  cloudFailed = false,
  onRetryCloud,
}: {
  project: Project;
  clip: Clip;
  videoUrl: string | null;
  onPublished?: (when: string | null, platforms: string[]) => void;
  defaultSchedule?: boolean;
  /** the export exists but could not be saved to the cloud (publishing needs its public URL) */
  cloudFailed?: boolean;
  onRetryCloud?: () => void;
}) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [state, setState] = useState<{ configured: boolean; demo: boolean } | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [caption, setCaption] = useState(() => `${clip.title}\n\n${clip.edits.cta.enabled ? clip.edits.cta.text : ""}`.trim());
  const [schedule, setSchedule] = useState(defaultSchedule);
  const [when, setWhen] = useState(() => localInput(new Date(Date.now() + 2 * 3600_000)));
  const [busy, setBusy] = useState<"ai" | "send" | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [published, setPublished] = useState(false);
  const [partial, setPartial] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/social/accounts")
      .then((r) => r.json())
      .then((j: { configured: boolean; demo: boolean; accounts: Account[] }) => {
        setState({ configured: j.configured, demo: j.demo });
        setAccounts(j.accounts ?? []);
        setChosen((j.accounts ?? []).map((a) => a.id));
      })
      .catch(() => setAccounts([]));
  }, []);

  async function writeCaption() {
    setBusy("ai");
    setError(null);
    const text = project.words
      .filter((w) => w.s >= clip.start + clip.edits.trimStart && w.e <= clip.end + clip.edits.trimEnd)
      .map((w) => w.w)
      .join(" ");
    const r = await fetch("/api/ai/copy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: clip.title, text }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { caption?: string; hashtags?: string[]; error?: string } | null;
    setBusy(null);
    if (!r?.ok || !j?.caption) return setError(j?.error ?? "A IA não respondeu.");
    setCaption(`${j.caption}\n\n${(j.hashtags ?? []).map((h) => `#${h.replace(/^#/, "")}`).join(" ")}`.trim());
  }

  async function send() {
    if (!videoUrl) {
      if (cloudFailed) onRetryCloud?.();
      return;
    }
    const at = schedule ? new Date(when) : null;
    if (at && (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000)) {
      setError("Escolha uma data e um horário pelo menos 1 minuto no futuro.");
      return;
    }
    setBusy("send");
    setError(null);
    const scheduledFor = at ? at.toISOString() : null;
    const targets = (accounts ?? []).filter((a) => chosen.includes(a.id));
    const r = await fetch("/api/social/publish", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        caption,
        title: clip.title,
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
        targets: targets.map((a) => ({ platform: a.platform, accountId: a.id })),
      }),
    }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { error?: string; post?: { status?: string } } | null;
    setBusy(null);
    if (!r?.ok) return setError(j?.error ?? "Não foi possível publicar.");
    setPartial(j?.post?.status === "partial");
    setDone(scheduledFor);
    setPublished(true);
    onPublished?.(scheduledFor, [...new Set(targets.map((a) => a.platform))]);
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

  if (published) return <PublishedNote when={done} partial={partial} />;

  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface-2 p-4">
      <p className="text-sm font-semibold">Publicar nas suas redes</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {accounts.map((a) => {
          const on = chosen.includes(a.id);
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => setChosen((c) => (on ? c.filter((x) => x !== a.id) : [...c, a.id]))}
              className={cn("flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-colors", on ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-3")}
              aria-pressed={on}
            >
              <BrandLogo brand={brandOf(a.platform)} size={22} />
              {a.username ? `@${a.username.replace(/^@/, "")}` : PLATFORM_NAMES[a.platform] ?? a.platform}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <span className="text-xs font-semibold text-ink-3">Legenda do post</span>
        <button type="button" onClick={writeCaption} disabled={busy !== null} className="btn btn-soft btn-sm h-7 px-2.5 text-xs">
          <Sparkle weight="fill" className="size-3.5 text-butter" /> {busy === "ai" ? "Escrevendo…" : "Escrever com IA"}
        </button>
      </div>
      <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={4} maxLength={2200} className="input mt-1.5 h-auto resize-none py-2 text-sm" />
      <button type="button" onClick={() => setSchedule((s) => !s)} className="mt-2 flex w-full items-center justify-between gap-3 py-1.5 text-left text-sm text-ink-2" aria-pressed={schedule}>
        <span className="flex items-center gap-2">
          <CalendarBlank className="size-4" /> Agendar para depois
        </span>
        <span className="toggle" data-on={schedule} />
      </button>
      {schedule && <input type="datetime-local" value={when} min={localInput(new Date())} onChange={(e) => setWhen(e.target.value)} className="input mt-1 text-sm" />}
      {(accounts ?? []).some((a) => chosen.includes(a.id) && a.platform === "tiktok") && (
        <p className="mt-2 text-[11px] leading-snug text-ink-4">
          Ao publicar no TikTok você confirma que revisou o vídeo e concorda com a{" "}
          <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer" className="underline">
            Confirmação de Uso de Música
          </a>{" "}
          do TikTok. O vídeo sai como público.
        </p>
      )}
      {error && (
        <p className="mt-2 flex gap-1.5 text-xs text-danger">
          <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0" /> {error}
        </p>
      )}
      <button type="button" onClick={send} disabled={(!videoUrl && !cloudFailed) || !chosen.length || busy !== null} className="btn btn-primary mt-3 w-full">
        <PaperPlaneTilt weight="fill" className="size-4" />
        {busy === "send" ? "Enviando…" : !videoUrl ? (cloudFailed ? "Salvar na nuvem de novo para publicar" : "Salvando o vídeo na nuvem…") : schedule ? "Agendar" : "Publicar agora"}
      </button>
    </div>
  );
}

export function PublishedNote({ when, partial = false }: { when: string | null; partial?: boolean }) {
  return (
    <div className="mt-4 flex items-start gap-2 rounded-2xl border border-mint/30 bg-mint-soft p-4 text-sm">
      <CheckCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-mint" />
      <span>
        {when ? `Agendado para ${new Date(when).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.` : "Enviado! As redes levam alguns minutos para processar o vídeo."}{" "}
        {partial && "Uma das redes recusou — veja o motivo na agenda. "}
        <Link href="/agenda" className="font-semibold underline">
          Ver na agenda
        </Link>
      </span>
    </div>
  );
}
