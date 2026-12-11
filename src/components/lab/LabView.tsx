"use client";

import { useHydrated } from "@/lib/useHydrated";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Brain, CheckCircle, Flask, Lightbulb, Plus, Sparkle, Trophy } from "@phosphor-icons/react";
import { Heatmap } from "@/components/charts/Heatmap";
import { RelBars } from "@/components/charts/RelBars";
import { toRelPosts, useSocialAnalytics } from "@/components/social/useSocial";
import { PlatformIcon } from "@/components/ui/PlatformIcon";
import { styleById } from "@/engine/captions";
import { useToast } from "@/components/ui/Toast";
import { bucketLab, heatmap, hookLab, median, withRelative, type RelPost } from "@/lib/analytics";
import { demoDataset, HOOKS, PLATFORM_LIST, PLATFORMS, type Platform } from "@/lib/social";
import { cn, fmt } from "@/lib/utils";

const DURATION_LABELS = { a: "Até 30 s", b: "30–45 s", c: "45–60 s", d: "Mais de 1 min" } as const;
const STYLE_LABELS = { "Marca-texto": "Marca-texto", Impacto: "Impacto", Neon: "Neon", Clássico: "Clássico", Pop: "Pop" } as const;

const TESTS = [
  {
    id: "t1",
    clip: "O erro que te deixa sempre sem dinheiro",
    platform: "instagram" as Platform,
    a: { hook: "O erro que te deixa sempre sem dinheiro", views: 48200, watch: 0.61 },
    b: { hook: "Você comete esse erro todo mês?", views: 91300, watch: 0.68 },
    status: "done" as const,
  },
  {
    id: "t2",
    clip: "3 apps que mudaram minha rotina",
    platform: "tiktok" as Platform,
    a: { hook: "3 apps que mudaram minha rotina", views: 120400, watch: 0.55 },
    b: { hook: "Pare de usar o app do banco para isso", views: 98100, watch: 0.52 },
    status: "done" as const,
  },
  {
    id: "t3",
    clip: "Ninguém te conta isso sobre o 13º",
    platform: "instagram" as Platform,
    a: { hook: "Ninguém te conta isso sobre o 13º", views: 8100, watch: 0.58 },
    b: { hook: "Seu 13º pode render o dobro (sério)", views: 11600, watch: 0.63 },
    status: "running" as const,
  },
];

export function LabView({ demo }: { demo: boolean }) {
  const ready = useHydrated();
  if (!ready)
    return (
      <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
        <div className="skeleton h-12 w-80 rounded-xl" />
        <div className="mt-8 grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton h-40 rounded-[22px]" />
          ))}
        </div>
      </div>
    );
  return demo ? <LabInner /> : <LiveLab />;
}

