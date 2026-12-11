"use client";

import { useHydrated } from "@/lib/useHydrated";
import Link from "next/link";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
  CaretDown,
  CheckCircle,
  Circle,
  Clock,
  Fire,
  Flask,
  Lightbulb,
  PlugsConnected,
  Plus,
  TrendDown,
  TrendUp,
  UploadSimple,
} from "@phosphor-icons/react";
import { Heatmap } from "@/components/charts/Heatmap";
import { useProjects } from "@/components/projects/useProjects";
import { LineChart } from "@/components/charts/LineChart";
import { RelBars } from "@/components/charts/RelBars";
import { Sparkline } from "@/components/charts/Sparkline";
import { toRelPosts, useSocialAnalytics, type LiveData } from "@/components/social/useSocial";
import { BrandLogo, brandOf, PLATFORM_NAMES } from "@/components/ui/BrandLogo";
import { CountUp } from "@/components/ui/CountUp";
import { PlatformIcon } from "@/components/ui/PlatformIcon";
import { bestSlot, heatmap, hookLab, HOUR_BLOCKS, summarize, WEEKDAYS, withRelative } from "@/lib/analytics";
import { demoDataset, HOOKS, PLATFORM_LIST, PLATFORMS } from "@/lib/social";
import { cn, fmt } from "@/lib/utils";

const PERIODS = [
  { days: 7, label: "7 dias" },
  { days: 30, label: "30 dias" },
  { days: 90, label: "90 dias" },
] as const;

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
};
const rise = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] as const } },
};

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Boa madrugada" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export function DashboardView({ firstName, demo }: { firstName: string; demo: boolean }) {
  // Demo data depends on the viewer's clock/timezone: render it on the client only.
  const ready = useHydrated();
  if (!ready) return <DashboardSkeleton />;
  return demo ? <DashboardInner firstName={firstName} /> : <LiveDashboard firstName={firstName} />;
}

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9" aria-busy="true">
      <div className="skeleton h-4 w-40 rounded-full" />
      <div className="skeleton mt-3 h-10 w-72 rounded-xl" />
      <div className="skeleton mt-8 h-20 rounded-[22px]" />
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-[132px] rounded-[22px]" />
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <div className="skeleton h-[380px] rounded-[22px]" />
        <div className="skeleton h-[380px] rounded-[22px]" />
      </div>
    </div>
  );
}

type LiveConn = { mode: string; followers?: number; title?: string; handle: string };

