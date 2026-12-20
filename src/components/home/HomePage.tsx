import Link from "next/link";
import {
  ArrowRight,
  CalendarBlank,
  ClosedCaptioning,
  Crop,
  DeviceMobile,
  LockKey,
  PaperPlaneTilt,
  Scissors,
  ShieldCheck,
  Sparkle,
  UploadSimple,
} from "@phosphor-icons/react/dist/ssr";
import { Logo } from "@/components/brand/Logo";
import { ClipFan } from "@/components/login/ClipWall";
import { PLANS } from "@/lib/plans";

// Public home page (also the "homepage" Google's OAuth verification asks for): what the Clipo is,
// how it uses the Google/YouTube authorization, and links to sign in, sign up, plans, terms,
// privacy and support. No account needed to read it.

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 0 });

const STEPS = [
  { icon: UploadSimple, title: "Envie o vídeo bruto", text: "Podcast, live, aula ou entrevista. O vídeo é processado no seu próprio aparelho, sem esperar upload." },
  { icon: Scissors, title: "O Clipo encontra os ganchos", text: "A IA lê a transcrição, escolhe os melhores trechos e dá uma nota para cada corte. Você aprova ou descarta." },
  { icon: PaperPlaneTilt, title: "Publique ou agende", text: "Exporte sem marca d'água ou publique nas redes que você conectou, agora ou no horário que escolher." },
];

const FEATURES = [
  { icon: ClosedCaptioning, title: "Legendas automáticas", text: "60 estilos de legenda, com as palavras-chave em destaque." },
  { icon: Crop, title: "Enquadramento inteligente", text: "Vertical 9:16, quadrado ou 4:5, com quem fala em destaque no quadro." },
  { icon: CalendarBlank, title: "Agenda de publicações", text: "Veja o que está agendado em cada rede e acompanhe o que foi publicado." },
  { icon: DeviceMobile, title: "Em qualquer tela", text: "Funciona no computador, no tablet e no celular, e pode ser instalado como aplicativo." },
];

