import { Check, Crown, Lightning, Sparkle } from "@phosphor-icons/react/dist/ssr";
import { PLANS, QUALITY_DISCLAIMER, type PlanId } from "@/lib/plans";
import { cn } from "@/lib/utils";

/** Each plan opens its own Cakto checkout (its own price). */
export function PlansGrid({ current }: { current?: PlanId }) {
  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-3">
        {PLANS.map((p) => {
          const isCurrent = current === p.id;
          const highlight = Boolean(p.highlight);
          const label = p.cta;
          return (
            <div
              key={p.id}
              className={cn(
                "relative flex flex-col rounded-[26px] border p-6",
                highlight ? "border-accent/60 bg-[linear-gradient(170deg,color-mix(in_oklab,var(--accent)_14%,var(--surface))_0%,var(--surface)_55%)] shadow-[0_30px_80px_-40px_var(--accent)]" : "border-line bg-surface",
                isCurrent && "ring-2 ring-mint/60",
              )}
            >
              {highlight && (
                <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-accent-ink">
                  <Sparkle weight="fill" className="size-3" /> Mais escolhido
                </span>
              )}
              <p className="flex items-center gap-2 font-display text-xl font-bold tracking-[-0.03em]">
                {p.id === "agencia" ? <Crown weight="fill" className="size-5 text-butter" /> : <Lightning weight="fill" className="size-5 text-accent" />}
                {p.name}
              </p>
              <p className="mt-1 text-sm text-ink-3">{p.pitch}</p>
              <p className="mt-5 flex items-end gap-1">
                <span className="text-sm text-ink-3">R$</span>
                <span className="font-display text-5xl font-bold leading-none tracking-[-0.05em]">{p.price}</span>
                <span className="pb-1 text-sm text-ink-3">/mês</span>
              </p>
              <p className="mt-4 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm">
                <span className="text-ink-3">Exportação até </span>
                <span className="font-semibold text-ink">{p.resolution}</span>
              </p>
              <p className="mt-2 text-xs text-ink-4">≈ R$ {(p.price / p.hours).toFixed(2).replace(".", ",")} por hora de vídeo</p>
              <ul className="mt-6 flex-1 space-y-2.5">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2 text-sm text-ink-2">
                    <Check weight="bold" className="mt-0.5 size-4 shrink-0 text-mint" /> {f}
                  </li>
                ))}
              </ul>
              {isCurrent ? (
                <span className="btn btn-soft mt-6 w-full">Seu plano atual</span>
              ) : p.checkout ? (
                <a href={p.checkout} target="_blank" rel="noopener" className={cn("btn mt-6 w-full", highlight ? "btn-primary" : "btn-ghost")}>
                  {label}
                </a>
              ) : (
                <span className="btn btn-soft mt-6 w-full opacity-60">Checkout não configurado</span>
              )}
            </div>
          );
        })}
      </div>
      <p className="mx-auto mt-5 max-w-3xl text-center text-xs text-ink-4">{QUALITY_DISCLAIMER}</p>
    </div>
  );
}
