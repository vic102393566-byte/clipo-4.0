import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { ClipFan, ClipWall } from "@/components/login/ClipWall";
import { LoginForm } from "@/components/login/LoginForm";
import { env } from "@/lib/env";
import { emailCodeLoginEnabled } from "@/lib/login-methods";
import { safeNextPath } from "@/lib/safe-redirect";
import { supportUrl as supportLink } from "@/lib/support";

export const metadata: Metadata = { title: "Entrar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; motivo?: string; compra?: string; email?: string; teste?: string }> }) {
  const params = await searchParams;
  const motivo = params.motivo;
  // ?next= is attacker-controlled: keep only same-site paths
  const next = params.next ? safeNextPath(params.next, "") || undefined : undefined;
  const notice = motivo === "acesso" ? "Seu acesso foi encerrado ou mudou. Entre de novo com o e-mail da compra para continuar." : undefined;
  const supportUrl = supportLink("Olá! Preciso de ajuda com meu acesso ao Clipo.");
  const plansUrl = "/assinar";
  // the Cakto "after purchase" redirect lands here: /login?compra=1 (optionally &email=)
  const purchase = params.compra !== undefined;
  const emailLogin = emailCodeLoginEnabled();
  const door = emailLogin ? "a conta Google ou o e-mail" : "a conta Google com o e-mail";
  // "Criar conta" on the home page: opens straight on the free trial (never right after a purchase)
  const startTrial = !purchase && params.teste !== undefined;
  const purchaseEmail = typeof params.email === "string" && /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(params.email.trim()) ? params.email.trim().toLowerCase() : undefined;

  return (
    <main className="relative grid min-h-dvh overflow-x-clip lg:grid-cols-[1.08fr_1fr]">
      {/* left: the product, moving */}
      <section className="relative hidden overflow-hidden border-r border-line bg-bg-2 lg:block">
        <ClipWall />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,var(--bg-2)_0%,transparent_14%,transparent_70%,var(--bg-2)_100%)]" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-32 bg-gradient-to-l from-bg-2 to-transparent" />
        <div className="absolute inset-x-10 bottom-10 animate-fade-up [animation-delay:200ms]">
          <p className="eyebrow mb-3 text-ink-2">Feito para quem cria</p>
          <p className="max-w-md font-display text-[2.6rem] font-bold leading-[1.02] tracking-[-0.04em] text-ink">
            Um vídeo bruto. <span className="accent-serif text-butter">Uma semana</span> de cortes.
          </p>
        </div>
      </section>

      {/* right: the door */}
      <section className="relative flex min-h-dvh flex-col px-5 pb-6 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-10">
        <div className="pointer-events-none absolute right-[-20%] top-[-10%] size-[520px] rounded-full bg-[radial-gradient(circle,var(--accent-soft)_0%,transparent_65%)] blur-2xl" />
        <header className="relative flex items-center justify-between">
          <Link href="/" aria-label="Clipo, página inicial">
            <Logo />
          </Link>
          <Link href={plansUrl} className="text-sm text-ink-3 transition-colors hover:text-ink">
            Ainda não assina? <span className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4">Ver planos</span>
          </Link>
        </header>

        <div className="relative flex flex-1 flex-col items-center justify-center py-10">
          <div className="mb-8 w-full lg:hidden">
            <ClipFan />
          </div>

          <div className="w-full max-w-[400px] animate-fade-up">
            <span className="chip mb-5 border-accent/25 bg-accent-soft text-accent">
              <span className="size-1.5 rounded-full bg-accent [animation:pulse-dot_1.8s_ease-in-out_infinite]" />
              Área de membros
            </span>
            <h1 className="text-[2.35rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[2.75rem]">
              {purchase ? (
                <>
                  Pagamento recebido. Bora <span className="hl">viralizar</span>?
                </>
              ) : (
                <>
                  Bem-vindo de volta. Bora <span className="hl">viralizar</span>?
                </>
              )}
            </h1>
            <p className="mb-8 mt-3 text-[0.975rem] leading-relaxed text-ink-2">
              {purchase
                ? `Entre com ${door} que você usou na compra. Sua assinatura é reconhecida automaticamente, sem cadastro extra.`
                : `Entre com ${door} usado na compra. O acesso é liberado automaticamente para quem assina pela Cakto.`}
            </p>

            <LoginForm
              googleClientId={env.googleClientId}
              demoMode={env.demoMode}
              next={next}
              supportUrl={supportUrl}
              plansUrl={plansUrl}
              notice={notice}
              purchase={purchase}
              initialEmail={purchaseEmail}
              initialTrial={startTrial}
              emailLogin={emailLogin}
            />
          </div>
        </div>

        <footer className="relative flex flex-wrap items-center justify-between gap-3 text-xs text-ink-4">
          <span>© {new Date().getFullYear()} Clipo · Feito no Brasil</span>
          <nav className="flex gap-4">
            <Link href="/termos" className="hover:text-ink-2">Termos</Link>
            <Link href="/privacidade" className="hover:text-ink-2">Privacidade</Link>
            {supportUrl && <a href={supportUrl} className="hover:text-ink-2">Suporte</a>}
          </nav>
        </footer>
      </section>
    </main>
  );
}