function LiveLab() {
  const state = useSocialAnalytics(90);
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const all = useMemo(() => (state.status === "ready" ? toRelPosts(state.data.posts, true) : []), [state]);
  const posts = all.filter((p) => platform === "all" || p.platform === platform);
  const hooks = hookLab(posts).filter((h) => h.n > 0);
  const durations = bucketLab(posts.filter((p) => p.durationSec > 0), (p) => (p.durationSec < 30 ? "a" : p.durationSec < 45 ? "b" : p.durationSec < 60 ? "c" : "d"), DURATION_LABELS);
  const styleIds = [...new Set(posts.map((p) => p.captionStyle).filter(Boolean))];
  const styles = bucketLab(
    posts.filter((p) => p.captionStyle),
    (p) => p.captionStyle,
    Object.fromEntries(styleIds.map((id) => [id, styleById(id).name])) as Record<string, string>,
  ).sort((a, b) => b.rel - a.rel);
  const grid = heatmap(posts);
  const reliable = hooks.filter((h) => h.reliable);
  const best = reliable[0];
  const worst = reliable.length > 1 ? reliable[reliable.length - 1] : null;
  const bestDur = [...durations].filter((d) => d.n >= 3).sort((a, b) => b.rel - a.rel)[0];
  const connected = state.status === "ready" && state.data.accounts.length > 0;

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="eyebrow mb-2 flex items-center gap-2">
            <Flask weight="fill" className="size-3.5 text-accent" /> Laboratório de ganchos
          </p>
          <h1 className="text-[2rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[2.6rem]">
            O que faz <span className="accent-serif text-accent">os seus</span> vídeos explodirem
          </h1>
          <p className="mt-3 text-ink-3">
            Cada post publicado pelo Clipo guarda o tipo de gancho, a duração e o estilo de legenda. Aqui eles são comparados com a sua própria mediana na mesma rede — com os números reais das redes.
          </p>
          <p className="mt-3 text-xs text-ink-4">
            <span className="font-semibold text-mint">Métricas reais</span> vêm das redes. Barras com menos de 3 posts são indicativas, não conclusões. A nota dos cortes é uma estimativa do Clipo e não entra aqui.
          </p>
          <p className="mt-2 rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs text-ink-3" data-testid="lab-beta-note">
            <span className="font-semibold text-ink-2">Beta:</span> as publicações feitas pelas integrações oficiais (YouTube, Instagram e Facebook) ainda não trazem métricas para o Laboratório. A leitura dessas métricas está em desenvolvimento; até lá, os gráficos aparecem só para contas com métricas disponíveis.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["all", ...PLATFORM_LIST] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPlatform(p)}
              className={cn("flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors", platform === p ? "border-transparent bg-ink text-bg" : "border-line-2 text-ink-2 hover:text-ink")}
            >
              {p !== "all" && <PlatformIcon platform={p} tinted={platform !== p} className="size-5 rounded-md" />}
              {p === "all" ? "Todas as redes" : PLATFORMS[p].label}
            </button>
          ))}
        </div>
      </header>

      {state.status === "loading" && <div className="skeleton mt-8 h-48 rounded-[22px]" />}
      {state.status === "error" && <p className="mt-8 rounded-2xl border border-line bg-surface-2 p-4 text-sm text-ink-2">{state.error}</p>}
      {state.status === "ready" && posts.length === 0 && (
        <section className="card mt-8 p-6 text-center">
          <Flask weight="fill" className="mx-auto size-8 text-accent" />
          <p className="mt-3 text-lg font-semibold">{connected ? "Ainda não há posts publicados pelo Clipo" : "Conecte suas redes para começar"}</p>
          <p className="mx-auto mt-1 max-w-lg text-sm text-ink-3">
            {connected
              ? "Exporte um corte e publique ou agende por lá. Depois de 3 posts de um mesmo tipo de gancho, o laboratório já mostra qual prende mais o seu público."
              : "Com as redes conectadas, cada corte publicado vira um experimento: gancho, duração, legenda e horário."}
          </p>
          <a href={connected ? "/projetos" : "/conexoes"} className="btn btn-primary mt-4">
            {connected ? "Ver meus cortes" : "Conectar redes"}
          </a>
        </section>
      )}

      {posts.length > 0 && (
        <>
          <section className="mt-8 grid gap-4 md:grid-cols-3">
            <Finding
              icon={<Trophy weight="fill" className="size-5" />}
              tone="accent"
              title={best ? `Ganchos de ${HOOKS[best.hook].label.toLowerCase()} vencem` : "Gancho campeão: ainda aprendendo"}
              body={best ? `${fmt.mult(best.rel)} a sua mediana em ${best.n} posts.` : `Precisa de pelo menos 3 posts do mesmo tipo. Você tem ${posts.length} ${posts.length === 1 ? "post" : "posts"} com gancho registrado.`}
            />
            <Finding
              icon={<Lightbulb weight="fill" className="size-5" />}
              tone="butter"
              title={bestDur ? `${bestDur.label} é a sua duração ideal` : "Duração ideal: ainda aprendendo"}
              body={bestDur ? `Cortes nessa faixa renderam ${fmt.mult(bestDur.rel)} a sua mediana.` : "Publique cortes de tamanhos diferentes para comparar."}
            />
            <Finding
              icon={<CheckCircle weight="fill" className="size-5" />}
              tone="mint"
              title={worst ? `${HOOKS[worst.hook].label} rende menos` : `${posts.length} ${posts.length === 1 ? "post analisado" : "posts analisados"}`}
              body={worst ? `Ficou em ${fmt.mult(worst.rel)} a sua mediana. Teste abrir com outro tipo de frase.` : "Os números vêm direto das redes conectadas e atualizam sozinhos."}
            />
          </section>
          <section className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title="Por tipo de gancho" sub="Primeira frase do corte">
              <RelBars rows={hooks.map((h) => ({ key: h.hook, label: HOOKS[h.hook].label, rel: h.rel, n: h.n, reliable: h.reliable, detail: `${h.n} posts` }))} />
            </Card>
            <Card title="Por duração" sub="Qual tamanho de corte segura mais">
              {durations.length ? <RelBars rows={durations.map((d) => ({ key: d.key, label: d.label, rel: d.rel, n: d.n, reliable: d.n >= 3 }))} /> : <p className="text-sm text-ink-3">Sem dados de duração ainda.</p>}
            </Card>
            <Card title="Por estilo de legenda" sub="O visual também conta">
              {styles.length ? <RelBars rows={styles.map((d) => ({ key: d.key, label: d.label, rel: d.rel, n: d.n, reliable: d.n >= 3 }))} /> : <p className="text-sm text-ink-3">Sem dados de estilo ainda.</p>}
            </Card>
            <Card title="Por dia e horário" sub="Quando seu público está mais ligado">
              <Heatmap grid={grid} />
            </Card>
          </section>
        </>
      )}

      <section className="card mt-4 p-5 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
          <Sparkle weight="fill" className="size-5 text-butter" /> Como ler estes números
        </h2>
        <ul className="mt-4 grid gap-3 text-sm text-ink-2 md:grid-cols-3">
          <li>
            <strong className="text-ink">1,0x = a sua mediana.</strong> 2,0x significa que o post teve o dobro de views da mediana dos seus últimos 30 posts naquela rede.
          </li>
          <li>
            <strong className="text-ink">Amostra mínima.</strong> Barras listradas têm menos de 3 posts — ainda é palpite, não conclusão.
          </li>
          <li>
            <strong className="text-ink">Teste de verdade.</strong> Publique o mesmo corte com ganchos diferentes (em dias parecidos) para comparar só a primeira frase.
          </li>
        </ul>
      </section>
    </div>
  );
}

