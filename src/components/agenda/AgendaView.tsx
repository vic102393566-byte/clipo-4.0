"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowSquareOut, CaretLeft, CaretRight, Info, Trash, X } from "@phosphor-icons/react";
import { PublishDialog } from "@/components/publish/PublishDialog";
import { deleteCloudFile } from "@/engine/cloud";
import { canDropRender } from "@/engine/renderCache";
import { brDate, brTime, monthFromParam, zonedParts, zoneLabel } from "@/lib/schedule";
import { useTimeZone } from "@/lib/useTimeZone";
import { useProjects } from "@/components/projects/useProjects";
import { BrandLogo, brandOf } from "@/components/ui/BrandLogo";
import { useToast } from "@/components/ui/Toast";
import { markRendered, publicationFromSend, readyToSchedule, reconcile, setPublication } from "@/engine/clipState";
import { getProject, saveProject } from "@/engine/store";
import type { Clip, Project } from "@/engine/types";
import { HOOKS } from "@/lib/social";
import { cn } from "@/lib/utils";

type RemotePost = {
  id: string;
  title: string;
  content: string;
  status: string;
  scheduledFor: string | null;
  publishedAt: string | null;
  platforms: { platform: string; status: string; url: string | null; error?: string | null; state?: string }[];
  clipo: { projectId?: string; clipId?: string; thumb?: string; title: string } | null;
  /** scheduled | processing | published | failed | partial | canceled (computed by the server) */
  state?: string;
};

type Item = { id: string; title: string; at: Date; status: string; platforms: string[]; thumb?: string; demo?: boolean; post?: RemotePost };

const WEEK = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const STATUS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: "agendado", cls: "bg-lilac/20 text-lilac" },
  processing: { label: "processando", cls: "bg-butter-soft text-butter" },
  published: { label: "publicado", cls: "bg-mint-soft text-mint" },
  publishing: { label: "processando", cls: "bg-butter-soft text-butter" },
  partial: { label: "parcial", cls: "bg-butter-soft text-butter" },
  failed: { label: "falha", cls: "bg-danger-soft text-danger" },
  canceled: { label: "cancelado", cls: "bg-surface-3 text-ink-3" },
  draft: { label: "rascunho", cls: "bg-surface-3 text-ink-3" },
};

function demoItems(): Item[] {
  const base = new Date();
  base.setHours(19, 0, 0, 0);
  const titles = ["O erro que te deixa sem dinheiro", "3 apps que mudaram minha rotina", "Ninguém te conta isso sobre o 13º", "CLT ou PJ? A resposta vai te irritar", "Quando eu quase desisti de tudo", "Você sabe quanto custa seu café?"];
  const nets = ["tiktok", "instagram", "youtube"];
  return titles.map((t, i) => {
    const d = new Date(base.getTime() + (i * 2 - 3) * 86_400_000);
    d.setHours([12, 19, 20, 18, 21, 19][i]);
    return { id: `d${i}`, title: t, at: d, status: d < new Date() ? "published" : "scheduled", platforms: [nets[i % 3], nets[(i + 1) % 3]], demo: true };
  });
}

