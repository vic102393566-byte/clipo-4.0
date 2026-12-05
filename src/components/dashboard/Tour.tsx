"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, X } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const KEY = "clipo-tour-done";

const STEPS = [
  {
    title: "Envie o vídeo bruto",
    body: "Do celular, da câmera ou por link do Drive. O Clipo processa no seu aparelho, sem fila, e guarda o original na sua nuvem.",
    tip: "Vídeos de 2 minutos a 2 horas funcionam melhor.",
  },
  {
    title: "O Clipo acha os ganchos",
    body: "Ele ouve cada palavra, mede a energia da sua voz e a IA dá nota a cada trecho — gancho, clareza, conteúdo e ritmo — cortando onde a ideia começa e termina.",
    tip: "Escolha a duração: até 30 s, 30–60 s ou automático.",
  },
  {
    title: "Ajuste do seu jeito",
    body: "Legenda karaokê, enquadramento no rosto, gancho na tela, música e CTA. Tudo já vem pronto — você só mexe se quiser.",
    tip: "Comece pela sugestão do Clipo e mude só o necessário.",
  },
  {
    title: "Publique e aprenda",
    body: "Conecte as redes, publique ou agende cada corte e acompanhe qual gancho, duração e horário fazem você crescer — com os números reais.",
    tip: "O laboratório compara cada corte com a sua própria média.",
  },
];

