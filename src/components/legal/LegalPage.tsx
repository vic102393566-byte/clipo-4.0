import Link from "next/link";
import { Fragment } from "react";
import { Logo } from "@/components/brand/Logo";
import { supportUrl } from "@/lib/support";

// Addresses and e-mails written in the text become links (the policies cite Google's and YouTube's pages).
const LINKABLE = /(https?:\/\/[^\s,;()]+[^\s.,;()]|[a-z0-9._-]+@[a-z0-9-]+\.[a-z.]+[a-z])/gi;

function Linked({ text }: { text: string }) {
  const parts = text.split(LINKABLE);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={part.includes("@") && !part.startsWith("http") ? `mailto:${part}` : part}
            className="break-words font-medium text-ink underline decoration-accent/60 underline-offset-4 hover:decoration-accent"
            {...(part.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro?: string; sections: { h: string; p: string[] }[] }) {
  const support = supportUrl("Olá! Tenho uma dúvida sobre o Clipo.");
  return (
    <main className="min-h-dvh px-4 py-6 sm:px-8">
      <header className="mx-auto flex max-w-3xl items-center justify-between">
        <Link href="/" aria-label="Clipo, página inicial">
          <Logo />
        </Link>
        <Link href="/login" className="text-sm text-ink-3 hover:text-ink">
          Entrar
        </Link>
      </header>
      <article className="mx-auto mt-12 max-w-3xl pb-16">
        <p className="eyebrow mb-3">Atualizado em {updated}</p>
        <h1 className="text-[2.4rem] font-bold leading-[1.02] tracking-[-0.045em]">{title}</h1>
        {intro && (
          <p className="mt-5 leading-relaxed text-ink-2">
            <Linked text={intro} />
          </p>
        )}
        {sections.map((s) => (
          <section key={s.h} className="mt-10">
            <h2 className="text-xl font-semibold tracking-[-0.02em]">{s.h}</h2>
            {s.p.map((t, i) => (
              <p key={i} className="mt-3 leading-relaxed text-ink-2">
                <Linked text={t} />
              </p>
            ))}
          </section>
        ))}
      </article>
      <footer className="mx-auto flex max-w-3xl flex-wrap gap-x-5 gap-y-2 border-t border-line pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 text-sm text-ink-4">
        <Link href="/" className="hover:text-ink-2">Início</Link>
        <Link href="/termos" className="hover:text-ink-2">Termos de uso</Link>
        <Link href="/privacidade" className="hover:text-ink-2">Política de privacidade</Link>
        <Link href="/assinar" className="hover:text-ink-2">Planos</Link>
        {support && <a href={support} className="hover:text-ink-2">Suporte</a>}
      </footer>
    </main>
  );
}
