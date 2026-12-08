"use client";

import { useState } from "react";

type Owner = { email: string; role: string; plan: string | null; limit: number | null; status: string | null };
type Row = { id: string; name: string; externalId: string | null; accounts: number; billable: number; kind: string; owner: Owner | null; flags: string[] };
type Report = {
  workspace: { profiles: number; accounts: number; billable: number; needsReconnection: number; disabled: number; freeAccounts: number; overFree: boolean };
  cost: { usdMonth: number; note: string };
  profiles: Row[];
  unassigned: { id: string; platform: string; username: string }[];
  findings: string[];
};

/** Read-only audit of the social integration (admins only). Loads on demand: it lists every profile. */
export function SocialPanel() {
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    const res = await fetch("/api/admin/social", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as (Report & { error?: string; detail?: string }) | null;
    setBusy(false);
    if (!res?.ok || !j || j.error) return setError([j?.error ?? "Não foi possível ler a integração de redes.", j?.detail].filter(Boolean).join(" — "));
    setError(null);
    setR(j);
  }

  return (
    <section className="card mt-4 p-5 sm:p-6" data-testid="social-audit">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Redes sociais (Zernio): contas e limite</h2>
          <p className="text-xs text-ink-4">Somente leitura. Nada é desconectado daqui.</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()} className="btn btn-soft btn-sm">
          {busy ? "Lendo…" : r ? "Atualizar" : "Auditar contas"}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
      {r && (
        <div className="mt-3 space-y-3 text-sm">
          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <p className="text-ink-3">Contas cobráveis (todo o workspace)</p>
              <p className={`font-semibold ${r.workspace.overFree ? "text-amber-500" : "text-emerald-500"}`}>
                {r.workspace.billable} · {r.workspace.freeAccounts} gratuitas
              </p>
            </div>
            <div>
              <p className="text-ink-3">Perfis</p>
              <p className="font-semibold">{r.workspace.profiles}</p>
            </div>
            <div>
              <p className="text-ink-3">Precisam reconectar / desativadas</p>
              <p className="font-semibold">
                {r.workspace.needsReconnection} / {r.workspace.disabled}
              </p>
            </div>
            <div>
              <p className="text-ink-3">Custo estimado (com cartão)</p>
              <p className="font-semibold">US$ {r.cost.usdMonth.toFixed(2)}/mês</p>
            </div>
          </div>
          <p className="text-xs text-ink-4">{r.cost.note}</p>
          {r.findings.map((f) => (
            <p key={f} className="rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
              {f}
            </p>
          ))}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-ink-4">
                <tr>
                  <th className="py-1 pr-3">Perfil</th>
                  <th className="py-1 pr-3">Dono</th>
                  <th className="py-1 pr-3">Plano</th>
                  <th className="py-1 pr-3">Contas</th>
                  <th className="py-1">Alertas</th>
                </tr>
              </thead>
              <tbody>
                {r.profiles.map((p) => (
                  <tr key={p.id} className="border-t border-line align-top">
                    <td className="py-1.5 pr-3">
                      {p.name}
                      <span className="block text-ink-4">{p.kind}</span>
                    </td>
                    <td className="py-1.5 pr-3">{p.owner?.email ?? "—"}</td>
                    <td className="py-1.5 pr-3">{p.owner?.plan ?? "—"}</td>
                    <td className="py-1.5 pr-3">
                      {p.billable}
                      {p.owner?.limit != null ? ` de ${p.owner.limit}` : ""}
                    </td>
                    <td className="py-1.5 text-ink-3">{p.flags.join(" · ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.unassigned.length > 0 && <p className="text-xs text-ink-3">Sem perfil identificado: {r.unassigned.map((a) => `${a.platform} ${a.username}`).join(", ")}</p>}
        </div>
      )}
    </section>
  );
}
