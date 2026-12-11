"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDots,
  ClosedCaptioning,
  DownloadSimple,
  Flask,
  Gift,
  type Icon,
  PlugsConnected,
  Scissors,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

// Welcome tour: shown once on the first access (per account, on this device), reopened by the
// "Como usar o Clipo" button. Only what really works today; integrations waiting for approval say so.

const VERSION = "v1";
const key = (email: string) => `clipo-tour-${VERSION}:${email.toLowerCase()}`;
export const OPEN_TOUR_EVENT = "clipo:tour";

/** Opens the tour from anywhere (the "Como usar o Clipo" buttons). */
export const openTour = () => window.dispatchEvent(new Event(OPEN_TOUR_EVENT));

type Step = { icon: Icon; title: string; body: string; points: string[] };

export const TOUR_STEPS: Step[] = [
  {
    icon: UploadSimple,
    title: "Crie um projeto e envie seu vídeo",
    body: "Clique em “Novo projeto” (ou aperte N) e escolha o vídeo.",
    points: ["Envie um arquivo do seu aparelho ou cole um link do Google Drive, do Dropbox ou do próprio arquivo.", "O processamento acontece no seu navegador: mantenha a aba aberta até os cortes ficarem prontos."],
  },
  {
    icon: Scissors,
    title: "Gere cortes inteligentes",
    body: "O Clipo transcreve a fala, encontra os melhores trechos e dá uma nota para cada corte.",
    points: [
      "Escolha a duração dos cortes e se quer remover silêncios, vícios de linguagem e repetições.",
      "Com cortes, silêncios, legendas e efeitos desligados, o vídeo é mantido inteiro, com a duração original.",
      "No projeto, aprove ou rejeite cada corte. As avaliações 👍 e 👎 são opcionais e anônimas.",
    ],
  },
  {
    icon: ClosedCaptioning,
    title: "Escolha legendas e estilo de edição",
    body: "Defina o estilo da legenda e o modo de edição antes de gerar, ou ajuste depois no editor.",
    points: [
      "Legendas, títulos e descrições saem em português do Brasil por padrão. O áudio original é sempre preservado, sem dublagem.",
      "No editor você corrige palavras, ajusta o enquadramento, apara o início e o fim e muda o estilo de cada corte.",
    ],
  },
  {
    icon: DownloadSimple,
    title: "Exporte o vídeo",
    body: "No editor do corte, toque em Exportar e escolha a qualidade.",
    points: ["O MP4 é baixado no seu aparelho e uma cópia fica na sua nuvem privada do Clipo, pronta para publicar.", "A qualidade máxima depende do seu plano (no teste grátis e no Criador, até Full HD 1080p)."],
  },
  {
    icon: PlugsConnected,
    title: "Conecte suas redes",
    body: "Em Conexões, entre pela página oficial de cada rede. Sua senha nunca passa pelo Clipo.",
    points: [
      "YouTube: publicação testada.",
      "Instagram (conta profissional) e Facebook (Página): em Beta, com aprovação comercial da Meta pendente.",
      "TikTok aguarda a aprovação da plataforma. LinkedIn, X, Threads e Pinterest chegam em breve; o Kwai não tem API pública.",
    ],
  },
  {
    icon: CalendarDots,
    title: "Publique e agende",
    body: "Em cada corte exportado, toque em Publicar, escolha as redes, revise o texto e publique agora ou agende.",
    points: [
      "Datas no formato dia/mês/ano e horário de Brasília (dá para mudar o fuso em Configurações).",
      "O agendamento funciona mesmo com o Clipo fechado. Acompanhe tudo na Agenda.",
      "No Instagram, agende com até cerca de 6 dias de antecedência.",
    ],
  },
  {
    icon: Flask,
    title: "Laboratório de ganchos",
    body: "Compara o desempenho dos seus posts por tipo de gancho, duração, estilo de legenda e horário, sempre contra a sua própria mediana.",
    points: [
      "Precisa de alguns posts publicados pelo Clipo para mostrar tendências (3 ou mais do mesmo tipo).",
      "Beta: publicações feitas pelas integrações oficiais ainda não trazem métricas para o Laboratório.",
    ],
  },
  {
    icon: Gift,
    title: "Teste grátis de 24 horas",
    body: "O teste libera os recursos do plano Criador, sem cartão.",
    points: ["Até 2 horas de vídeo processado durante 24 horas.", "1 rede social conectada e exportação até Full HD 1080p.", "Ao fim do teste, seus projetos continuam no aparelho; para seguir criando, escolha um plano em Plano e uso."],
  },
];

export function WelcomeTour({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);

  const finish = useCallback(() => {
    try {
      localStorage.setItem(key(email), new Date().toISOString());
    } catch {
      /* private mode: it may show again next time */
    }
    setOpen(false);
  }, [email]);

  useEffect(() => {
    let seen = true;
    try {
      seen = Boolean(localStorage.getItem(key(email)));
    } catch {
      /* storage blocked: don't insist */
    }
    // first access: open once (a microtask: no state change inside the effect body)
    if (!seen) void Promise.resolve().then(() => setOpen(true));
    const reopen = () => {
      setI(0);
      setOpen(true);
    };
    window.addEventListener(OPEN_TOUR_EVENT, reopen);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, reopen);
  }, [email]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight") setI((n) => Math.min(TOUR_STEPS.length - 1, n + 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish]);

  const step = TOUR_STEPS[i];
  const last = i === TOUR_STEPS.length - 1;
  const StepIcon = step.icon;

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tour-title"
            data-testid="welcome-tour"
            className="card relative flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden p-0"
            initial={{ y: 16, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: 10, opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <p className="eyebrow text-ink-4">
                Como usar o Clipo · {i + 1} de {TOUR_STEPS.length}
              </p>
              <button type="button" onClick={finish} className="btn btn-soft btn-icon btn-sm" aria-label="Fechar o tutorial">
                <X className="size-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-5 sm:px-6">
              <AnimatePresence mode="wait">
                <motion.div key={i} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.16 }}>
                  <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
                    <StepIcon weight="fill" className="size-6" />
                  </span>
                  <h2 id="tour-title" className="mt-4 text-xl font-bold tracking-[-0.03em]">
                    {step.title}
                  </h2>
                  <p className="mt-1.5 text-sm text-ink-2">{step.body}</p>
                  <ul className="mt-4 space-y-2 text-sm text-ink-3">
                    {step.points.map((p) => (
                      <li key={p} className="flex gap-2">
                        <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-accent" />
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-3 border-t border-line px-5 py-3">
              <div className="flex flex-1 gap-1.5" aria-hidden>
                {TOUR_STEPS.map((_, n) => (
                  <span key={n} className={cn("h-1.5 rounded-full transition-all", n === i ? "w-5 bg-accent" : "w-1.5 bg-line-3")} />
                ))}
              </div>
              {!last && (
                <button type="button" onClick={finish} className="btn btn-ghost btn-sm">
                  Pular
                </button>
              )}
              {i > 0 && (
                <button type="button" onClick={() => setI(i - 1)} className="btn btn-soft btn-sm" aria-label="Voltar">
                  <ArrowLeft className="size-4" /> Voltar
                </button>
              )}
              <button type="button" onClick={() => (last ? finish() : setI(i + 1))} className="btn btn-primary btn-sm">
                {last ? "Começar a usar" : "Avançar"}
                {!last && <ArrowRight className="size-4" />}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
