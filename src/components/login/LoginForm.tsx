"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { preconnect } from "react-dom";
import { ArrowRight, Sparkle, WarningCircle, WhatsappLogo } from "@phosphor-icons/react";
import { safeNextPath } from "@/lib/safe-redirect";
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
  notice?: string;
  /** Arrived from the Cakto checkout right after paying: no trial offers, and a missing subscription means "not confirmed yet". */
  purchase?: boolean;
  initialEmail?: string;
  /** Opened from "Criar conta": start in free-trial mode. */
  initialTrial?: boolean;
  /** E-mail code login open on this server (off on Vercel for now: Google only). */
  emailLogin?: boolean;
};

// The Cakto webhook usually lands a few seconds after the redirect: say so instead of "no subscription".
export function pendingPurchaseMessage(email?: string) {
  return `Ainda não recebemos da Cakto a confirmação do pagamento${email ? ` para ${email}` : ""}. Ela costuma chegar em até 1 minuto. Confira se é o mesmo e-mail da compra e tente de novo em instantes.`;
}

export function LoginForm({ googleClientId, demoMode, next, supportUrl, plansUrl, notice, purchase = false, initialEmail, initialTrial = false, emailLogin = true }: Props) {
  const [email, setEmail] = useState(initialEmail ?? "");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [trial, setTrial] = useState(initialTrial && !purchase);
  const [googleTrial, setGoogleTrial] = useState<string | null>(null);
  const [loading, setLoading] = useState<null | "email" | "code" | "google" | "demo">(null);
  const [error, setError] = useState<string | null>(notice ?? null);
  const [googleReady, setGoogleReady] = useState(false);
  // full-screen "Entrando…" while the browser opens the app (a cold server can take a few seconds)
  const [entering, setEntering] = useState(false);
  const googleRef = useRef<HTMLDivElement>(null);
  const trialRef = useRef(false);
  useEffect(() => {
    trialRef.current = trial;
  }, [trial]);

  const finish = useCallback(
    (redirect: string) => {
      setEntering(true);
      window.location.assign(safeNextPath(next, redirect));
    },
    [next],
  );

  const onGoogleCredential = useCallback(
    async (resp: { credential?: string }) => {
      if (!resp.credential) return;
      setLoading("google");
      setError(null);
      setGoogleTrial(null);
      // a lost or very slow connection must not leave "Verificando sua conta…" forever
      const r = await fetch(trialRef.current ? "/api/trial/google" : "/api/auth/google", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ credential: resp.credential }),
        signal: AbortSignal.timeout(30_000),
      }).catch(() => null);
      if (!r) {
        setError("A conexão demorou demais para responder. Verifique a internet e toque em “Continuar com o Google” de novo.");
        setLoading(null);
        return;
      }
      const data = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; redirect?: string; status?: string | null; email?: string };
      if (data.ok && data.redirect) return finish(data.redirect);
      const noSubscription = r.status === 403 && data.status === null;
      if (purchase && noSubscription) {
        setError(pendingPurchaseMessage(data.email));
        setLoading(null);
        return;
      }
      // a Google account with no subscription at all can start the free trial right here
      if (!trialRef.current && noSubscription) setGoogleTrial(resp.credential);
      // say which Google account was chosen: the usual cause is picking a different one than the purchase e-mail
      setError(noSubscription && data.email ? `A conta Google ${data.email} não tem assinatura. Se comprou com outro e-mail, escolha a conta dele ou entre com o código abaixo.` : (data.error ?? "Não foi possível entrar com o Google."));
      setLoading(null);
    },
    [finish, purchase],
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

  // the Google button and sign-in window load faster with the connection already open
  if (googleClientId) {
    preconnect("https://accounts.google.com");
    preconnect("https://www.gstatic.com");
  }

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault();
    setLoading("email");
    setError(null);
    const r = await fetch(trial ? "/api/trial/start" : "/api/auth/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    }).catch(() => null);
    const data = (await r?.json().catch(() => ({}))) as { ok?: boolean; error?: string; step?: string; status?: string | null } | undefined;
    setLoading(null);
    if (data?.ok && data.step === "code") {
      setCode("");
      setStep("code");
      return;
    }
    if (purchase && !trial && r?.status === 403 && data?.status === null) return setError(pendingPurchaseMessage(email.trim().toLowerCase()));
    setError(data?.error ?? "Algo deu errado. Tente novamente.");
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading("code");
    setError(null);
    const r = await fetch(trial ? "/api/trial/verify" : "/api/auth/email/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, code }),
    }).catch(() => null);
    const data = (await r?.json().catch(() => ({}))) as { ok?: boolean; error?: string; redirect?: string } | undefined;
    if (data?.ok && data.redirect) return finish(data.redirect);
    setError(data?.error ?? "Algo deu errado. Tente novamente.");
    setLoading(null);
  }

  async function startGoogleTrial() {
    if (!googleTrial) return;
    setLoading("google");
    const r = await fetch("/api/trial/google", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: googleTrial }) }).catch(() => null);
    const data = (await r?.json().catch(() => ({}))) as { ok?: boolean; error?: string; redirect?: string } | undefined;
    if (data?.ok && data.redirect) return finish(data.redirect);
    setGoogleTrial(null);
    setError(data?.error ?? "Não foi possível começar o teste grátis.");
    setLoading(null);
  }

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
      {entering && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-bg px-6 text-center" role="status" aria-live="polite" data-testid="login-entering">
          <div>
            <span className="mx-auto block size-10 animate-spin rounded-full border-4 border-line-2 border-t-accent" />
            <p className="mt-4 font-semibold">Entrando no Clipo…</p>
            <p className="mt-1 text-sm text-ink-3">Na primeira vez do dia, isso pode levar alguns segundos. Não feche esta tela.</p>
          </div>
        </div>
      )}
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
          <p className="mt-2 text-center text-xs text-ink-4">
            {trial && !emailLogin
              ? "Escolha sua conta Google: o teste grátis começa na hora, sem cartão."
              : "Escolha a conta Google com o mesmo e-mail usado na compra."}
          </p>
        </>
      ) : (
        <button
          type="button"
          className="btn btn-ghost w-full"
          onClick={() =>
            setError(
              emailLogin
                ? "O login com Google não está disponível no momento. Use o e-mail da compra para receber o código de acesso."
                : "O login está temporariamente indisponível. Fale com o suporte.",
            )
          }
        >
          <GoogleG /> Continuar com o Google
        </button>
      )}

      {emailLogin && (
        <div className="my-5 flex items-center gap-3 text-xs text-ink-4">
          <span className="h-px flex-1 bg-line-2" />
          ou com o e-mail da compra
          <span className="h-px flex-1 bg-line-2" />
        </div>
      )}

      {!emailLogin ? null : step === "email" ? (
        <form onSubmit={requestCode} className="space-y-3" noValidate>
          <label htmlFor="email" className="sr-only">
            E-mail da compra
          </label>
          <input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            placeholder="voce@email.com"
            className="input"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
          />
          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={!email || loading !== null}>
            {loading === "email" ? <Spinner /> : null}
            {loading === "email" ? (trial ? "Verificando…" : "Verificando assinatura…") : trial ? "Começar teste grátis" : "Entrar"}
            {loading !== "email" && <ArrowRight weight="bold" className="size-4" />}
          </button>
        </form>
      ) : (
        <form onSubmit={submitCode} className="space-y-3" noValidate>
          <p className="text-sm text-ink-3">
            Enviamos um código de 6 dígitos para <span className="font-semibold text-ink">{email}</span>. Ele vale por 10 minutos.
          </p>
          <label htmlFor="code" className="sr-only">
            Código de acesso
          </label>
          <input
            id="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            required
            autoFocus
            placeholder="000000"
            className="input text-center font-semibold tracking-[0.5em]"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
              if (error) setError(null);
            }}
          />
          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={code.length !== 6 || loading !== null}>
            {loading === "code" ? <Spinner /> : null}
            {loading === "code" ? "Confirmando…" : trial ? "Confirmar e começar o teste" : "Confirmar código"}
            {loading !== "code" && <ArrowRight weight="bold" className="size-4" />}
          </button>
          <div className="flex items-center justify-between text-xs text-ink-3">
            <button
              type="button"
              className="underline-offset-2 hover:text-ink hover:underline"
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
              }}
            >
              Trocar e-mail
            </button>
            <button type="button" className="underline-offset-2 hover:text-ink hover:underline disabled:opacity-50" disabled={loading !== null} onClick={() => requestCode()}>
              {loading === "email" ? "Enviando…" : "Reenviar código"}
            </button>
          </div>
        </form>
      )}

      {step === "email" && !purchase && (
        <p className="mt-3 text-center text-xs text-ink-3">
          {trial ? (
            <>
              24 horas · até 2 h de vídeo · recursos do plano Criador · sem cartão.{" "}
              <button type="button" className="font-semibold text-ink underline-offset-2 hover:underline" onClick={() => (setTrial(false), setError(null))}>
                Já assino
              </button>
            </>
          ) : (
            <>
              Ainda não assina?{" "}
              <button type="button" className="font-semibold text-ink underline-offset-2 hover:underline" onClick={() => (setTrial(true), setError(null), setGoogleTrial(null))}>
                Teste grátis por 24 h, sem cartão
              </button>
            </>
          )}
        </p>
      )}

      {googleTrial && (
        <button type="button" onClick={startGoogleTrial} disabled={loading !== null} className="btn btn-primary mt-4 w-full">
          <Sparkle weight="fill" className="size-4" /> Começar teste grátis com esta conta Google
        </button>
      )}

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
              {supportUrl && (
                <a href={supportUrl} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                  {supportUrl.startsWith("https://wa.me/") ? <WhatsappLogo weight="fill" className="size-4 text-mint" /> : null} Suporte
                </a>
              )}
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
