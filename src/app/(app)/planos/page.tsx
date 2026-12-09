import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PlansGrid } from "@/components/plans/Plans";
import { planById } from "@/lib/plans";
import { getSession } from "@/lib/session";
import { usageSummary } from "@/lib/usage";

export const metadata: Metadata = { title: "Plano e uso" };

const h = (s: number) => (s / 3600).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export default async function PlanPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const u = await usageSummary(session);
  const pct = u.limitSeconds ? Math.min(100, (u.usedSeconds / u.limitSeconds) * 100) : 0;
  const renew = new Date(u.periodEnd).toLocaleDateString("pt-BR", { day: "2-digit", month: "long" });
  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <p className="eyebrow mb-2">Assinatura</p>
      <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">Plano e uso</h1>

      <section className="card mt-6 grid gap-6 p-6 md:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="text-sm text-ink-3">Seu plano</p>
          <p className="mt-1 font-display text-3xl font-bold tracking-[-0.04em]">
            {u.planName}
            {u.unlimited && <span className="ml-2 align-middle text-sm font-semibold text-mint">administrador · sem limite</span>}
            {session.role === "demo" && <span className="ml-2 align-middle text-sm font-semibold text-ink-4">demonstração</span>}
          </p>
          <p className="mt-1 text-sm text-ink-3">
            {u.trial
              ? u.trial.expired
                ? "Seu teste grátis terminou. Assine um plano abaixo para continuar processando vídeos."
                : `Teste grátis sem cartão · termina em ${new Date(u.trial.endsAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · assine quando quiser`
              : `Cobrança mensal pela Cakto (Pix ou cartão) · a franquia de horas recomeça em ${renew}`}
          </p>
          <p className="mt-3 text-sm text-ink-2" data-testid="plan-limits">
            {u.unlimited
              ? "Contas conectadas e resoluções sem limite"
              : `${u.accounts === 1 ? "1 conta conectada" : `Até ${u.accounts} contas conectadas`} · exportação até ${planById(u.plan).resolution}`}
          </p>
          {!u.unlimited && !u.trial && u.accounts !== null && u.accounts > planById(u.plan).accounts && (
            <p className="mt-1 text-xs text-ink-4">Você assinou antes dos limites atuais e mantém as contas que contratou enquanto a assinatura continuar ativa.</p>
          )}
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-ink-3">Horas de vídeo transcritas este mês</span>
            <span className="font-mono text-sm">{u.limitSeconds ? `${h(u.usedSeconds)}h / ${h(u.limitSeconds)}h` : `${h(u.usedSeconds)}h`}</span>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-gradient-to-r from-accent to-butter" style={{ width: `${u.limitSeconds ? Math.max(1.5, pct) : 100}%`, opacity: u.limitSeconds ? 1 : 0.35 }} />
          </div>
          <p className="mt-2 text-xs text-ink-4">Cortes, edições e exportações são ilimitados. A franquia conta só a duração do vídeo bruto que o Clipo transcreve.</p>
        </div>
      </section>

      <h2 className="mb-4 mt-10 text-xl font-bold tracking-[-0.03em]">{session.role === "member" ? "Trocar de plano" : "Planos"}</h2>
      <PlansGrid current={session.role === "member" && !u.trial ? u.plan : undefined} />
      <p className="mt-6 text-center text-xs text-ink-4">Garantia de 7 dias. Cancele quando quiser — sem multa. Ao trocar de plano na Cakto, o novo limite vale assim que o pagamento é aprovado.</p>
    </div>
  );
}
