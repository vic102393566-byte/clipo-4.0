"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowSquareOut, CheckCircle, Info, LockKey, ShieldCheck, SignOut, WarningCircle } from "@phosphor-icons/react";
import { BrandLogo, brandOf, PLATFORM_NAMES } from "@/components/ui/BrandLogo";
import { useToast } from "@/components/ui/Toast";
import { cn, fmt } from "@/lib/utils";
import { KIND_TITLE, type SocialErrorKind } from "@/lib/social-errors";
import { networkStatus, type NetworkStage, type NetworkStatus } from "@/lib/network-status";

type Account = { id: string; platform: string; username: string; name: string; avatar: string | null; followers: number | null; healthy: boolean; sandbox?: boolean; alsoIds?: string[] };

// order: what works first; the state of each one comes from the server (lib/network-status.ts)
const NETS: { id: string; what: string }[] = [
  { id: "youtube", what: "Publica e agenda Shorts e vídeos" },
  { id: "instagram", what: "Publica e agenda Reels (conta profissional)" },
  { id: "facebook", what: "Publica e agenda Reels da sua Página" },
  { id: "tiktok", what: "Publica vídeos" },
  { id: "linkedin", what: "Publica vídeos nativos" },
  { id: "twitter", what: "Publica vídeos no X" },
  { id: "threads", what: "Publica vídeos no Threads" },
  { id: "pinterest", what: "Publica Pins em vídeo" },
  { id: "kwai", what: "Sem API pública de publicação" },
];

const STAGE_TONE: Record<NetworkStage, string> = {
  tested: "bg-mint-soft text-mint",
  beta: "bg-accent-soft text-accent",
  review: "bg-butter/15 text-ink-2",
  untested: "bg-butter/15 text-ink-2",
  soon: "bg-surface-3 text-ink-3",
  unavailable: "bg-surface-3 text-ink-4",
};

