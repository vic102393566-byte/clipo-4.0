"use client";

import { useCallback, useEffect, useState } from "react";
import { FeedbackPanel } from "./FeedbackPanel";
import { IntegrationsCheck } from "./IntegrationsCheck";
import { SocialPanel } from "./SocialPanel";
import { StoragePanel } from "./StoragePanel";
import { ArrowsClockwise, CheckCircle, Lightning, ShieldCheck, UserPlus, Warning, XCircle } from "@phosphor-icons/react";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";

type Member = {
  email: string;
  name?: string;
  status: string;
  plan?: string;
  source: string;
  updatedAt: string;
  history: { at: string; event: string; status: string; note?: string }[];
  usage?: { seconds: number; limitSeconds: number; costUsd: number; plan: string; accounts?: number; legacy?: boolean; resolution?: string };
};
type Log = { id: string; at: string; event: string; email: string | null; result: string; detail?: string };

const STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: "Ativa", cls: "bg-mint-soft text-mint" },
  past_due: { label: "Em atraso", cls: "bg-butter-soft text-butter" },
  canceled: { label: "Cancelada", cls: "bg-surface-3 text-ink-3" },
  refunded: { label: "Reembolsada", cls: "bg-danger-soft text-danger" },
  chargeback: { label: "Chargeback", cls: "bg-danger-soft text-danger" },
};

const EVENTS = [
  { id: "purchase_approved", label: "Compra aprovada" },
  { id: "subscription_renewed", label: "Renovação" },
  { id: "subscription_renewal_refused", label: "Renovação recusada" },
  { id: "subscription_canceled", label: "Cancelamento" },
  { id: "refund", label: "Reembolso" },
  { id: "chargeback", label: "Chargeback" },
];