function Illustration({ step }: { step: number }) {
  if (step === 0)
    return (
      <div className="relative grid h-full place-items-center">
        <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="relative h-[150px] w-[260px] overflow-hidden rounded-2xl bg-[linear-gradient(140deg,#5b2a1c,#c2532f_60%,#f2a65a)] shadow-xl">
          <span className="absolute bottom-0 left-1/2 h-[70%] w-[38%] -translate-x-1/2 rounded-t-full bg-black/30" />
          <span className="absolute left-1/2 top-[22%] size-12 -translate-x-1/2 rounded-full bg-[#e2a47e]/80" />
          <motion.span
            className="absolute inset-x-6 bottom-4 h-1.5 overflow-hidden rounded-full bg-white/25"
          >
            <motion.span className="block h-full rounded-full bg-[var(--butter)]" initial={{ width: "0%" }} animate={{ width: "100%" }} transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 0.6 }} />
          </motion.span>
        </motion.div>
      </div>
    );
  if (step === 1)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-5">
        <div className="flex h-16 items-center gap-1">
          {Array.from({ length: 28 }).map((_, i) => (
            <span
              key={i}
              className={cn("w-1.5 origin-center rounded-full", i > 8 && i < 15 ? "bg-[var(--butter)]" : "bg-white/35")}
              style={{ height: `${25 + ((i * 41) % 75)}%`, animation: `wave ${0.6 + (i % 5) * 0.15}s ease-in-out ${i * 0.04}s infinite` }}
            />
          ))}
        </div>
        <motion.p initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="font-display text-lg font-bold text-white">
          “Você sabia que <span className="hl">ninguém</span> te conta isso?”
        </motion.p>
      </div>
    );
  if (step === 2)
    return (
      <div className="flex h-full items-center justify-center gap-5">
        <div className="relative h-[190px] w-[107px] overflow-hidden rounded-2xl bg-[linear-gradient(160deg,#3f6b52,#1f2a24)] shadow-xl">
          <span className="absolute bottom-0 left-1/2 h-[55%] w-[70%] -translate-x-1/2 rounded-t-full bg-black/30" />
          <span className="absolute left-1/2 top-[30%] size-10 -translate-x-1/2 rounded-full bg-[#c98d6a]/80" />
          <span className="absolute inset-x-2 top-[64%] text-center font-display text-[11px] font-extrabold text-white [text-shadow:0_1px_0_#000]">
            A <span className="rounded bg-[var(--butter)] px-0.5 text-black">REGRA</span> DOS 3
          </span>
        </div>
        <div className="grid gap-2">
          {["Aa", "Aa", "Aa"].map((t, i) => (
            <motion.span
              key={i}
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ delay: 0.15 * i }}
              className={cn("grid h-9 w-14 place-items-center rounded-lg font-display text-sm font-bold", i === 2 ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "bg-white/10 text-white")}
            >
              {t}
            </motion.span>
          ))}
        </div>
      </div>
    );
  return (
    <div className="flex h-full items-end justify-center gap-3 pb-6">
      {[0.4, 0.7, 0.55, 1, 0.8].map((h, i) => (
        <motion.span
          key={i}
          initial={{ height: 0 }}
          animate={{ height: `${h * 150}px` }}
          transition={{ delay: 0.1 * i, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className={cn("w-9 rounded-t-lg", i === 3 ? "bg-[var(--accent)]" : "bg-white/20")}
        />
      ))}
    </div>
  );
}

export function Tour() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    try {
      if (!localStorage.getItem(KEY)) void Promise.resolve().then(() => setOpen(true));
    } catch {}
  }, []);

  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[85] grid place-items-end bg-black/65 backdrop-blur-sm sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Como o Clipo funciona"
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="w-full max-w-3xl overflow-hidden rounded-t-[30px] border border-line-2 bg-surface sm:rounded-[30px]"
          >
            <div className="grid grid-cols-4 gap-2 px-6 pt-6">
              {STEPS.map((s, i) => (
                <button key={s.title} type="button" onClick={() => setStep(i)} className="text-left">
                  <span className="block h-1 overflow-hidden rounded-full bg-surface-3">
                    <motion.span className="block h-full bg-accent" animate={{ width: i <= step ? "100%" : "0%" }} transition={{ duration: 0.4 }} />
                  </span>
                  <span className={cn("mt-2 hidden text-xs font-medium sm:block", i === step ? "text-ink" : "text-ink-4")}>
                    {i + 1} · {s.title}
                  </span>
                </button>
              ))}
            </div>
            <div className="grid gap-6 p-6 sm:grid-cols-[1fr_1.05fr] sm:items-center">
              <div className="relative h-[230px] overflow-hidden rounded-[22px] bg-[radial-gradient(120%_100%_at_30%_0%,#3a2a22,#16110e)]">
                <AnimatePresence mode="wait">
                  <motion.div key={step} className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <Illustration step={step} />
                  </motion.div>
                </AnimatePresence>
              </div>
              <div>
                <p className="eyebrow mb-2 text-accent">Como funciona · {step + 1} de 4</p>
                <AnimatePresence mode="wait">
                  <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.25 }}>
                    <h2 className="text-[1.75rem] font-bold leading-tight tracking-[-0.04em]">{STEPS[step].title}</h2>
                    <p className="mt-2 text-ink-2">{STEPS[step].body}</p>
                    <p className="mt-4 rounded-2xl border border-butter/30 bg-butter-soft px-3.5 py-2.5 text-sm text-ink-2">
                      <strong className="text-butter">Dica:</strong> {STEPS[step].tip}
                    </p>
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <button type="button" onClick={close} className="text-sm text-ink-3 hover:text-ink">
                Pular
              </button>
              <div className="flex gap-2">
                {step > 0 && (
                  <button type="button" onClick={() => setStep((s) => s - 1)} className="btn btn-ghost btn-sm">
                    Voltar
                  </button>
                )}
                {step < STEPS.length - 1 ? (
                  <button type="button" onClick={() => setStep((s) => s + 1)} className="btn btn-primary btn-sm">
                    Próximo <ArrowRight weight="bold" className="size-4" />
                  </button>
                ) : (
                  <Link href="/criar" onClick={close} className="btn btn-primary btn-sm">
                    Enviar meu primeiro vídeo <ArrowRight weight="bold" className="size-4" />
                  </Link>
                )}
              </div>
            </div>
            <button type="button" onClick={close} className="absolute right-4 top-4 hidden" aria-label="Fechar">
              <X />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