export function HomePage({ supportUrl, supportEmail }: { supportUrl: string; supportEmail: string }) {
  const year = new Date().getFullYear();
  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div className="pointer-events-none absolute right-[-25%] top-[-12%] size-[620px] max-w-[120vw] rounded-full bg-[radial-gradient(circle,var(--accent-soft)_0%,transparent_65%)] blur-2xl" />

      <header className="relative mx-auto flex max-w-[1180px] items-center justify-between gap-3 px-4 pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-8">
        <Link href="/" aria-label="Clipo, página inicial">
          <Logo size={24} />
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Principal">
          <a href="#como-funciona" className="hidden px-3 py-2 text-sm text-ink-3 hover:text-ink md:inline">
            Como funciona
          </a>
          <a href="#google" className="hidden px-3 py-2 text-sm text-ink-3 hover:text-ink md:inline">
            Privacidade
          </a>
          <Link href="/assinar" className="hidden px-3 py-2 text-sm text-ink-3 hover:text-ink sm:inline">
            Planos
          </Link>
          <Link href="/login" className="btn btn-ghost btn-sm">
            Entrar
          </Link>
        </nav>
      </header>

      <main>
        {/* hero */}
        <section className="relative mx-auto grid max-w-[1180px] items-center gap-10 px-4 pb-16 pt-12 sm:px-8 md:grid-cols-[1.1fr_1fr] md:pt-20">
          <div className="min-w-0 animate-fade-up">
            <span className="chip mb-5 border-accent/25 bg-accent-soft text-accent">
              <Sparkle weight="fill" className="size-3.5" /> Cortes com IA para criadores
            </span>
            <h1 className="text-[2.4rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[3.4rem] lg:text-[3.9rem]">
              Um vídeo bruto. <span className="accent-serif text-butter">Uma semana</span> de cortes.
            </h1>
            <p className="mt-5 max-w-xl text-[1.05rem] leading-relaxed text-ink-2">
              O Clipo transforma vídeos longos em cortes curtos para TikTok, Reels e Shorts: encontra os melhores ganchos, corta, legenda, enquadra e publica nas suas redes.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/login?teste=1" className="btn btn-primary btn-lg">
                Criar conta grátis <ArrowRight weight="bold" className="size-4" />
              </Link>
              <Link href="/login" className="btn btn-ghost btn-lg">
                Já tenho conta
              </Link>
            </div>
            <p className="mt-4 text-sm text-ink-4">Teste grátis por 24 horas, sem cartão. Depois, planos a partir de {brl(Math.min(...PLANS.map((p) => p.price)))}/mês.</p>
          </div>
          <div className="min-w-0">
            <ClipFan />
          </div>
        </section>

        {/* how it works */}
        <section id="como-funciona" className="mx-auto max-w-[1180px] scroll-mt-6 px-4 py-14 sm:px-8">
          <p className="eyebrow mb-3">Como funciona</p>
          <h2 className="max-w-2xl text-[1.9rem] font-bold leading-[1.05] tracking-[-0.04em] sm:text-[2.4rem]">Do vídeo longo ao post pronto em três passos</h2>
          <ol className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="card p-6">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent">
                    <s.icon weight="bold" className="size-5" />
                  </span>
                  <span className="text-sm font-semibold text-ink-4">Passo {i + 1}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold tracking-[-0.02em]">{s.title}</h3>
                <p className="mt-2 leading-relaxed text-ink-3">{s.text}</p>
              </li>
            ))}
          </ol>
          <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <li key={f.title} className="card p-5">
                <f.icon weight="duotone" className="size-6 text-butter" />
                <h3 className="mt-3 font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-3">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* how the Google / YouTube authorization is used (what the OAuth verification reviewers read) */}
        <section id="google" className="mx-auto max-w-[1180px] scroll-mt-6 px-4 py-14 sm:px-8">
          <div className="card grid grid-cols-1 gap-8 p-6 sm:p-10 lg:grid-cols-[1fr_1.1fr]">
            <div>
              <p className="eyebrow mb-3">Sua conta, suas regras</p>
              <h2 className="text-[1.8rem] font-bold leading-[1.05] tracking-[-0.04em] sm:text-[2.2rem]">Como o Clipo usa sua Conta Google e o YouTube</h2>
              <p className="mt-4 leading-relaxed text-ink-2">
                Conectar o YouTube é opcional. Você só autoriza quando quer publicar seus cortes no seu canal, pela página oficial de login do Google. Sua senha nunca passa pelo Clipo.
              </p>
            </div>
            <ul className="space-y-5">
              <li className="flex gap-3">
                <UploadSimple weight="bold" className="mt-0.5 size-5 shrink-0 text-accent" />
                <p className="text-ink-2">
                  <strong className="text-ink">Enviar vídeos ao seu canal</strong> (permissão <code className="text-[0.85em]">youtube.upload</code>): o Clipo envia apenas os cortes que você escolhe publicar, com o título e a descrição que você revisou, na hora ou no horário agendado.
                </p>
              </li>
              <li className="flex gap-3">
                <ShieldCheck weight="bold" className="mt-0.5 size-5 shrink-0 text-accent" />
                <p className="text-ink-2">
                  <strong className="text-ink">Ver o nome e a foto do canal</strong> (permissão <code className="text-[0.85em]">youtube.readonly</code>): para mostrar em Conexões qual canal está conectado e o número de inscritos. O Clipo não lê seus vídeos, comentários nem mensagens.
                </p>
              </li>
              <li className="flex gap-3">
                <LockKey weight="bold" className="mt-0.5 size-5 shrink-0 text-accent" />
                <p className="text-ink-2">
                  <strong className="text-ink">Seus dados ficam protegidos</strong>: as autorizações ficam criptografadas nos nossos servidores, nunca são vendidas, usadas para anúncios ou para treinar IA. Você revoga o acesso quando quiser em Conexões ou nas{" "}
                  <a href="https://myaccount.google.com/permissions" className="font-medium text-ink underline decoration-accent underline-offset-4" rel="noopener noreferrer" target="_blank">
                    permissões da sua Conta Google
                  </a>
                  .
                </p>
              </li>
            </ul>
            <p className="text-sm leading-relaxed text-ink-3 lg:col-span-2">
              O Clipo usa os Serviços de API do YouTube e segue os{" "}
              <a href="https://www.youtube.com/t/terms" className="underline underline-offset-4 hover:text-ink" rel="noopener noreferrer" target="_blank">
                Termos de Serviço do YouTube
              </a>{" "}
              e a{" "}
              <a href="https://policies.google.com/privacy" className="underline underline-offset-4 hover:text-ink" rel="noopener noreferrer" target="_blank">
                Política de Privacidade do Google
              </a>
              . O uso das informações recebidas das APIs do Google segue a Política de Dados do Usuário dos Serviços de API do Google, incluindo os requisitos de Uso Limitado. Detalhes na nossa{" "}
              <Link href="/privacidade" className="font-medium text-ink underline decoration-accent underline-offset-4">
                Política de privacidade
              </Link>
              .
            </p>
          </div>
        </section>

        {/* plans */}
        <section className="mx-auto max-w-[1180px] px-4 py-14 sm:px-8">
          <p className="eyebrow mb-3">Planos</p>
          <h2 className="text-[1.9rem] font-bold leading-[1.05] tracking-[-0.04em] sm:text-[2.4rem]">Comece grátis. Assine quando fizer sentido.</h2>
          <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
            {PLANS.map((p) => (
              <li key={p.id} className={p.highlight ? "card border-accent/40 p-6" : "card p-6"}>
                <h3 className="text-lg font-semibold">{p.name}</h3>
                <p className="mt-1 text-sm text-ink-3">{p.pitch}</p>
                <p className="mt-4 text-[2rem] font-bold tracking-[-0.03em]">
                  {brl(p.price)}
                  <span className="text-base font-medium text-ink-4">/mês</span>
                </p>
                <p className="mt-2 text-sm text-ink-3">
                  {p.hours} horas de vídeo por mês · {p.accounts === 1 ? "1 conta conectada" : `${p.accounts} contas conectadas`}
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/assinar" className="btn btn-soft">
              Ver todos os detalhes dos planos
            </Link>
            <Link href="/login?teste=1" className="btn btn-ghost">
              Testar grátis por 24 horas
            </Link>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-[1180px] border-t border-line px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-8 sm:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Logo size={20} />
            <p className="mt-3 max-w-xs text-sm text-ink-4">Cortes curtos com IA a partir dos seus vídeos longos. Feito no Brasil.</p>
          </div>
          <nav aria-label="Rodapé" className="grid grid-cols-2 gap-x-10 gap-y-2 text-sm">
            <Link href="/login?teste=1" className="text-ink-3 hover:text-ink">Criar conta</Link>
            <Link href="/termos" className="text-ink-3 hover:text-ink">Termos de uso</Link>
            <Link href="/login" className="text-ink-3 hover:text-ink">Entrar</Link>
            <Link href="/privacidade" className="text-ink-3 hover:text-ink">Política de privacidade</Link>
            <Link href="/assinar" className="text-ink-3 hover:text-ink">Planos</Link>
            {supportUrl && <a href={supportUrl} className="text-ink-3 hover:text-ink">Suporte</a>}
          </nav>
        </div>
        <p className="mt-8 text-xs text-ink-4">
          © {year} Clipo{supportEmail && (
            <>
              {" "}· Contato: <a href={`mailto:${supportEmail}`} className="hover:text-ink-2">{supportEmail}</a>
            </>
          )}
        </p>
      </footer>
    </div>
  );
}
