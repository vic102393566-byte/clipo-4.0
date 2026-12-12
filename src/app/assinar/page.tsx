import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { PlansGrid } from "@/components/plans/Plans";

export const metadata: Metadata = { title: "Planos" };

export default function PublicPlansPage() {
  return (
    <main className="min-h-dvh px-4 py-6 sm:px-8">
      <header className="mx-auto flex max-w-[1180px] items-center justify-between">
        <Link href="/" aria-label="Clipo, página inicial">
          <Logo />
        </Link>
        <Link href="/login" className="btn btn-ghost btn-sm">
          Já sou assinante
        </Link>
      </header>
      <section className="mx-auto mt-14 max-w-3xl text-center">
        <p className="eyebrow mb-4">Planos</p>
        <h1 className="text-[2.4rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[3.4rem]">
          Grave uma vez. <span className="accent-serif text-accent">Poste a semana toda.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-ink-3">
          O Clipo encontra os melhores ganchos do seu vídeo bruto, corta, legenda, enquadra e mostra o que realmente faz você crescer em cada rede.
        </p>
      </section>
      <div className="mx-auto mt-12 max-w-[1180px]">
        <PlansGrid />
      </div>
      <p className="mt-8 text-center text-xs text-ink-4">Pagamento seguro pela Cakto · Pix ou cartão · garantia de 7 dias</p>
    </main>
  );
}