export function AdminView() {
  const toast = useToast();
  const [data, setData] = useState<{ members: Member[]; logs: Log[]; store: string } | null>(null);
  const [email, setEmail] = useState("");
  const [event, setEvent] = useState("purchase_approved");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/admin/members");
    if (r.ok) setData(await r.json());
  }, []);
  useEffect(() => {
    // first load after mount (a microtask: no state change inside the effect body)
    void Promise.resolve().then(load);
  }, [load]);

  async function act(action: "grant" | "revoke" | "simulate", target = email) {
    setBusy(true);
    const r = await fetch("/api/admin/members", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: target, action, event }) });
    const res = (await r.json().catch(() => ({}))) as { error?: string; simulated?: boolean };
    setBusy(false);
    if (!r.ok) return toast({ title: "Não deu certo", body: res.error, tone: "error" });
    toast({
      title: action === "simulate" ? "Evento processado" : action === "grant" ? "Acesso liberado" : "Acesso revogado",
      body: res.simulated ? `${target} · simulação da demonstração, nada foi gravado` : target,
    });
    void load();
  }

  const members = data?.members ?? [];
  const active = members.filter((m) => m.status === "active").length;

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2 flex items-center gap-1.5">
            <ShieldCheck weight="fill" className="size-3.5 text-accent" /> Painel do dono
          </p>
          <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">Membros e pagamentos</h1>
          <p className="mt-2 text-ink-3">Quem entra é decidido pelos eventos da Cakto. Aqui você confere, simula e libera manualmente.</p>
        </div>
        <button type="button" onClick={load} className="btn btn-soft btn-sm self-start">
          <ArrowsClockwise className="size-4" /> Atualizar
        </button>
      </header>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Kpi label="Assinaturas ativas" value={active} />
        <Kpi label="Total de membros" value={members.length} />
        <Kpi label="Eventos recebidos" value={data?.logs.length ?? 0} />
      </div>

      <StoragePanel />
      <IntegrationsCheck />
      <SocialPanel />
      <FeedbackPanel />

      <section className="card mt-4 p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <Lightning weight="fill" className="size-4 text-butter" /> Simular evento da Cakto
        </h2>
        <p className="text-sm text-ink-3">Teste o fluxo completo: aprove uma compra e entre com esse e-mail; depois reembolse e veja o acesso cair.</p>
        <div className="mt-4 grid gap-2 md:grid-cols-[1fr_220px_auto_auto]">
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@email.com" type="email" className="input" />
          <select value={event} onChange={(e) => setEvent(e.target.value)} className="input">
            {EVENTS.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
          <button type="button" disabled={!email || busy} onClick={() => act("simulate")} className="btn btn-primary">
            Enviar evento
          </button>
          <button type="button" disabled={!email || busy} onClick={() => act("grant")} className="btn btn-ghost">
            <UserPlus className="size-4" /> Liberar manual
          </button>
        </div>
      </section>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <section className="card overflow-hidden">
          <h2 className="p-5 pb-3 font-semibold sm:p-6 sm:pb-3">Membros</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-4">
                  <th className="px-5 py-2 font-medium sm:px-6">E-mail</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Plano · uso no mês</th>
                  <th className="px-3 py-2 font-medium">Último evento</th>
                  <th className="px-5 py-2 font-medium sm:px-6" />
                </tr>
              </thead>
              <tbody>
                {members.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-6 py-10 text-center text-ink-3">
                      Nenhum membro ainda. Simule uma compra aprovada acima.
                    </td>
                  </tr>
                )}
                {members.map((m) => (
                  <tr key={m.email} className="border-t border-line">
                    <td className="px-5 py-3 sm:px-6">
                      <p className="font-medium">{m.email}</p>
                      {m.name && <p className="text-xs text-ink-4">{m.name}</p>}
                    </td>
                    <td className="px-3 py-3">
                      <span className={cn("rounded-full px-2 py-1 text-xs font-semibold", STATUS[m.status]?.cls)}>{STATUS[m.status]?.label ?? m.status}</span>
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-3">
                      <p className="font-medium text-ink-2">{m.usage?.plan ?? m.plan ?? "—"}</p>
                      {m.usage && (
                        <p className="font-mono" title="Custo se a transcrição estivesse no plano pago da Groq (US$ 0,04 por hora)">
                          {(m.usage.seconds / 3600).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h de {m.usage.limitSeconds / 3600}h · ≈ US$ {m.usage.costUsd.toFixed(2)}
                        </p>
                      )}
                      {m.usage?.accounts !== undefined && (
                        <p title={m.usage.legacy ? "Assinou antes dos limites atuais: mantém as contas contratadas" : undefined}>
                          {m.usage.accounts} {m.usage.accounts === 1 ? "conta" : "contas"} · até {m.usage.resolution}
                          {m.usage.legacy && <span className="ml-1 text-butter">· condição anterior</span>}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-3">
                      {m.history[0]?.event} · {new Date(m.updatedAt).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="px-5 py-3 text-right sm:px-6">
                      {m.status === "active" ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => act("revoke", m.email)} disabled={m.email.includes("•")}>
                          Revogar
                        </button>
                      ) : (
                        <button type="button" className="btn btn-soft btn-sm" onClick={() => act("grant", m.email)} disabled={m.email.includes("•")}>
                          Liberar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-semibold">Log de webhooks</h2>
          <p className="text-sm text-ink-3">Para resolver o “paguei e não liberou” em segundos</p>
          <ul className="mt-4 space-y-2">
            {(data?.logs ?? []).length === 0 && <li className="rounded-2xl border border-dashed border-line-3 p-5 text-center text-sm text-ink-3">Nenhum evento recebido ainda.</li>}
            {(data?.logs ?? []).slice(0, 14).map((l) => {
              const ok = l.result.startsWith("member_");
              const bad = l.result === "invalid_secret" || l.result === "missing_email";
              return (
                <li key={l.id} className="flex items-start gap-3 rounded-xl bg-surface-2/50 p-3 text-sm">
                  {ok ? <CheckCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-mint" /> : bad ? <XCircle weight="fill" className="mt-0.5 size-4 shrink-0 text-danger" /> : <Warning weight="fill" className="mt-0.5 size-4 shrink-0 text-ink-4" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{l.event}</p>
                    <p className="truncate text-xs text-ink-4">
                      {l.email ?? "sem e-mail"} · {l.result}
                    </p>
                    {l.detail && <p className="mt-1 break-words text-[11px] text-ink-4">{l.detail}</p>}
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-ink-4">{new Date(l.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-xs text-ink-4">Armazenamento: {data?.store === "postgres" ? "Postgres" : "arquivo local (configure o banco para produção)"}</p>
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-ink-3">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold tracking-[-0.04em]">{value}</p>
    </div>
  );
}
