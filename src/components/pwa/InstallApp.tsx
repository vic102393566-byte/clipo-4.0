"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DeviceMobile, DownloadSimple, X } from "@phosphor-icons/react";

// Installable Clipo (PWA): registers the service worker (public/sw.js, offline page only), keeps the
// browser's install prompt and shows "Instalar Clipo" only where installing is possible and the app
// is not already installed. iPhone/iPad (no install prompt in Safari) get the steps instead.

type PromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
export type InstallPlatform = "prompt" | "ios" | "safari-mac" | null;

let deferred: PromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Already running as an installed app (any platform). */
export function isStandalone() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

/** Where installing works, from the browser (pure: tested in test/bugs/pwa.test.ts). */
export function installPlatform(ua: string, opts: { touchPoints: number; prompt: boolean; standalone: boolean }): InstallPlatform {
  if (opts.standalone) return null;
  if (opts.prompt) return "prompt";
  // in-app browsers (Instagram, Facebook, TikTok, LinkedIn...) cannot install: open in the real browser first
  if (/Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|LinkedInApp|Line\//i.test(ua)) return null;
  const iPhone = /iPhone|iPod/.test(ua);
  const iPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && opts.touchPoints > 1);
  // on iOS every browser can add to the Home Screen from the share menu (Safari is the reference)
  if (iPhone || iPad) return "ios";
  // Safari 17+ on the Mac: File → Add to Dock
  if (/Macintosh/.test(ua) && /Version\/(1[7-9]|[2-9]\d)/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return "safari-mac";
  return null;
}

/** Mounted once in the root layout: service worker + install prompt capture. */
export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      deferred = e as PromptEvent;
      emit();
    };
    const onInstalled = () => {
      installed = true;
      deferred = null;
      emit();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}

function useInstall() {
  const hasPrompt = useSyncExternalStore(subscribe, () => deferred !== null, () => false);
  const done = useSyncExternalStore(subscribe, () => installed, () => false);
  const [env, setEnv] = useState<{ ua: string; touch: number; standalone: boolean } | null>(null);
  useEffect(() => {
    void Promise.resolve().then(() => setEnv({ ua: navigator.userAgent, touch: navigator.maxTouchPoints ?? 0, standalone: isStandalone() }));
  }, []);
  const platform = env && !done ? installPlatform(env.ua, { touchPoints: env.touch, prompt: hasPrompt, standalone: env.standalone }) : null;
  return { platform };
}

/** Discreet "Instalar Clipo" entry; renders nothing where installing is not possible or already done. */
export function InstallButton({ className, onOpen, compact }: { className?: string; onOpen?: () => void; compact?: boolean }) {
  const { platform } = useInstall();
  const [guide, setGuide] = useState(false);
  if (!platform) return null;

  async function install() {
    onOpen?.();
    if (platform === "prompt" && deferred) {
      const e = deferred;
      deferred = null;
      emit();
      await e.prompt().catch(() => undefined);
      return;
    }
    setGuide(true);
  }

  return (
    <>
      <button type="button" onClick={install} className={className} data-testid="install-app" aria-label="Instalar Clipo" title="Instalar Clipo">
        <DownloadSimple className={compact ? "size-4" : "size-[18px]"} />
        {!compact && " Instalar Clipo"}
      </button>
      <InstallGuide open={guide} onClose={() => setGuide(false)} platform={platform} />
    </>
  );
}

const GUIDES: { id: string; title: string; steps: string[] }[] = [
  { id: "android", title: "Android (Chrome, Edge ou Samsung Internet)", steps: ["Toque em “Instalar Clipo” quando aparecer, ou abra o menu ⋮ do navegador.", "Escolha “Instalar app” ou “Adicionar à tela inicial”.", "O Clipo aparece na tela inicial e abre em tela cheia."] },
  { id: "ios", title: "iPhone e iPad (Safari)", steps: ["Abra o Clipo no Safari (dentro do Instagram ou do Facebook não dá para instalar).", "Toque em Compartilhar (o quadrado com a seta para cima).", "Escolha “Adicionar à Tela de Início” e toque em Adicionar."] },
  { id: "tablet", title: "Tablets Android", steps: ["No Chrome, abra o menu ⋮.", "Toque em “Instalar app” ou “Adicionar à tela inicial”."] },
  { id: "desktop", title: "Computador (Chrome ou Edge)", steps: ["Clique no ícone de instalar na barra de endereço (monitor com seta) ou no menu do navegador.", "Escolha “Instalar Clipo”. No Mac com Safari: menu Arquivo → “Adicionar ao Dock”."] },
];

export function InstallGuide({ open, onClose, platform }: { open: boolean; onClose: () => void; platform?: InstallPlatform }) {
  const first = platform === "ios" ? "ios" : platform === "safari-mac" ? "desktop" : null;
  const ordered = first ? [...GUIDES.filter((g) => g.id === first), ...GUIDES.filter((g) => g.id !== first)] : GUIDES;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[90] grid place-items-center bg-black/55 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-title"
            data-testid="install-guide"
            className="card max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto p-5"
            initial={{ y: 14 }}
            animate={{ y: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="install-title" className="flex items-center gap-2 text-lg font-bold tracking-[-0.02em]">
                <DeviceMobile weight="fill" className="size-5 text-accent" /> Instalar o Clipo
              </h2>
              <button type="button" onClick={onClose} className="btn btn-soft btn-icon btn-sm" aria-label="Fechar">
                <X className="size-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-ink-3">O Clipo vira um ícone na tela inicial e abre em tela cheia, sem loja de aplicativos e sem custo.</p>
            <div className="mt-4 space-y-4">
              {ordered.map((g) => (
                <section key={g.id}>
                  <h3 className="text-sm font-semibold">{g.title}</h3>
                  <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-sm text-ink-2">
                    {g.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
            <p className="mt-4 text-xs text-ink-4">O aplicativo usa a mesma conta e os mesmos dados do site. Para editar vídeos longos no iPhone, mantenha o Clipo aberto na tela até terminar.</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

