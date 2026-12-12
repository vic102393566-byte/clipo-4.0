"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { FilmStrip, Plus, Scissors, Trash, WarningCircle } from "@phosphor-icons/react";
import { deleteProject } from "@/engine/store";
import { cn, fmt } from "@/lib/utils";
import { useProjects } from "./useProjects";

export function ProjectsView() {
  const { projects } = useProjects();

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2">Seus vídeos</p>
          <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">Projetos</h1>
          <p className="mt-2 text-ink-3">Cada vídeo bruto vira um projeto com todos os cortes sugeridos.</p>
        </div>
        <Link href="/criar" className="btn btn-primary self-start">
          <Plus weight="bold" className="size-4" /> Novo projeto
        </Link>
      </header>

      {projects === null ? (
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton aspect-[4/3] rounded-[22px]" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="mt-10 flex flex-col items-center rounded-[28px] border border-dashed border-line-3 px-6 py-16 text-center">
          <span className="grid size-16 place-items-center rounded-[22px] bg-surface-2">
            <FilmStrip weight="duotone" className="size-8 text-accent" />
          </span>
          <h2 className="mt-5 text-xl font-semibold">Nenhum projeto ainda</h2>
          <p className="mt-1 max-w-sm text-sm text-ink-3">Envie seu primeiro vídeo bruto e veja o Clipo transformar em cortes prontos para postar.</p>
          <Link href="/criar" className="btn btn-primary mt-6">
            <Plus weight="bold" className="size-4" /> Enviar primeiro vídeo
          </Link>
        </div>
      ) : (
        <motion.ul
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
          className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          <motion.li variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }}>
            <Link
              href="/criar"
              className="flex h-full min-h-[180px] flex-col sm:min-h-[240px] items-center justify-center gap-3 rounded-[22px] border-2 border-dashed border-line-3 text-ink-3 transition-colors hover:border-accent hover:text-ink"
            >
              <span className="grid size-12 place-items-center rounded-2xl bg-accent text-accent-ink">
                <Plus weight="bold" className="size-6" />
              </span>
              <span className="font-semibold">Novo projeto</span>
            </Link>
          </motion.li>
          {projects.map((p) => {
            const approved = p.clips.filter((c) => c.status === "approved" || c.status === "exported" || c.status === "scheduled").length;
            return (
              <motion.li key={p.id} variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }} className="group relative min-w-0">
                <Link href={`/projetos/${p.id}`} className="card card-hover block overflow-hidden">
                  <div className="relative aspect-video bg-surface-2">
                    {p.thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.thumb} alt="" className="size-full object-cover" />
                    ) : (
                      <div className="grid size-full place-items-center">
                        <FilmStrip className="size-10 text-ink-4" />
                      </div>
                    )}
                    <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 font-mono text-[11px] text-white backdrop-blur">
                      {fmt.time(p.file.duration)}
                    </span>
                    {p.status !== "ready" && (
                      <span
                        className={cn(
                          "absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          p.status === "error" ? "bg-danger text-white" : "bg-butter text-[#120d07]",
                        )}
                      >
                        {p.status === "error" ? <WarningCircle weight="fill" className="size-3" /> : <span className="size-1.5 animate-pulse rounded-full bg-current" />}
                        {p.status === "error" ? "Erro" : "Processando"}
                      </span>
                    )}
                  </div>
                  <div className="p-4">
                    <p className="truncate font-semibold">{p.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
                      <Scissors className="size-3.5 shrink-0" /> {p.clips.length} cortes · {approved} aprovados ·{" "}
                      {new Date(p.createdAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}
                    </p>
                  </div>
                </Link>
                <button
                  type="button"
                  aria-label="Excluir projeto"
                  onClick={() => {
                    if (confirm(`Excluir "${p.name}"? Os cortes deste projeto serão apagados do seu aparelho.`)) void deleteProject(p.id);
                  }}
                  className="btn btn-soft btn-icon btn-sm absolute right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
                >
                  <Trash className="size-4" />
                </button>
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </div>
  );
}