export function ConnectionsView() {
  const toast = useToast();
  const router = useRouter();
  const search = useSearchParams();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  type Usage = { limit?: number | null; plan?: string; used?: number; remaining?: number | null; overLimit?: string[]; partial?: boolean };
  const [state, setState] = useState<({ configured: boolean; demo: boolean; error?: string; networks?: Record<string, NetworkStatus>; tiktokSandbox?: boolean; tiktokOfficial?: boolean } & Usage) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/social/accounts", { cache: "no-store" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as ({ configured?: boolean; demo?: boolean; accounts?: Account[]; error?: string; networks?: Record<string, NetworkStatus>; tiktokSandbox?: boolean; tiktokOfficial?: boolean } & Usage) | null;
    if (!r?.ok) {
      setState({ configured: true, demo: false, error: j?.error ?? "Não consegui falar com as redes agora.", tiktokSandbox: j?.tiktokSandbox === true, tiktokOfficial: j?.tiktokOfficial === true });
      setAccounts([]);
      return;
    }
    setState({ configured: !!j?.configured, demo: !!j?.demo, networks: j?.networks, limit: j?.limit, plan: j?.plan, used: j?.used, remaining: j?.remaining, overLimit: j?.overLimit ?? [], partial: !!j?.partial, tiktokSandbox: j?.tiktokSandbox === true, tiktokOfficial: j?.tiktokOfficial === true });
    setAccounts(j?.accounts ?? []);
  }, []);

  useEffect(() => {
    // first load after mount (a microtask: no state change inside the effect body)
    void Promise.resolve().then(load);
  }, [load]);

  // back from the network's login page
  useEffect(() => {
    const err = search.get("erro");
    if (err) {
      const net = PLATFORM_NAMES[search.get("rede") ?? ""] ?? "a rede";
      const why: Record<string, string> = {
        limite: "Seu plano já está no limite de contas conectadas. Desconecte uma conta ou faça upgrade em Planos.",
        outra_conta: `Essa conta do ${net} já está conectada em outra conta do Clipo.`,
        cancelado:
          search.get("rede") === "instagram" || search.get("rede") === "facebook"
            ? `A conexão com ${net} foi cancelada ou não foi liberada pela Meta. Enquanto a Meta não aprova o app do Clipo, só contas cadastradas como testadoras conseguem conectar; você pode exportar o corte e publicar pelo app.`
            : `A conexão com ${net} foi cancelada.`,
        permissao: `Para publicar, autorize todas as permissões pedidas pelo ${net}.`,
        sem_canal: "Essa conta Google não tem canal do YouTube. Crie o canal e conecte de novo.",
        sem_instagram: "Nenhum Instagram profissional (criador ou empresa) vinculado a uma Página do Facebook foi autorizado. No app do Instagram, vincule a conta a uma Página e conecte de novo, marcando a Página na tela da Meta.",
        sem_pagina: "Nenhuma Página do Facebook com permissão de publicar foi autorizada. Conecte de novo e marque a Página na tela da Meta.",
        nenhuma_conta: `Nenhuma conta do ${net} foi encontrada nessa autorização.`,
        sessao: "A conexão expirou ou foi aberta em outra sessão. Tente de novo.",
        indisponivel: "Essa conexão não está disponível no momento.",
        credenciais_app: `A Meta recusou a chave do app do Clipo ao concluir a conexão com ${net}. O administrador precisa conferir a chave secreta do app (Configurações do app → Básico) na Vercel.`,
        retorno: `O endereço de retorno do Clipo não está cadastrado no app da Meta (${net}). O administrador precisa cadastrá-lo nas URIs de redirecionamento.`,
        falha: `A conexão com ${net} foi autorizada, mas o Clipo não conseguiu concluí-la. Tente de novo em alguns minutos.`,
        nao_configurado: `A conexão oficial com ${net} ainda não está configurada nesta versão do Clipo. O administrador precisa concluir a configuração.`,
      };
      // only administrators receive "detalhe" (the network's own reason, without tokens or keys)
      const detail = search.get("detalhe");
      const body = why[err] ?? "Tente de novo em alguns minutos.";
      toast({ title: "Não foi possível conectar", body: detail ? `${body} Detalhe técnico: ${detail}` : body, tone: "error" });
      router.replace("/conexoes");
      return;
    }
    const p = search.get("conectado");
    if (!p) return;
    toast({ title: `${PLATFORM_NAMES[p] ?? p} conectado`, body: "Já dá para publicar e acompanhar as métricas por aqui." });
    router.replace("/conexoes");
    void Promise.resolve().then(load);
  }, [search, router, toast, load]);

  async function connect(platform: string, sandbox = false) {
    setBusy(platform);
    // TikTok Sandbox (administrators): its own route, so the official connection is never involved
    const r = await fetch(sandbox ? "/api/social/tiktok/sandbox" : `/api/social/connect?platform=${platform}`).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { url?: string; error?: string; code?: string; kind?: string; detail?: string } | null;
    if (!r?.ok || !j?.url) {
      setBusy(null);
      const title = KIND_TITLE[(j?.kind as SocialErrorKind) ?? (j?.code === "limit" ? "plano" : "rede")] ?? "Não foi possível conectar";
      // administrators also get the technical cause (missing variables, provider answer)
      const body = j?.error ?? "Não consegui falar com as redes agora. Tente de novo em alguns minutos.";
      return toast({ title, body: j?.detail ? `${body} Detalhe técnico: ${j.detail}` : body, tone: "error" });
    }
    window.location.assign(j.url);
  }

  async function disconnect(a: Account) {
    if (!confirm(`Desconectar ${a.username ? `@${a.username}` : PLATFORM_NAMES[a.platform]}? Posts agendados para essa conta não serão publicados.`)) return;
    setBusy(a.id);
    const r = await fetch(`/api/social/accounts?id=${encodeURIComponent(a.id)}`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    if (!r?.ok) return toast({ title: "Não foi possível desconectar", tone: "error" });
    toast({ title: "Conta desconectada", tone: "info" });
    void load();
  }

  const byNet = (id: string) => (accounts ?? []).filter((a) => a.platform === id);
  const total = accounts?.length ?? 0;
  const locked = state?.demo || state?.configured === false;
  const over = new Set(state?.overLimit ?? []);
  const full = state?.limit != null && state.remaining === 0;
  // until the server answers, the public state (no deployment details) is shown and nothing can be clicked
  const statusOf = (id: string) => state?.networks?.[id] ?? networkStatus(id, { direct: true, admin: false });

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <header className="max-w-2xl">
        <p className="eyebrow mb-2">Plug and play</p>
        <h1 className="text-[2rem] font-bold leading-[1.02] tracking-[-0.045em] sm:text-[2.6rem]">Conexões</h1>
        <p className="mt-2 text-ink-3">
          Clique, entre na rede pela página oficial dela e pronto: o Clipo publica, agenda e mostra as métricas reais de cada conta. Sua senha nunca passa pelo Clipo.
        </p>
      </header>

      <div className="mt-5 flex gap-3 rounded-2xl border border-line bg-surface-2 p-4 text-sm" data-testid="beta-notice">
        <span className="h-fit shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent">Beta</span>
        <p className="text-ink-2">
          O Clipo está em fase Beta. Cada rede abaixo mostra o estado real da integração: algumas ainda aguardam aprovação das plataformas ou validação com mais usuários. Se algo não funcionar como esperado, o corte pode ser exportado e publicado pelo app da rede.
        </p>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Stat
          icon={<CheckCircle weight="fill" className="size-5 text-mint" />}
          label={state?.limit ? `Contas conectadas · plano ${state.plan}` : "Contas conectadas"}
          value={accounts === null ? "…" : state?.limit ? `${total} de ${state.limit} · ${state.remaining ? `pode conectar mais ${state.remaining}` : "limite atingido"}` : String(total)}
        />
        <Stat icon={<ShieldCheck weight="fill" className="size-5 text-accent" />} label="Login" value="OAuth oficial de cada rede" />
        <Stat icon={<LockKey weight="fill" className="size-5 text-butter" />} label="Acesso" value="só publicar e ler métricas" />
      </div>

      {state?.partial && (
        <Notice tone="warn">
          A integração parceira do Clipo não respondeu agora: as contas ligadas a ela aparecem como estavam na última verificação. As redes com integração oficial (como o YouTube) funcionam normalmente.
        </Notice>
      )}
      {state?.demo && (
        <Notice tone="info">
          Esta é a conta de demonstração. Para conectar suas redes de verdade, entre com a conta de assinante.{" "}
          <Link href="/assinar" className="font-semibold underline">
            Ver planos
          </Link>
        </Notice>
      )}
      {state?.configured === false && !state.demo && <Notice tone="warn">A publicação automática não está disponível no momento. Você pode baixar o vídeo e publicar pelo app da rede.</Notice>}
      {state?.error && <Notice tone="warn">{state.error}</Notice>}
      {over.size > 0 && (
        <Notice tone="warn">
          Você tem {total} contas conectadas e o plano {state?.plan} permite {state?.limit}. As contas marcadas como &quot;fora do plano&quot; não publicam: desconecte uma delas ou{" "}
          <Link href="/assinar" className="font-semibold underline">
            faça upgrade
          </Link>
          .
        </Notice>
      )}

      <ul className="mt-6 grid gap-3 md:grid-cols-2">
        {NETS.map((n, i) => {
          const list = byNet(n.id);
          const st = statusOf(n.id);
          return (
            <motion.li key={n.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} className="card p-4">
              <div className="flex items-center gap-4">
                <BrandLogo brand={brandOf(n.id)} size={48} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-semibold">
                    {PLATFORM_NAMES[n.id]}
                    {list.length > 0 && <span className="rounded-full bg-mint-soft px-1.5 py-px text-[10px] font-bold uppercase text-mint">conectado</span>}
                    <span className={cn("rounded-full px-1.5 py-px text-[10px] font-bold uppercase", STAGE_TONE[st.stage])} data-testid={`stage-${n.id}`}>
                      {st.label}
                    </span>
                  </p>
                  <p className="text-xs text-ink-3">{n.what}</p>
                  <p className="mt-0.5 text-[11px] text-ink-4">{st.note}</p>
                </div>
                {st.connectable ? (
                  <button type="button" disabled={locked || accounts === null || busy !== null || full} title={full ? "Limite de contas do seu plano atingido" : undefined} onClick={() => connect(n.id)} className={cn("btn btn-sm shrink-0", list.length ? "btn-ghost" : "btn-primary")}>
                    {busy === n.id ? "Abrindo…" : list.length ? "Adicionar outra" : "Conectar"}
                    {busy !== n.id && <ArrowSquareOut className="size-4" />}
                  </button>
                ) : (
                  <span className="chip shrink-0 text-[11px]" data-testid={`unavailable-${n.id}`}>
                    {st.stage === "review" ? "aguardando aprovação" : st.stage === "soon" ? "em breve" : "exportar e postar"}
                  </span>
                )}
              </div>
              {n.id === "tiktok" && state?.tiktokSandbox && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-accent/40 bg-accent-soft/40 px-3 py-2 text-[11px] text-ink-2" data-testid="tiktok-sandbox-box">
                  <span className="min-w-0 flex-1">
                    <strong className="text-ink">Teste do administrador:</strong> use <strong>Conectar Sandbox</strong> (app Sandbox do TikTok: só contas de teste, publica como “Somente eu”).
                    {" "}O botão “Conectar” acima usa {state?.tiktokOfficial ? "o app oficial do TikTok, não o Sandbox" : "a integração parceira (Zernio), não o Sandbox"}.
                  </span>
                  <button type="button" onClick={() => connect("tiktok", true)} disabled={busy !== null} className="btn btn-primary btn-sm shrink-0" data-testid="connect-tiktok-sandbox">
                    {busy === "tiktok" ? "Abrindo…" : "Conectar Sandbox"}
                  </button>
                </div>
              )}
              {list.length > 0 && (
                <ul className="mt-3 space-y-1.5 border-t border-line pt-3">
                  {list.map((a) => (
                    <li key={a.id} className="flex items-center gap-3">
                      {a.avatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.avatar} alt="" className="size-8 rounded-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        <span className="grid size-8 place-items-center rounded-full bg-surface-3 text-xs font-bold">{(a.username || a.name || "?").slice(0, 1).toUpperCase()}</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {a.username ? `@${a.username.replace(/^@/, "")}` : a.name}
                          {a.sandbox && <span className="ml-1.5 rounded-full bg-butter/15 px-1.5 py-px align-middle text-[10px] font-bold uppercase text-ink-2" data-testid={`sandbox-${a.id}`}>sandbox</span>}
                        </span>
                        {!!a.alsoIds?.length && (
                          <span className="block text-[11px] text-ink-3" data-testid={`merged-${a.id}`}>
                            Conectada também pela integração anterior: aparece e conta uma vez só.
                          </span>
                        )}
                        {a.platform === "facebook" && a.id.startsWith("fb_") && (
                          <span className="block truncate text-[11px] text-ink-4" data-testid={`page-id-${a.id}`}>
                            Página do Facebook · ID {a.id.slice(3)}
                          </span>
                        )}
                        <span className="block text-[11px] text-ink-4">
                          {a.followers !== null ? `${fmt.compact(a.followers)} seguidores` : "métricas chegam em algumas horas"}
                          {!a.healthy && " · precisa reconectar"}
                          {over.has(a.id) && " · fora do plano (não publica)"}
                        </span>
                      </span>
                      {!a.healthy && <WarningCircle weight="fill" className="size-4 text-butter" />}
                      {!a.healthy && (a.sandbox ? state?.tiktokSandbox : st.connectable || st.stage === "review") && (
                        // renews the same account: allowed even with the plan full
                        <button type="button" onClick={() => connect(n.id, a.sandbox === true)} disabled={busy !== null || locked} className="btn btn-primary btn-sm" data-testid={`reconnect-${a.id}`}>
                          {busy === n.id ? "Abrindo…" : "Reconectar"}
                        </button>
                      )}
                      <button type="button" onClick={() => disconnect(a)} disabled={busy !== null} className="btn btn-soft btn-icon btn-sm" aria-label="Desconectar" title="Desconectar">
                        <SignOut className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </motion.li>
          );
        })}
      </ul>

      <p className="mt-6 flex items-start gap-2 text-xs text-ink-4">
        <Info className="mt-0.5 size-4 shrink-0" />
        Instagram precisa ser conta profissional (criador ou empresa), e o Facebook publica em Páginas. No TikTok, você escolhe quem pode ver cada vídeo antes de publicar. A conexão usa a integração oficial de cada rede — você pode revogar o acesso a qualquer momento aqui ou nas configurações da própria rede.
      </p>
    </div>
  );
}

function Notice({ tone, children }: { tone: "info" | "warn"; children: React.ReactNode }) {
  return (
    <div className={cn("mt-4 flex gap-3 rounded-2xl border p-4 text-sm", tone === "warn" ? "border-warning/30 bg-[color-mix(in_oklab,var(--warning)_10%,transparent)]" : "border-line bg-surface-2")}>
      <Info weight="fill" className={cn("mt-0.5 size-4 shrink-0", tone === "warn" ? "text-warning" : "text-ink-3")} />
      <p className="text-ink-2">{children}</p>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className="grid size-10 place-items-center rounded-xl bg-surface-2">{icon}</span>
      <div>
        <p className="text-xs text-ink-3">{label}</p>
        <p className="font-semibold">{value}</p>
      </div>
    </div>
  );
}