function DashboardInner({ firstName }: { firstName: string }) {
  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const [conns] = useState<Record<string, LiveConn>>(() => {
    try {
      return JSON.parse(localStorage.getItem("clipo-connections") ?? "{}");
    } catch {
      return {};
    }
  });
  const data = useMemo(() => demoDataset(120), []);
  const rel = useMemo(() => withRelative(data.posts), [data]);
  const s = useMemo(() => summarize(data, period), [data, period]);

  const periodPosts = useMemo(() => {
    const ids = new Set(s.posts.map((p) => p.id));
    return rel.filter((p) => ids.has(p.id));
  }, [rel, s.posts]);

  const lab = useMemo(() => hookLab(rel.slice(0, 80)), [rel]);
  const grid = useMemo(() => heatmap(rel.slice(0, 120)), [rel]);
  const best = bestSlot(grid);
  const top = [...periodPosts].sort((a, b) => b.rel - a.rel).slice(0, 6);
  const [now] = useState(() => Date.now());
  const viral = rel.filter((p) => now - new Date(p.postedAt).getTime() < 3 * 86_400_000 && p.rel > 1.8)[0];

  const win = data.daily.slice(-period - 1);
  const growth = PLATFORM_LIST.map((p) => ({
    key: p,
    label: PLATFORMS[p].label,
    color: PLATFORMS[p].color,
    values: win.map((d) => d.followers[p] - win[0].followers[p]),
  }));
  const dates = win.map((d) => d.date);

  const lastDay = data.daily[data.daily.length - 1];
  const firstDay = win[0];

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      {/* header */}
      <motion.header variants={rise} className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow mb-2">{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">
            {greeting()}, <span className="accent-serif text-accent">{firstName}</span>.
          </h1>
          <p className="mt-2 text-ink-3">
            Você ganhou <strong className="font-semibold text-ink">{fmt.int(s.followersGain)} seguidores</strong> nos últimos {period} dias.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex rounded-full border border-line-2 bg-surface p-1" role="tablist" aria-label="Período">
            {PERIODS.map((p) => (
              <button
                key={p.days}
                type="button"
                role="tab"
                aria-selected={period === p.days}
                onClick={() => setPeriod(p.days)}
                className={cn("relative h-9 rounded-full px-3.5 text-sm font-medium transition-colors", period === p.days ? "text-accent-ink" : "text-ink-3 hover:text-ink")}
              >
                {period === p.days && (
                  <motion.span layoutId="period-pill" className="absolute inset-0 rounded-full bg-accent" transition={{ type: "spring", stiffness: 500, damping: 36 }} />
                )}
                <span className="relative">{p.label}</span>
              </button>
            ))}
          </div>
          <Link href="/criar" className="btn btn-primary hidden sm:inline-flex">
            <Plus weight="bold" className="size-4" /> Novo projeto
          </Link>
        </div>
      </motion.header>

      {data.source === "demo" && (
        <motion.div variants={rise} className="mt-6 flex flex-col gap-3 rounded-2xl border border-butter/25 bg-butter-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink-2">
            <span className="font-semibold text-ink">Você está vendo dados de demonstração.</span> Conecte suas redes para trocar pelos seus números reais.
          </p>
          <Link href="/conexoes" className="btn btn-soft btn-sm shrink-0 self-start sm:self-auto">
            <PlugsConnected className="size-4" /> Conectar redes
          </Link>
        </motion.div>
      )}

      <motion.div variants={rise}>
        <Checklist />
      </motion.div>

      <RecentProjects />

      {/* KPI row */}
      <motion.section variants={stagger} className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" aria-label="Indicadores">
        <Kpi label="Seguidores" value={s.followers} delta={s.followersDelta} format={fmt.compact} series={s.followerSeries} hint={`+${fmt.compact(s.followersGain)} no período`} />
        <Kpi label="Visualizações" value={s.views} delta={s.viewsDelta} format={fmt.compact} series={s.viewsSeries} hint="soma dos cortes publicados" />
        <Kpi label="Engajamento" value={s.engagement} delta={s.engagementDelta} format={fmt.pct} series={s.engagementSeries} hint="curtidas, comentários, salvos e compart." />
        <Kpi label="Cortes publicados" value={s.postsCount} delta={s.postsDelta} format={fmt.int} series={s.postsPerDay} hint={`${(s.postsCount / period).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia`} />
      </motion.section>

      {/* growth + platforms */}
      <section className="mt-4 grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <motion.div variants={rise} className="card p-5 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.02em]">Seguidores ganhos por rede</h2>
              <p className="text-sm text-ink-3">Crescimento acumulado desde {new Date(`${firstDay.date}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}</p>
            </div>
          </div>
          <LineChart series={growth} dates={dates} ariaLabel="Seguidores ganhos por rede ao longo do período" format={(v) => `+${fmt.compact(v)}`} />
        </motion.div>

        <motion.div variants={rise} className="card flex flex-col p-5 sm:p-6">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Suas redes</h2>
          <p className="text-sm text-ink-3">Seguidores hoje e ganho no período</p>
          <ul className="mt-4 flex-1 divide-y divide-line">
            {PLATFORM_LIST.map((p) => {
              const acc = data.accounts.find((a) => a.platform === p)!;
              const live = conns[p]?.mode === "public" && conns[p]?.followers ? conns[p] : null;
              const gain = lastDay.followers[p] - firstDay.followers[p];
              const pct = gain / firstDay.followers[p];
              return (
                <li key={p} className="flex items-center gap-3 py-3">
                  <PlatformIcon platform={p} className="size-9 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {PLATFORMS[p].label}
                      {live ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-mint-soft px-1.5 py-px text-[10px] font-bold uppercase text-mint">
                          <span className="size-1.5 animate-pulse rounded-full bg-mint" /> ao vivo
                        </span>
                      ) : (
                        <span className="rounded-full bg-surface-3 px-1.5 py-px text-[10px] font-medium text-ink-3">demo</span>
                      )}
                    </p>
                    <p className="truncate text-xs text-ink-4">{live?.title ?? acc.handle}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular">{fmt.compact(live?.followers ?? lastDay.followers[p])}</p>
                    <p className={cn("text-xs font-medium tabular", gain >= 0 ? "text-mint" : "text-danger")}>
                      +{fmt.compact(gain)} · {fmt.pct(pct)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
          <Link href="/conexoes" className="btn btn-ghost btn-sm mt-3 self-start">
            Gerenciar conexões <ArrowRight className="size-4" />
          </Link>
        </motion.div>
      </section>

      {/* top clips + now */}
      <section className="mt-4 grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <motion.div variants={rise} className="card overflow-hidden">
          <div className="flex items-center justify-between p-5 pb-3 sm:p-6 sm:pb-3">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.02em]">Cortes que mais renderam</h2>
              <p className="text-sm text-ink-3">Comparados com a sua mediana na mesma rede</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-4">
                  <th className="px-5 py-2 font-medium sm:px-6">Corte</th>
                  <th className="px-3 py-2 font-medium">Gancho</th>
                  <th className="px-3 py-2 text-right font-medium">Views 7d</th>
                  <th className="px-3 py-2 text-right font-medium">Retenção</th>
                  <th className="px-5 py-2 text-right font-medium sm:px-6">vs. média</th>
                </tr>
              </thead>
              <tbody>
                {top.map((p) => (
                  <tr key={p.id} className="border-t border-line transition-colors hover:bg-surface-2/60">
                    <td className="px-5 py-3 sm:px-6">
                      <div className="flex items-center gap-3">
                        <span
                          className="relative grid h-12 w-[27px] shrink-0 place-items-end overflow-hidden rounded-md"
                          style={{ background: `linear-gradient(160deg, hsl(${p.hue} 45% 42%), hsl(${(p.hue + 40) % 360} 40% 18%))` }}
                        >
                          <span className="mb-1 h-1 w-4 rounded-full bg-butter/90" />
                        </span>
                        <div className="min-w-0">
                          <p className="max-w-[260px] truncate font-medium text-ink">{p.title}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-4">
                            <PlatformIcon platform={p.platform} className="size-4 rounded" />
                            {PLATFORMS[p.platform].label} · {fmt.time(p.durationSec)} ·{" "}
                            {new Date(p.postedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="chip">{HOOKS[p.hook].label}</span>
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular">{fmt.compact(p.views7d)}</td>
                    <td className="px-3 py-3 text-right tabular text-ink-2">{fmt.pct(p.avgWatchPct)}</td>
                    <td className="px-5 py-3 text-right sm:px-6">
                      <RelPill rel={p.rel} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </motion.div>

        <motion.div variants={rise} className="card flex flex-col p-5 sm:p-6">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Agora</h2>
          <p className="text-sm text-ink-3">O que merece sua atenção hoje</p>
          <ul className="mt-4 space-y-3">
            {viral && (
              <Signal
                icon={<Fire weight="fill" className="size-4" />}
                tone="accent"
                title={`"${viral.title}" está ${fmt.mult(viral.rel)} acima da média`}
                body="Aproveite o embalo: publique outro corte do mesmo vídeo nas próximas horas."
                cta={{ href: "/projetos", label: "Ver cortes" }}
              />
            )}
            <Signal
              icon={<Clock weight="fill" className="size-4" />}
              tone="butter"
              title={`Seu melhor horário: ${WEEKDAYS[best.wd]}, ${HOUR_BLOCKS[best.b].short}`}
              body={`Posts nesse horário renderam ${fmt.mult(best.rel)} a sua média.`}
              cta={{ href: "/agenda", label: "Agendar" }}
            />
            <Signal
              icon={<Lightbulb weight="fill" className="size-4" />}
              tone="mint"
              title={`Ganchos de "${HOOKS[lab[0].hook].label.toLowerCase()}" lideram`}
              body={`${fmt.mult(lab[0].rel)} a sua mediana em ${lab[0].n} vídeos. O Clipo vai priorizar esse tipo nos próximos cortes.`}
              cta={{ href: "/laboratorio", label: "Abrir laboratório" }}
            />
          </ul>
        </motion.div>
      </section>

      {/* hook lab + heatmap */}
      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <motion.div variants={rise} className="card p-5 sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
                <Flask weight="fill" className="size-5 text-accent" /> Laboratório de ganchos
              </h2>
              <p className="text-sm text-ink-3">Qual primeira frase prende mais — mediana vs. a sua média</p>
            </div>
            <Link href="/laboratorio" className="btn btn-soft btn-sm shrink-0">
              Detalhes <ArrowUpRight className="size-4" />
            </Link>
          </div>
          <RelBars
            rows={lab.map((h) => ({
              key: h.hook,
              label: HOOKS[h.hook].label,
              rel: h.rel,
              n: h.n,
              reliable: h.reliable,
              detail: `retenção ${fmt.pct(h.watch)}`,
            }))}
          />
        </motion.div>
        <motion.div variants={rise} className="card p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-lg font-semibold tracking-[-0.02em]">Quando postar</h2>
            <p className="text-sm text-ink-3">Performance por dia e horário, com base nos seus posts</p>
          </div>
          <Heatmap grid={grid} />
        </motion.div>
      </section>
    </motion.div>
  );
}

function Kpi({
  label,
  value,
  delta,
  format,
  series,
  hint,
}: {
  label: string;
  value: number;
  delta?: number | null;
  format: (n: number) => string;
  series: number[];
  hint: string;
}) {
  const up = (delta ?? 0) >= 0;
  return (
    <motion.div variants={rise} className="card card-hover relative overflow-hidden p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-3">{label}</p>
        {delta !== undefined && delta !== null && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular",
              up ? "bg-mint-soft text-mint" : "bg-danger-soft text-danger",
            )}
            title="vs. período anterior"
          >
            {up ? <TrendUp weight="bold" className="size-3" /> : <TrendDown weight="bold" className="size-3" />}
            {fmt.signedPct(delta)}
          </span>
        )}
      </div>
      <p className="mt-2 font-display text-[1.75rem] font-bold leading-none tracking-[-0.04em] sm:text-[2.1rem]">
        <CountUp value={value} format={format} />
      </p>
      <div className="mt-3 flex items-end justify-between gap-2">
        <p className="text-[11.5px] leading-tight text-ink-4">{hint}</p>
        <div className="hidden shrink-0 sm:block">
          {series.length > 1 && <Sparkline values={series} color={up ? "var(--mint)" : "var(--danger)"} width={96} height={32} />}
        </div>
      </div>
    </motion.div>
  );
}

function RelPill({ rel }: { rel: number }) {
  const tone = rel >= 1.5 ? "bg-accent text-accent-ink" : rel >= 1 ? "bg-mint-soft text-mint" : "bg-surface-3 text-ink-3";
  return <span className={cn("inline-flex min-w-[52px] justify-center rounded-full px-2 py-1 text-xs font-bold tabular", tone)}>{fmt.mult(rel)}</span>;
}

function Signal({
  icon,
  tone,
  title,
  body,
  cta,
}: {
  icon: React.ReactNode;
  tone: "accent" | "butter" | "mint";
  title: string;
  body: string;
  cta: { href: string; label: string };
}) {
  const toneCls = { accent: "bg-accent-soft text-accent", butter: "bg-butter-soft text-butter", mint: "bg-mint-soft text-mint" }[tone];
  return (
    <li className="rounded-2xl border border-line bg-surface-2/50 p-3.5">
      <div className="flex gap-3">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl", toneCls)}>{icon}</span>
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-snug text-ink">{title}</p>
          <p className="mt-1 text-[13px] leading-snug text-ink-3">{body}</p>
          <Link href={cta.href} className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-ink underline decoration-line-3 underline-offset-4 hover:decoration-accent">
            {cta.label} <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </div>
    </li>
  );
}

const STEPS = [
  { key: "connect", label: "Conecte suas redes", body: "Instagram, TikTok e YouTube em um clique.", href: "/conexoes", icon: PlugsConnected },
  { key: "upload", label: "Envie seu primeiro vídeo bruto", body: "O Clipo encontra os melhores ganchos sozinho.", href: "/criar", icon: UploadSimple },
  { key: "publish", label: "Publique e acompanhe", body: "Aprove, agende e veja o que viraliza.", href: "/agenda", icon: Fire },
];

function Checklist({ connected = false }: { connected?: boolean }) {
  const [open, setOpen] = useState(true);
  const { projects } = useProjects();
  const done = new Set<string>();
  if (connected) done.add("connect");
  if (projects?.length) done.add("upload");
  if (projects?.some((p) => p.clips.some((c) => c.status === "scheduled" || c.status === "exported" || c.status === "published"))) done.add("publish");
  const progress = done.size / STEPS.length;
  return (
    <div className="mt-6 overflow-hidden rounded-[22px] border border-line bg-[linear-gradient(120deg,var(--surface)_0%,var(--surface)_55%,color-mix(in_oklab,var(--accent)_10%,var(--surface))_100%)]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-4 p-4 text-left sm:p-5" aria-expanded={open}>
        <span className="relative grid size-11 shrink-0 place-items-center">
          <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90">
            <circle cx="22" cy="22" r="19" fill="none" stroke="var(--surface-3)" strokeWidth="4" />
            <circle cx="22" cy="22" r="19" fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${progress * 119.4} 119.4`} />
          </svg>
          <span className="font-mono text-[11px] font-semibold">
            {done.size}/{STEPS.length}
          </span>
        </span>
        <span className="flex-1">
          <span className="block font-semibold">Primeiros passos</span>
          <span className="block text-sm text-ink-3">Complete para tirar o máximo do Clipo</span>
        </span>
        <CaretDown className={cn("size-5 text-ink-3 transition-transform duration-300", open && "rotate-180")} />
      </button>
      <div className={cn("grid transition-[grid-template-rows] duration-500 ease-[var(--ease-spring)]", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">
          <ol className="grid gap-2 px-4 pb-4 sm:grid-cols-3 sm:px-5 sm:pb-5">
            {STEPS.map((step, i) => {
              const isDone = done.has(step.key);
              const Icon = step.icon;
              return (
                <li key={step.key}>
                  <Link
                    href={step.href}
                    className={cn(
                      "group flex h-full gap-3 rounded-2xl border p-3.5 transition-colors",
                      isDone ? "border-line bg-surface-2/40" : "border-line-2 bg-surface hover:border-accent/50",
                    )}
                  >
                    {isDone ? <CheckCircle weight="fill" className="mt-0.5 size-5 shrink-0 text-mint" /> : <Circle className="mt-0.5 size-5 shrink-0 text-ink-4" />}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm font-semibold", isDone && "text-ink-3 line-through decoration-line-3")}>
                        {i + 1}. {step.label}
                      </span>
                      <span className="mt-0.5 block text-[13px] text-ink-3">{step.body}</span>
                    </span>
                    <Icon className="size-5 shrink-0 text-ink-4 transition-colors group-hover:text-accent" />
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}

function RecentProjects() {
  const { projects } = useProjects();
  if (!projects?.length) return null;
  return (
    <motion.section variants={rise} className="mt-6">
      <div className="mb-3 flex items-end justify-between">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">Seus projetos recentes</h2>
        <Link href="/projetos" className="text-sm font-medium text-ink-3 hover:text-ink">
          Ver todos
        </Link>
      </div>
      <ul className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {projects.slice(0, 6).map((p) => {
          const best = [...p.clips].sort((a, b) => b.score - a.score)[0];
          return (
            <li key={p.id} className="w-[260px] shrink-0">
              <Link href={`/projetos/${p.id}`} className="card card-hover flex items-center gap-3 p-3">
                {p.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumb} alt="" className="h-14 w-24 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="h-14 w-24 shrink-0 rounded-xl bg-surface-2" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p.name}</span>
                  <span className="block text-xs text-ink-3">
                    {p.clips.length} cortes{best ? ` · melhor nota ${best.score}` : ""}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}

// ---------------------------------------------------------------- live (members)

function LiveDashboard({ firstName }: { firstName: string }) {
  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const state = useSocialAnalytics(period);
  const data = state.status === "ready" ? state.data : null;
  const connected = (data?.accounts.length ?? 0) > 0;
  // accounts connected through the official integrations (YouTube, Instagram, Facebook...) do not read
  // metrics yet: only the aggregator ones do. Say so instead of showing zeros as if they were real.
  const official = (data?.accounts ?? []).filter((a) => (a as { provider?: string }).provider === "official").length;

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <motion.header variants={rise} className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow mb-2">{new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">
            {greeting()}, <span className="accent-serif text-accent">{firstName}</span>.
          </h1>
          <p className="mt-2 text-ink-3">
            {data && connected ? (
              <>
                Você ganhou <strong className="font-semibold text-ink">{fmt.int(data.dashboard.followers?.gained ?? 0)} seguidores</strong> nos últimos {period} dias.
              </>
            ) : (
              "Seus números reais aparecem aqui assim que você conectar as redes."
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex rounded-full border border-line-2 bg-surface p-1" role="tablist" aria-label="Período">
            {PERIODS.map((p) => (
              <button
                key={p.days}
                type="button"
                role="tab"
                aria-selected={period === p.days}
                onClick={() => setPeriod(p.days)}
                className={cn("relative h-9 rounded-full px-3.5 text-sm font-medium transition-colors", period === p.days ? "text-accent-ink" : "text-ink-3 hover:text-ink")}
              >
                {period === p.days && <motion.span layoutId="period-pill" className="absolute inset-0 rounded-full bg-accent" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                <span className="relative">{p.label}</span>
              </button>
            ))}
          </div>
          <Link href="/criar" className="btn btn-primary hidden sm:inline-flex">
            <Plus weight="bold" className="size-4" /> Novo projeto
          </Link>
        </div>
      </motion.header>

      <motion.div variants={rise}>
        <Checklist connected={connected} />
      </motion.div>
      <RecentProjects />
      <ClipoStats />

      {state.status === "loading" && (
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton h-[132px] rounded-[22px]" />
          ))}
        </div>
      )}
      {state.status === "error" && (
        <motion.div variants={rise} className="mt-6 rounded-2xl border border-line bg-surface-2 p-4 text-sm text-ink-2">
          {state.code === "not_configured" ? "A conexão com as redes ainda não foi ativada neste Clipo." : state.error}
        </motion.div>
      )}
      {data && !connected && (
        <motion.div variants={rise} className="mt-6 flex flex-col items-start gap-4 rounded-[22px] border border-line bg-surface p-5 sm:flex-row sm:items-center sm:p-6">
          <div className="flex -space-x-2">
            {(["tiktok", "instagram", "youtube"] as const).map((b) => (
              <BrandLogo key={b} brand={b} size={40} className="rounded-xl ring-2 ring-surface" />
            ))}
          </div>
          <div className="flex-1">
            <p className="font-semibold">Conecte suas redes para ver seguidores, views e o que funciona</p>
            <p className="text-sm text-ink-3">Login oficial de cada rede — o Clipo passa a publicar, agendar e medir cada corte.</p>
          </div>
          <Link href="/conexoes" className="btn btn-primary">
            <PlugsConnected className="size-4" /> Conectar redes
          </Link>
        </motion.div>
      )}
      {data && official > 0 && (
        <motion.div variants={rise} className="mt-6 rounded-2xl border border-line bg-surface-2 p-4 text-sm text-ink-2" data-testid="official-metrics-note">
          <span className="font-semibold">Beta:</span>{" "}
          {official === data.accounts.length
            ? "suas contas foram conectadas pela integração oficial, que ainda não traz métricas para o painel. A publicação e o agendamento funcionam normalmente; os números aparecem aqui quando a leitura de métricas for liberada."
            : `${official} ${official === 1 ? "conta conectada" : "contas conectadas"} pela integração oficial ainda não ${official === 1 ? "traz" : "trazem"} métricas: os números abaixo são só das demais contas.`}
        </motion.div>
      )}
      {data && connected && <LiveBody data={data} period={period} />}
    </motion.div>
  );
}

function LiveBody({ data, period }: { data: LiveData; period: number }) {
  const [metric, setMetric] = useState<"views" | "followers">("views");
  const d = data.dashboard;
  const daily = d.daily ?? [];
  const dates = daily.map((x) => x.date);
  const followersCum: number[] = [];
  for (const x of daily) followersCum.push((followersCum[followersCum.length - 1] ?? 0) + (x.followersGained ?? 0));
  const viewsSeries = daily.map((x) => x.views ?? 0);
  const rel = useMemo(() => toRelPosts(data.posts), [data.posts]);
  const withHook = useMemo(() => toRelPosts(data.posts, true), [data.posts]);
  const [now] = useState(() => Date.now());
  const cutoff = now - period * 86_400_000;
  const inPeriod = data.posts.filter((p) => p.publishedAt && new Date(p.publishedAt).getTime() >= cutoff);
  const perDay = dates.map((date) => inPeriod.filter((p) => p.publishedAt?.slice(0, 10) === date).length);
  const lab = hookLab(withHook);
  const grid = heatmap(rel);
  const best = bestSlot(grid);
  const top = [...data.posts].sort((a, b) => b.views - a.views).slice(0, 6);
  const relById = new Map(rel.map((p) => [p.id, p.rel]));
  const current = d.followers?.current ?? data.accounts.reduce((s, a) => s + (a.followers ?? 0), 0);
  const gained = d.followers?.gained ?? 0;
  const er = d.totals?.engagementRate ?? 0;

  return (
    <>
      <motion.section variants={stagger} className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" aria-label="Indicadores">
        <Kpi label="Seguidores" value={current} delta={current - gained > 0 ? gained / (current - gained) : null} format={fmt.compact} series={followersCum} hint={`${gained >= 0 ? "+" : ""}${fmt.compact(gained)} no período`} />
        <Kpi label="Visualizações" value={d.totals?.views ?? 0} format={fmt.compact} series={viewsSeries} hint={`${fmt.compact(d.totals?.impressions ?? 0)} impressões`} />
        <Kpi label="Engajamento" value={er > 1 ? er / 100 : er} format={fmt.pct} series={daily.map((x) => x.engagement ?? 0)} hint={`${fmt.compact((d.totals?.likes ?? 0) + (d.totals?.comments ?? 0) + (d.totals?.shares ?? 0) + (d.totals?.saves ?? 0))} interações`} />
        <Kpi label="Posts no período" value={inPeriod.length} format={fmt.int} series={perDay} hint={`${(inPeriod.length / period).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia`} />
      </motion.section>

      <section className="mt-4 grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <motion.div variants={rise} className="card p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.02em]">{metric === "views" ? "Visualizações por dia" : "Seguidores ganhos (acumulado)"}</h2>
              <p className="text-sm text-ink-3">Todas as redes conectadas · dados das próprias redes</p>
            </div>
            <div className="flex gap-1 rounded-xl bg-surface-2 p-1 text-xs font-semibold">
              {(["views", "followers"] as const).map((m) => (
                <button key={m} type="button" onClick={() => setMetric(m)} className={cn("rounded-lg px-2.5 py-1", metric === m ? "bg-surface text-ink shadow-sm ring-1 ring-line-2" : "text-ink-3")}>
                  {m === "views" ? "Views" : "Seguidores"}
                </button>
              ))}
            </div>
          </div>
          {dates.length > 1 ? (
            <LineChart
              series={[{ key: metric, label: metric === "views" ? "Views" : "Seguidores", color: "var(--series-1)", values: metric === "views" ? viewsSeries : followersCum }]}
              dates={dates}
              ariaLabel={metric === "views" ? "Visualizações por dia" : "Seguidores ganhos no período"}
              format={(v) => (metric === "followers" ? `+${fmt.compact(v)}` : fmt.compact(v))}
            />
          ) : (
            <p className="py-16 text-center text-sm text-ink-3">As redes ainda estão enviando o histórico — volta em algumas horas.</p>
          )}
        </motion.div>

        <motion.div variants={rise} className="card flex flex-col p-5 sm:p-6">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Suas redes</h2>
          <p className="text-sm text-ink-3">Contas conectadas agora</p>
          <ul className="mt-4 flex-1 divide-y divide-line">
            {data.accounts.map((a) => {
              const by = d.followers?.byAccount?.find((x) => x.accountId === a.id);
              const followers = by?.current ?? a.followers;
              return (
                <li key={a.id} className="flex items-center gap-3 py-3">
                  <BrandLogo brand={brandOf(a.platform)} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {PLATFORM_NAMES[a.platform] ?? a.platform}
                      <span className="inline-flex items-center gap-1 rounded-full bg-mint-soft px-1.5 py-px text-[10px] font-bold uppercase text-mint">
                        <span className="size-1.5 animate-pulse rounded-full bg-mint" /> ao vivo
                      </span>
                    </p>
                    <p className="truncate text-xs text-ink-4">{a.username ? `@${a.username.replace(/^@/, "")}` : a.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular">{followers !== null && followers !== undefined ? fmt.compact(followers) : "—"}</p>
                    {by?.gained !== undefined && <p className={cn("text-xs font-medium tabular", by.gained >= 0 ? "text-mint" : "text-danger")}>{`${by.gained >= 0 ? "+" : ""}${fmt.compact(by.gained)}`}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          <Link href="/conexoes" className="btn btn-ghost btn-sm mt-3 self-start">
            Gerenciar conexões <ArrowRight className="size-4" />
          </Link>
        </motion.div>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-[1.65fr_1fr]">
        <motion.div variants={rise} className="card overflow-hidden">
          <div className="p-5 pb-3 sm:p-6 sm:pb-3">
            <h2 className="text-lg font-semibold tracking-[-0.02em]">Posts que mais renderam</h2>
            <p className="text-sm text-ink-3">Views comparadas com a sua mediana na mesma rede</p>
          </div>
          {top.length === 0 ? (
            <p className="px-6 pb-8 text-sm text-ink-3">Nenhum post com métricas ainda. Publique um corte pela tela de exportação ou pela agenda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink-4">
                    <th className="px-5 py-2 font-medium sm:px-6">Post</th>
                    <th className="px-3 py-2 font-medium">Gancho</th>
                    <th className="px-3 py-2 text-right font-medium">Views</th>
                    <th className="px-3 py-2 text-right font-medium">Engajamento</th>
                    <th className="px-5 py-2 text-right font-medium sm:px-6">vs. mediana</th>
                  </tr>
                </thead>
                <tbody>
                  {top.map((p) => {
                    const eng = p.views ? (p.likes + p.comments + p.shares + p.saves) / p.views : 0;
                    const r = relById.get(p.id);
                    return (
                      <tr key={p.id} className="border-t border-line transition-colors hover:bg-surface-2/60">
                        <td className="px-5 py-3 sm:px-6">
                          <div className="flex items-center gap-3">
                            <BrandLogo brand={brandOf(p.platform)} size={28} />
                            <div className="min-w-0">
                              <p className="max-w-[280px] truncate font-medium text-ink">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="hover:underline">{p.title || "Post"}</a> : p.title || "Post"}</p>
                              <p className="mt-0.5 text-xs text-ink-4">{p.publishedAt ? new Date(p.publishedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) : "—"}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">{p.hook && p.hook in HOOKS ? <span className="chip">{HOOKS[p.hook as keyof typeof HOOKS].label}</span> : <span className="text-xs text-ink-4">—</span>}</td>
                        <td className="px-3 py-3 text-right font-medium tabular">{fmt.compact(p.views)}</td>
                        <td className="px-3 py-3 text-right tabular text-ink-2">{fmt.pct(eng)}</td>
                        <td className="px-5 py-3 text-right sm:px-6">{r !== undefined ? <RelPill rel={r} /> : <span className="text-xs text-ink-4">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </motion.div>

        <motion.div variants={rise} className="card flex flex-col p-5 sm:p-6">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Agora</h2>
          <p className="text-sm text-ink-3">Tirado dos seus próprios posts</p>
          <ul className="mt-4 space-y-3">
            {best.rel > 0 ? (
              <Signal icon={<Clock weight="fill" className="size-4" />} tone="butter" title={`Seu melhor horário: ${WEEKDAYS[best.wd]}, ${HOUR_BLOCKS[best.b].short}`} body={`Posts nesse horário renderam ${fmt.mult(best.rel)} a sua mediana.`} cta={{ href: "/agenda", label: "Agendar" }} />
            ) : (
              <Signal icon={<Clock weight="fill" className="size-4" />} tone="butter" title="Horário ideal: ainda aprendendo" body="Com 2 posts ou mais no mesmo horário, o Clipo aponta quando você rende mais." cta={{ href: "/agenda", label: "Abrir agenda" }} />
            )}
            {lab[0]?.reliable ? (
              <Signal icon={<Lightbulb weight="fill" className="size-4" />} tone="mint" title={`Ganchos de "${HOOKS[lab[0].hook].label.toLowerCase()}" lideram`} body={`${fmt.mult(lab[0].rel)} a sua mediana em ${lab[0].n} posts.`} cta={{ href: "/laboratorio", label: "Abrir laboratório" }} />
            ) : (
              <Signal icon={<Flask weight="fill" className="size-4" />} tone="mint" title="Laboratório de ganchos" body="Publique cortes pelo Clipo: ele guarda o tipo de gancho de cada post e compara qual prende mais." cta={{ href: "/laboratorio", label: "Ver laboratório" }} />
            )}
          </ul>
        </motion.div>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <motion.div variants={rise} className="card p-5 sm:p-6">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
            <Flask weight="fill" className="size-5 text-accent" /> Laboratório de ganchos
          </h2>
          <p className="mb-4 text-sm text-ink-3">Mediana de views por tipo de gancho vs. a sua mediana · só posts publicados pelo Clipo</p>
          {withHook.length ? (
            <RelBars rows={lab.filter((h) => h.n > 0).map((h) => ({ key: h.hook, label: HOOKS[h.hook].label, rel: h.rel, n: h.n, reliable: h.reliable, detail: `${h.n} posts` }))} />
          ) : (
            <p className="py-8 text-center text-sm text-ink-3">Nenhum post publicado pelo Clipo ainda.</p>
          )}
        </motion.div>
        <motion.div variants={rise} className="card p-5 sm:p-6">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">Quando postar</h2>
          <p className="mb-4 text-sm text-ink-3">Desempenho por dia e horário dos seus posts</p>
          <Heatmap grid={grid} />
        </motion.div>
      </section>
    </>
  );
}

/** What the member did inside Clipo — always real. */
function ClipoStats() {
  const { projects } = useProjects();
  if (!projects?.length) return null;
  const clips = projects.flatMap((p) => p.clips);
  const minutes = projects.reduce((s, p) => s + p.file.duration, 0) / 60;
  const stats = [
    { label: "Vídeos enviados", value: projects.length, f: fmt.int },
    { label: "Cortes gerados", value: clips.length, f: fmt.int },
    { label: "Exportados ou publicados", value: clips.filter((c) => ["exported", "scheduled", "published"].includes(c.status)).length, f: fmt.int },
    { label: "Minutos de vídeo bruto", value: Math.round(minutes), f: fmt.int },
  ];
  return (
    <motion.section variants={rise} className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Seu uso do Clipo">
      {stats.map((x) => (
        <div key={x.label} className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-xs text-ink-3">{x.label}</p>
          <p className="mt-1 font-display text-2xl font-bold tracking-[-0.04em]">
            <CountUp value={x.value} format={x.f} />
          </p>
        </div>
      ))}
    </motion.section>
  );
}