function LabInner() {
  const toast = useToast();
  const [platform, setPlatform] = useState<Platform | "all">("all");
  const data = useMemo(() => demoDataset(120), []);
  const all = useMemo(() => withRelative(data.posts), [data]);
  const posts: RelPost[] = useMemo(() => all.filter((p) => platform === "all" || p.platform === platform).slice(0, 90), [all, platform]);

  const hooks = hookLab(posts);
  const durations = bucketLab(posts, (p) => (p.durationSec < 30 ? "a" : p.durationSec < 45 ? "b" : p.durationSec < 60 ? "c" : "d"), DURATION_LABELS);
  const styles = bucketLab(posts, (p) => p.captionStyle as keyof typeof STYLE_LABELS, STYLE_LABELS).sort((a, b) => b.rel - a.rel);
  const grid = heatmap(posts);
  const best = hooks[0];
  const worst = hooks[hooks.length - 1];
  const bestDur = [...durations].sort((a, b) => b.rel - a.rel)[0];
  const watchMed = median(posts.map((p) => p.avgWatchPct));

  const weights = hooks.map((h) => ({ hook: h.hook, delta: Math.round((h.rel - 1) * 60) }));

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="eyebrow mb-2 flex items-center gap-2">
            <Flask weight="fill" className="size-3.5 text-accent" /> Laboratório de ganchos
          </p>
          <h1 className="text-[2rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[2.6rem]">
            O que faz <span className="accent-serif text-accent">os seus</span> vídeos explodirem
          </h1>
          <p className="mt-3 text-ink-3">
            Cada corte é comparado com a sua própria mediana na mesma rede — assim um dia bom ou um tema quente não engana a conclusão.
          </p>
          <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-butter/60 bg-butter/10 px-3 py-1 text-xs font-semibold text-ink-2">
            Dados de exemplo (simulados) — esta é a conta de demonstração. Nenhum número aqui é real.
          </p>
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {(["all", ...PLATFORM_LIST] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPlatform(p)}
              className={cn("flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors", platform === p ? "border-transparent bg-ink text-bg" : "border-line-2 text-ink-2 hover:text-ink")}
            >
              {p !== "all" && <PlatformIcon platform={p} tinted={platform !== p} className="size-5 rounded-md" />}
              {p === "all" ? "Todas as redes" : PLATFORMS[p].label}
            </button>
          ))}
        </div>
      </header>

      {/* findings */}
      <section className="mt-8 grid gap-4 md:grid-cols-3">
        <Finding
          icon={<Trophy weight="fill" className="size-5" />}
          tone="accent"
          title={`Ganchos de ${HOOKS[best.hook].label.toLowerCase()} vencem`}
          body={`${fmt.mult(best.rel)} a sua mediana em ${best.n} vídeos. Exemplo: “${HOOKS[best.hook].example}”`}
        />
        <Finding
          icon={<Lightbulb weight="fill" className="size-5" />}
          tone="butter"
          title={`${bestDur?.label ?? "—"} é a duração ideal`}
          body={`Cortes nessa faixa renderam ${fmt.mult(bestDur?.rel ?? 1)}. Retenção mediana geral: ${fmt.pct(watchMed)}.`}
        />
        <Finding
          icon={<CheckCircle weight="fill" className="size-5" />}
          tone="mint"
          title={`Evite começar com ${HOOKS[worst.hook].label.toLowerCase()}`}
          body={`Esse tipo ficou em ${fmt.mult(worst.rel)}. Coloque a história depois de uma pergunta forte.`}
        />
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Por tipo de gancho" sub="Primeira frase do corte">
          <RelBars rows={hooks.map((h) => ({ key: h.hook, label: HOOKS[h.hook].label, rel: h.rel, n: h.n, reliable: h.reliable, detail: `retenção ${fmt.pct(h.watch)}` }))} />
        </Card>
        <Card title="Por duração" sub="Qual tamanho de corte segura mais">
          <RelBars rows={durations.map((d) => ({ key: d.key, label: d.label, rel: d.rel, n: d.n, reliable: d.n >= 3 }))} />
        </Card>
        <Card title="Por estilo de legenda" sub="O visual também conta">
          <RelBars rows={styles.map((d) => ({ key: d.key, label: d.label, rel: d.rel, n: d.n, reliable: d.n >= 3 }))} />
        </Card>
        <Card title="Por dia e horário" sub="Quando seu público está mais ligado">
          <Heatmap grid={grid} />
        </Card>
      </section>

      {/* A/B tests */}
      <section className="card mt-4 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.02em]">Testes A/B de gancho</h2>
            <p className="max-w-2xl text-sm text-ink-3">
              O mesmo corte com dois ganchos diferentes. No Instagram, publicamos como <strong className="text-ink-2">Reels de teste</strong> — eles aparecem primeiro só para quem não te segue, e o vencedor vai para o seu perfil.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm shrink-0"
            onClick={() => toast({ title: "Escolha um corte aprovado", body: "Abra um projeto, edite o gancho e use 'Variações para testar'.", tone: "info" })}
          >
            <Plus weight="bold" className="size-4" /> Novo teste
          </button>
        </div>
        <ul className="mt-5 grid gap-3 lg:grid-cols-3">
          {TESTS.map((t) => {
            const winner = t.b.views > t.a.views ? "b" : "a";
            const lift = Math.max(t.a.views, t.b.views) / Math.min(t.a.views, t.b.views) - 1;
            return (
              <li key={t.id} className="rounded-2xl border border-line bg-surface-2/40 p-4">
                <div className="flex items-center justify-between">
                  <PlatformIcon platform={t.platform} className="size-7" />
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", t.status === "done" ? "bg-mint-soft text-mint" : "bg-butter-soft text-butter")}>
                    {t.status === "done" ? "concluído" : "rodando · 18h"}
                  </span>
                </div>
                {(["a", "b"] as const).map((v) => {
                  const variant = t[v];
                  const share = variant.views / (t.a.views + t.b.views);
                  const win = t.status === "done" && winner === v;
                  return (
                    <div key={v} className={cn("mt-3 rounded-xl p-3", win ? "bg-accent-soft ring-1 ring-accent/40" : "bg-surface")}>
                      <p className="flex items-center gap-2 text-[13px] font-semibold">
                        <span className="grid size-5 place-items-center rounded-md bg-ink text-[10px] font-bold uppercase text-bg">{v}</span>
                        <span className="truncate">{variant.hook}</span>
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <motion.div initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} className={cn("h-full rounded-full", win ? "bg-accent" : "bg-ink-4")} />
                      </div>
                      <p className="mt-1.5 flex justify-between text-xs text-ink-3">
                        <span>{fmt.compact(variant.views)} views</span>
                        <span>retenção {fmt.pct(variant.watch)}</span>
                      </p>
                    </div>
                  );
                })}
                {t.status === "done" && (
                  <p className="mt-3 text-xs text-ink-2">
                    Variante <strong className="uppercase">{winner}</strong> venceu com +{fmt.pct(lift)} de views.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* personal algorithm */}
      <section className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <div className="card relative overflow-hidden p-5 sm:p-6">
          <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-[radial-gradient(circle,var(--lilac-soft),transparent_70%)]" />
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
            <Brain weight="fill" className="size-5 text-lilac" /> Seu algoritmo pessoal
          </h2>
          <p className="mt-1 text-sm text-ink-3">
            O Clipo aprende com cada resultado. Os próximos cortes sugeridos já levam em conta o que funciona para <em>você</em>, não para a média da internet.
          </p>
          <ul className="mt-5 space-y-2.5">
            {weights.map((w) => (
              <li key={w.hook} className="flex items-center gap-3 text-sm">
                <span className="w-40 shrink-0 truncate text-ink-2">{HOOKS[w.hook].label}</span>
                <div className="relative h-2 flex-1 rounded-full bg-surface-3">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-line-3" />
                  <motion.span
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(50, Math.abs(w.delta) / 2)}%` }}
                    transition={{ duration: 0.8 }}
                    className={cn("absolute inset-y-0 rounded-full", w.delta >= 0 ? "left-1/2 bg-mint" : "right-1/2 bg-danger")}
                  />
                </div>
                <span className={cn("w-12 text-right font-mono text-xs", w.delta >= 0 ? "text-mint" : "text-danger")}>
                  {w.delta >= 0 ? "+" : ""}
                  {w.delta}%
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-[-0.02em]">
            <Sparkle weight="fill" className="size-5 text-butter" /> Como ler estes números
          </h2>
          <ul className="mt-4 space-y-3 text-sm text-ink-2">
            <li>
              <strong className="text-ink">1,0x = a sua média.</strong> 2,0x significa que o corte teve o dobro de views da mediana dos seus últimos 30 posts naquela rede.
            </li>
            <li>
              <strong className="text-ink">Janelas fixas.</strong> Comparamos views em 24 h e em 7 dias, nunca um post de ontem com um de mês passado.
            </li>
            <li>
              <strong className="text-ink">Amostra mínima.</strong> Barras listradas têm menos de 3 vídeos — ainda é palpite, não conclusão.
            </li>
            <li>
              <strong className="text-ink">Teste de verdade.</strong> Para provar que um gancho é melhor, use o teste A/B: mesmo conteúdo, só a primeira frase muda.
            </li>
          </ul>
        </div>
      </section>
    </div>
  );
}

function Finding({ icon, tone, title, body }: { icon: React.ReactNode; tone: "accent" | "butter" | "mint"; title: string; body: string }) {
  const cls = { accent: "bg-accent-soft text-accent", butter: "bg-butter-soft text-butter", mint: "bg-mint-soft text-mint" }[tone];
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
      <span className={cn("grid size-10 place-items-center rounded-xl", cls)}>{icon}</span>
      <p className="mt-4 text-[1.05rem] font-semibold leading-snug tracking-[-0.01em]">{title}</p>
      <p className="mt-1.5 text-sm text-ink-3">{body}</p>
    </motion.div>
  );
}

function Card({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="card p-5 sm:p-6">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">{title}</h2>
      <p className="mb-5 text-sm text-ink-3">{sub}</p>
      {children}
    </motion.div>
  );
}
