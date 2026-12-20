"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Sparkle, WarningCircle, WhatsappLogo } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

type GoogleId = {
  accounts: {
    id: {
      initialize: (o: Record<string, unknown>) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleId;
  }
}

type Props = {
  googleClientId: string;
  demoMode: boolean;
  next?: string;
  supportUrl: string;
  plansUrl: string;
};

export function LoginForm({ googleClientId, demoMode, next, supportUrl, plansUrl }: Props) {
  const [loading, setLoading] = useState<null | "google" | "demo">(null);
  const [error, setError] = useState<string | null>(null);
  const [googleReady, setGoogleReady] = useState(false);
  const googleRef = useRef<HTMLDivElement>(null);

  const finish = useCallback(
    (redirect: string) => {
      window.location.assign(next && next.startsWith("/") ? next : redirect);
    },
    [next],
  );

  const onGoogleCredential = useCallback(
    async (resp: { credential?: string }) => {
      if (!resp.credential) return;
      setLoading("google");
      setError(null);
      const r = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: resp.credential }),
      });
      const data = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; redirect?: string };
      if (data.ok && data.redirect) return finish(data.redirect);
      setError(data.error ?? "Não foi possível entrar com o Google.");
      setLoading(null);
    },
    [finish],
  );

  const renderGoogle = useCallback(() => {
    const g = window.google;
    const el = googleRef.current;
    if (!g || !el || !googleClientId) return;
    g.accounts.id.initialize({
      client_id: googleClientId,
      callback: onGoogleCredential,
      ux_mode: "popup",
      auto_select: false,
      itp_support: true,
      use_fedcm_for_prompt: true,
    });
    const light = document.documentElement.dataset.theme === "light";
    el.innerHTML = "";
    g.accounts.id.renderButton(el, {
      theme: light ? "outline" : "filled_black",
      size: "large",
      shape: "pill",
      text: "continue_with",
      logo_alignment: "center",
      width: Math.min(400, Math.round(el.getBoundingClientRect().width || 360)),
      locale: "pt-BR",
    });
    setGoogleReady(true);
  }, [googleClientId, onGoogleCredential]);

  useEffect(() => {
    if (window.google) renderGoogle();
  }, [renderGoogle]);

  async function enterDemo() {
    setLoading("demo");
    const r = await fetch("/api/auth/demo", { method: "POST" });
    const data = (await r.json().catch(() => ({}))) as { ok?: boolean; redirect?: string; error?: string };
    if (data.ok && data.redirect) return finish(data.redirect);
    setError(data.error ?? "Modo demonstração indisponível.");
    setLoading(null);
  }

  return (
    <div className="w-full">
      {googleClientId ? (
        <>
          <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={renderGoogle} />
          <div className="relative h-11">
            <div ref={googleRef} className="flex h-11 w-full justify-center [color-scheme:normal]" />
            {!googleReady && <div className="skeleton absolute inset-0 rounded-full" />}
            {loading === "google" && (
              <div className="absolute inset-0 grid place-items-center rounded-full bg-surface-2/90 text-sm font-semibold">
                Verificando sua conta…
              </div>
            )}
          </div>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-ghost w-full"
          onClick={() =>
            setError("O login está temporariamente indisponível. Fale com o suporte.")
          }
        >
          <GoogleG /> Continuar com o Google
        </button>
      )}

      <p className="mt-3 text-center text-xs text-ink-4">Escolha a conta Google com o mesmo e-mail usado na compra.</p>

      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity,margin] duration-500 ease-[var(--ease-spring)]",
          error ? "mt-4 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
        role="alert"
        aria-live="polite"
      >
        <div className="overflow-hidden">
          <div className="rounded-2xl border border-danger/30 bg-danger-soft p-4 text-sm">
            <p className="flex gap-2 text-ink">
              <WarningCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-danger" />
              <span>{error}</span>
            </p>
            <div className="mt-3 flex flex-wrap gap-2 pl-6">
              <a href={plansUrl} className="btn btn-soft btn-sm">
                Conhecer os planos
              </a>
              <a href={supportUrl} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                <WhatsappLogo weight="fill" className="size-4 text-mint" /> Suporte
              </a>
            </div>
          </div>
        </div>
      </div>

      {demoMode && (
        <button
          type="button"
          onClick={enterDemo}
          disabled={loading !== null}
          className="group mt-6 flex w-full items-center justify-between rounded-2xl border border-dashed border-line-3 px-4 py-3 text-left transition-colors hover:border-butter/60 hover:bg-butter-soft"
        >
          <span>
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Sparkle weight="fill" className="size-4 text-butter" /> Explorar a conta de demonstração
            </span>
            <span className="mt-0.5 block text-xs text-ink-3">Dados fictícios de uma criadora — ideal para apresentar.</span>
          </span>
          {loading === "demo" ? <Spinner /> : <ArrowRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-1" />}
        </button>
      )}
    </div>
  );
}

function Spinner() {
  return <span className="size-4 animate-[spin_0.8s_linear_infinite] rounded-full border-2 border-current border-r-transparent" />;
}

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