export function AgendaView({ demo }: { demo: boolean }) {
  const [tz] = useTimeZone();
  const { projects } = useProjects();
  const search = useSearchParams();
  const toast = useToast();
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d;
  });
  const [scheduling, setScheduling] = useState<{ project: Project; clip: Clip } | null>(null);
  const [posts, setPosts] = useState<RemotePost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Item | null>(null);
  const [clearing, setClearing] = useState(false);
  const [busy, setBusy] = useState(false);
  // "7 days ago" fixed when the page opens (render stays pure)
  const [openedAt] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (demo) return setPosts([]);
    const r = await fetch("/api/social/posts", { cache: "no-store" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { posts?: RemotePost[]; error?: string; code?: string; warning?: string | null } | null;
    if (!r?.ok) {
      setError(j?.code === "not_configured" ? null : (j?.error ?? "Não consegui carregar os posts."));
      return setPosts([]);
    }
    setError(j?.warning ?? null);
    setPosts(j?.posts ?? []);
    // the clips follow what the networks report (Agendados / Publicados / Falhas in the project)
    if (j?.posts?.length) {
      const ids = new Set(j.posts.map((p) => p.clipo?.projectId).filter((x): x is string => !!x));
      for (const id of ids) {
        const project = await getProject(id);
        if (project && reconcile(project, j.posts)) await saveProject(project);
      }
    }
  }, [demo]);
  useEffect(() => {
    // first load after mount (a microtask: no state change inside the effect body)
    void Promise.resolve().then(load);
  }, [load]);

  // deep link from a clip card: opened once per link (saving the project must not reopen it)
  const handledLink = useRef<string | null>(null);
  useEffect(() => {
    const pid = search.get("projeto");
    const cid = search.get("corte");
    const key = search.toString();
    if (!pid || !cid || !projects || handledLink.current === key) return;
    const project = projects.find((p) => p.id === pid);
    const clip = project?.clips.find((c) => c.id === cid);
    if (!project || !clip) return;
    handledLink.current = key;
    void Promise.resolve().then(() => setScheduling({ project, clip }));
  }, [search, projects]);

  // "Ver na agenda": the month of the post, and the post itself once the list has it
  const shownPost = useRef<string | null>(null);
  useEffect(() => {
    const month = monthFromParam(search.get("mes"));
    if (month) void Promise.resolve().then(() => setCursor(month));
  }, [search]);

  const queue = useMemo(
    () => (projects ?? []).flatMap((p) => p.clips.filter(readyToSchedule).map((c) => ({ project: p, clip: c }))),
    [projects],
  );

  const items: Item[] = useMemo(() => {
    if (demo) return demoItems();
    return (posts ?? [])
      .filter((p) => p.scheduledFor || p.publishedAt)
      .map((p) => ({
        id: p.id,
        title: p.clipo?.title || p.title || p.content.split("\n")[0] || "Post",
        at: new Date(p.publishedAt ?? p.scheduledFor!),
        status: p.state ?? p.status,
        platforms: p.platforms.map((x) => x.platform),
        thumb: p.clipo?.thumb,
        post: p,
      }));
  }, [posts, demo]);

  const days = useMemo(() => {
    const first = new Date(cursor);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  useEffect(() => {
    const id = search.get("post");
    if (!id || shownPost.current === id) return;
    const it = items.find((x) => x.id === id);
    if (!it) return;
    shownPost.current = id;
    void Promise.resolve().then(() => setOpen(it));
  }, [search, items]);

  // a cell is a calendar day; a post falls on the day it has in the member's zone
  const cellKey = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const today = brDate(new Date(), tz);
  // only posts still waiting count as scheduled (a canceled or failed one is not)
  const upcoming = items.filter((i) => i.at > new Date() && i.status === "scheduled").length;

  // the clip stops showing "scheduled"/"failed" once its Agenda record is gone (the video and project stay)
  async function forgetOnClip(ref: RemotePost["clipo"] | undefined) {
    const project = projects?.find((p) => p.id === ref?.projectId);
    if (!project || !ref?.clipId) return;
    // the freshest copy: the list above may be a few seconds old
    const p = (await getProject(project.id)) ?? structuredClone(project);
    const c = p.clips.find((x) => x.id === ref.clipId);
    if (c) setPublication(c, null);
    await saveProject(p);
  }

  /** Cancel a scheduled post, delete a failed record, or hide a partial one — always after confirmation. */
  async function remove(item: Item) {
    if (!item.post || busy) return;
    const ask =
      item.status === "scheduled"
        ? "Cancelar e excluir este agendamento? O post não será publicado. O vídeo e o projeto continuam salvos."
        : item.status === "partial"
          ? "Remover este registro da Agenda? O que já foi publicado continua nas redes. O vídeo e o projeto continuam salvos."
          : "Excluir este registro de falha da Agenda? Nada é apagado das redes, e o vídeo e o projeto continuam salvos.";
    if (!confirm(ask)) return;
    setBusy(true);
    const r = await fetch(`/api/social/posts?id=${encodeURIComponent(item.post.id)}`, { method: "DELETE" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { removed?: string; error?: string } | null;
    setBusy(false);
    if (!r?.ok) return toast({ title: item.status === "scheduled" ? "Não foi possível cancelar" : "Não foi possível excluir", body: j?.error, tone: "error" });
    if (j?.removed !== "hidden") await forgetOnClip(item.post.clipo);
    setOpen(null);
    toast({ title: j?.removed === "canceled" ? "Agendamento cancelado e excluído" : j?.removed === "hidden" ? "Removido da Agenda" : "Registro excluído", tone: "info" });
    void load();
  }

  const failedItems = items.filter((i) => i.status === "failed" && !i.demo);
  const oldFailed = failedItems.filter((i) => +i.at < openedAt - 7 * 86_400_000).length;

  async function clearFailures(days: number) {
    const n = days ? oldFailed : failedItems.length;
    if (busy || !n) return;
    if (!confirm(`Excluir ${n} ${n === 1 ? "registro de falha" : "registros de falha"} da Agenda? Nada é apagado das redes, e os vídeos e projetos continuam salvos.`)) return;
    setBusy(true);
    const r = await fetch(`/api/social/posts?falhas=${days}`, { method: "DELETE" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { removed?: number; ids?: string[]; error?: string } | null;
    setBusy(false);
    if (!r?.ok) return toast({ title: "Não foi possível limpar as falhas", body: j?.error, tone: "error" });
    for (const id of j?.ids ?? []) await forgetOnClip(items.find((i) => i.id === id)?.post?.clipo);
    setClearing(false);
    toast({ title: `${j?.removed ?? 0} ${j?.removed === 1 ? "registro excluído" : "registros excluídos"}`, tone: "info" });
    void load();
  }

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2">Publicação</p>
          <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">Agenda</h1>
          <p className="mt-2 text-ink-3">{demo ? "Exemplo de agenda (conta de demonstração)." : `${upcoming} ${upcoming === 1 ? "post agendado" : "posts agendados"} · publicados automaticamente na hora marcada.`}</p>
        </div>
        <div className="flex items-center gap-2">
          {failedItems.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm text-danger" onClick={() => setClearing(true)} data-testid="agenda-clear-failed">
              <Trash className="size-4" /> Limpar falhas
            </button>
          )}
          <button type="button" className="btn btn-soft btn-icon" aria-label="Mês anterior" onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() - 1, 1))}>
            <CaretLeft className="size-4" />
          </button>
          <span className="min-w-[150px] text-center font-semibold capitalize">{cursor.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
          <button type="button" className="btn btn-soft btn-icon" aria-label="Próximo mês" onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + 1, 1))}>
            <CaretRight className="size-4" />
          </button>
        </div>
      </header>
      {error && <p className="mt-4 rounded-2xl border border-line bg-surface-2 p-3 text-sm text-ink-2">{error}</p>}

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[1fr_360px]">
        <div className="card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line">
            {WEEK.map((d) => (
              <div key={d} className="px-2 py-2.5 text-center text-xs font-medium uppercase tracking-wide text-ink-4">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d, i) => {
              const inMonth = d.getMonth() === cursor.getMonth();
              const dayItems = items.filter((it) => brDate(it.at, tz) === cellKey(d)).sort((a, b) => +a.at - +b.at);
              return (
                <div key={i} className={cn("min-h-[92px] border-b border-r border-line p-1.5 sm:min-h-[118px] sm:p-2", !inMonth && "bg-bg-2/60", i % 7 === 6 && "border-r-0")}>
                  <span className={cn("inline-grid size-6 place-items-center rounded-full text-xs", cellKey(d) === today ? "bg-accent font-bold text-accent-ink" : inMonth ? "text-ink-2" : "text-ink-4")}>{d.getDate()}</span>
                  <div className="mt-1 space-y-1">
                    {dayItems.slice(0, 3).map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => setOpen(it)}
                        className={cn("flex w-full items-center gap-1 overflow-hidden rounded-md bg-surface-2 px-1 py-0.5 text-left text-[10.5px] leading-tight ring-1 ring-line hover:ring-line-3", it.status === "failed" && "ring-danger/50")}
                        title={it.title}
                      >
                        {it.platforms[0] && <BrandLogo brand={brandOf(it.platforms[0])} size={14} />}
                        <span className="hidden font-mono text-ink-4 sm:inline">{brTime(it.at, tz)}</span>
                        <span className="truncate text-ink-2">{it.title}</span>
                      </button>
                    ))}
                    {dayItems.length > 3 && <p className="text-[10px] text-ink-4">+{dayItems.length - 3}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <aside className="card flex flex-col p-5">
          <h2 className="font-semibold">Prontos para agendar</h2>
          <p className="text-sm text-ink-3">Cortes aprovados ou exportados</p>
          {queue.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-line-3 p-5 text-center text-sm text-ink-3">
              Aprove cortes em um projeto para eles aparecerem aqui.
              <Link href="/projetos" className="btn btn-soft btn-sm mt-3">
                Ver projetos
              </Link>
            </div>
          ) : (
            <ul className="mt-4 space-y-2">
              {queue.map(({ project, clip }) => (
                <li key={`${project.id}:${clip.id}`} className="flex items-center gap-3 rounded-2xl border border-line p-2.5">
                  <span className="grid h-12 w-[27px] shrink-0 place-items-center rounded-md bg-surface-3 font-mono text-[10px] font-bold text-accent">{clip.score}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{clip.title}</p>
                    <p className="text-xs text-ink-4">
                      {HOOKS[clip.hook].label} · {clip.edits.format}
                    </p>
                  </div>
                  <button type="button" onClick={() => setScheduling({ project, clip })} className="btn btn-primary btn-sm shrink-0">
                    Agendar
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-auto pt-5">
            <div className="flex gap-2 rounded-2xl bg-surface-2 p-3 text-xs text-ink-3">
              <Info className="mt-0.5 size-4 shrink-0" />
              Não precisa baixar nada: ao agendar, o Clipo prepara o vídeo e guarda na sua nuvem privada. Depois disso a publicação sai na hora marcada, mesmo com o aparelho desligado. A publicação usa o login oficial de cada rede, feito em Conexões.
            </div>
          </div>
        </aside>
      </div>

      <AnimatePresence>
        {open && (
          <Sheet title={open.demo ? "Exemplo" : STATUS[open.status]?.label ?? open.status} subtitle={open.title} onClose={() => setOpen(null)}>
            <p className="mt-3 text-sm text-ink-3">
              {open.at.toLocaleDateString("pt-BR", { weekday: "long", timeZone: tz })}, {brDate(open.at, tz)} às {brTime(open.at, tz)} · {zoneLabel(tz, open.at)}
            </p>
            <ul className="mt-3 space-y-2">
              {(open.post?.platforms ?? open.platforms.map((p) => ({ platform: p, status: open.status, url: null }))).map((x, i) => (
                <li key={i} className="flex items-center gap-3 rounded-xl border border-line p-2.5">
                  <BrandLogo brand={brandOf(x.platform)} size={28} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="capitalize">{x.platform === "twitter" ? "X" : x.platform}</span>
                    {"error" in x && x.error && <span className="mt-0.5 block text-xs leading-snug text-danger">{x.error}</span>}
                  </span>
                  <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase", (STATUS[("state" in x && x.state) || x.status] ?? STATUS.draft).cls)}>{(STATUS[("state" in x && x.state) || x.status] ?? { label: x.status }).label}</span>
                  {x.url && (
                    <a href={x.url} target="_blank" rel="noreferrer" className="btn btn-soft btn-icon btn-sm" aria-label="Abrir post">
                      <ArrowSquareOut className="size-4" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
            {open.post?.content && <p className="mt-3 whitespace-pre-line rounded-xl bg-surface-2 p-3 text-sm text-ink-2">{open.post.content}</p>}
            {!open.demo && (open.status === "failed" || open.status === "partial") && open.post?.clipo?.projectId && open.post.clipo.clipId && (
              <Link href={`/agenda?projeto=${open.post.clipo.projectId}&corte=${open.post.clipo.clipId}`} onClick={() => setOpen(null)} className="btn btn-primary btn-sm mt-4">
                Tentar de novo
              </Link>
            )}
            {!open.demo && open.status === "scheduled" && (
              <button type="button" disabled={busy} onClick={() => remove(open)} className="btn btn-ghost btn-sm mt-4 text-danger" data-testid="agenda-cancel">
                <Trash className="size-4" /> Cancelar e excluir agendamento
              </button>
            )}
            {!open.demo && (open.status === "failed" || open.status === "partial") && (
              <button type="button" disabled={busy} onClick={() => remove(open)} className="btn btn-ghost btn-sm mt-4 ml-2 text-danger" data-testid="agenda-delete">
                <Trash className="size-4" /> {open.status === "partial" ? "Remover da Agenda" : "Excluir"}
              </button>
            )}
          </Sheet>
        )}
        {clearing && (
          <Sheet title="Limpar falhas" subtitle="Registros de publicações que falharam" onClose={() => setClearing(false)}>
            <p className="mt-3 text-sm text-ink-3">Remove só os registros da Agenda. Nada é apagado das redes, e os vídeos e projetos continuam salvos. Publicações parciais não entram na limpeza.</p>
            <div className="mt-4 flex flex-col gap-2">
              <button type="button" disabled={busy || !oldFailed} onClick={() => clearFailures(7)} className="btn btn-soft btn-sm justify-start" data-testid="agenda-clear-old">
                Falhas com mais de 7 dias ({oldFailed})
              </button>
              <button type="button" disabled={busy || !failedItems.length} onClick={() => clearFailures(0)} className="btn btn-soft btn-sm justify-start text-danger" data-testid="agenda-clear-all">
                Todas as falhas ({failedItems.length})
              </button>
            </div>
          </Sheet>
        )}
      </AnimatePresence>

      {scheduling && (
        <PublishDialog
          open
          onClose={() => setScheduling(null)}
          project={scheduling.project}
          clip={scheduling.clip}
          defaultSchedule
          onRendered={async (r) => {
            const p = (await getProject(scheduling.project.id)) ?? structuredClone(scheduling.project);
            const c = p.clips.find((x) => x.id === scheduling.clip.id);
            if (!c) return;
            const dropOld = r.previous && canDropRender(c);
            markRendered(c, r);
            await saveProject(p);
            if (dropOld) void deleteCloudFile(r.previous);
          }}
          onPublished={async (when, platforms, post) => {
            const p = (await getProject(scheduling.project.id)) ?? structuredClone(scheduling.project);
            const c = p.clips.find((x) => x.id === scheduling.clip.id);
            if (c) setPublication(c, publicationFromSend(when, platforms, post));
            await saveProject(p);
            if (when) {
              const p = zonedParts(new Date(when), tz);
              setCursor(new Date(p.y, p.mo - 1, 1));
            }
            void load();
          }}
        />
      )}
    </div>
  );
}

function Sheet({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <motion.div className="fixed inset-0 z-[80] grid place-items-end bg-black/60 backdrop-blur-sm sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 34 }}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-line-2 bg-surface p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:rounded-[28px]"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow mb-1 capitalize">{title}</p>
            <h2 className="text-lg font-bold leading-snug">{subtitle}</h2>
          </div>
          <button type="button" className="btn btn-soft btn-icon btn-sm shrink-0" onClick={onClose} aria-label="Fechar">
            <X className="size-4" />
          </button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
}
