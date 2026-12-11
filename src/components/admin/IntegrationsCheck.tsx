"use client";

import { useState } from "react";
import { CheckCircle, Circle, Copy, WarningCircle, XCircle } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

type Check = { name: string; state: "ok" | "erro" | "aviso" | "pendente"; detail: string };
type Report = { platform: string; label: string; enabled: boolean; listed: boolean; variables: { name: string; present: boolean; cleaned: boolean; length: number }[]; redirectUri: string; console: string; checks: Check[] };
type Result = { origin: string; originFromEnv: boolean; cronSecret?: boolean; lastBeat?: string | null; schedulerMode?: string; commit?: string | null; branch?: string | null; socialDirect: string[]; tokenKey: boolean; scheduler: boolean; reports: Report[] };

const ICON = {
  ok: <CheckCircle weight="fill" className="size-4 shrink-0 text-mint" />,
  erro: <XCircle weight="fill" className="size-4 shrink-0 text-danger" />,
  aviso: <WarningCircle weight="fill" className="size-4 shrink-0 text-butter" />,
  pendente: <Circle className="size-4 shrink-0 text-ink-4" />,
};

/** Administrators: checks each official integration with the network itself (nothing is published). */
export function IntegrationsCheck() {
  const [r, setR] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const res = await fetch("/api/admin/social-check", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as (Result & { error?: string }) | null;
    setBusy(false);
    if (!res?.ok || !j || j.error) return setError(j?.error ?? "Não foi possível executar o diagnóstico.");
    setError(null);
    setR(j);
  }

  return (
    <section className="card mt-4 p-5 sm:p-6" data-testid="integrations-check">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Integrações oficiais: diagnóstico</h2>
          <p className="text-xs text-ink-4">Confere credenciais e URIs de redirecionamento com cada rede. Não publica nada e não mostra segredos.</p>
        </div>
        <button type="button" disabled={busy} onClick={() => void run()} className="btn btn-soft btn-sm">
          {busy ? "Verificando…" : r ? "Verificar de novo" : "Verificar integrações"}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      {r && (
        <div className="mt-4 space-y-4 text-sm">
          <p className="text-xs text-ink-3">
            Domínio usado nos retornos: <span className="font-mono">{r.origin}</span> {r.originFromEnv ? "(SOCIAL_OAUTH_ORIGIN)" : "(domínio desta página; defina SOCIAL_OAUTH_ORIGIN)"} · SOCIAL_DIRECT:{" "}
            <span className="font-mono">{r.socialDirect.join(",") || "vazio"}</span> · SOCIAL_TOKEN_KEY: {r.tokenKey ? "definida" : "não definida"} · agendador: {r.scheduler ? "ligado" : "desligado"} ({r.schedulerMode ?? "?"}; CRON_SECRET: {r.cronSecret ? "definida" : "não definida"}; última chamada: {r.lastBeat ? new Date(r.lastBeat).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nenhuma"})
            {r.commit ? <> · versão em execução: <span className="font-mono">{r.branch ? `${r.branch}@` : ""}{r.commit}</span> (variáveis salvas depois deste deploy só valem após um novo deploy)</> : null}
          </p>
          {r.reports.map((p) => (
            <div key={p.platform} className="rounded-2xl border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {p.label}{" "}
                  <span className={cn("ml-1 text-xs font-medium", p.enabled ? "text-mint" : "text-ink-4")}>{p.enabled ? "ativa" : p.listed ? "listada, sem credenciais" : "desativada (Zernio)"}</span>
                </p>
                {p.console && (
                  <a href={p.console} target="_blank" rel="noopener" className="text-xs font-semibold underline">
                    Abrir painel da rede
                  </a>
                )}
              </div>
              <p className="mt-2 flex items-center gap-2 text-xs text-ink-3">
                URI de redirecionamento: <span className="font-mono break-all">{p.redirectUri}</span>
                <button type="button" aria-label="Copiar URI" className="btn btn-soft btn-icon" onClick={() => void navigator.clipboard.writeText(p.redirectUri)}>
                  <Copy className="size-3.5" />
                </button>
              </p>
              <p className="mt-1 text-xs text-ink-4">
                {p.variables.map((x) => `${x.name}: ${x.present ? `definida (${x.length} caracteres)` : "ausente"}`).join(" · ")}
              </p>
              <ul className="mt-2 space-y-1.5">
                {p.checks.map((c, i) => (
                  <li key={i} className="flex gap-2 text-xs">
                    {ICON[c.state]}
                    <span>
                      <span className="font-medium text-ink-2">{c.name}:</span> <span className="text-ink-3">{c.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
