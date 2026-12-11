"use client";

import { useEffect, useState } from "react";

type Report = {
  provider: "r2" | "blob" | null;
  capBytes: number;
  stored: number;
  reserved: number;
  objects: number;
  uploading: number;
  capShare: number;
  level: string;
  ops: { month: string; classA: number; classB: number; classAShare: number; classBShare: number; level: string; note: string };
  check?: { ok: boolean; error?: string };
  idleTrials?: { members: number; bytes: number } | null;
};

const gb = (b: number) => `${(b / 1024 ** 3).toFixed(2)} GB`;
const pct = (x: number) => `${(x * 100).toFixed(x < 0.01 ? 2 : 0)}%`;
const tone = (level: string) => (level === "crítico" ? "text-red-500" : level === "atenção" ? "text-amber-500" : "text-emerald-500");

/** Cloud storage usage against the safety cap and the R2 free tier (admins only). */
export function StoragePanel() {
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(check = false) {
    setBusy(true);
    const res = await fetch(`/api/admin/storage${check ? "?check=1" : ""}`).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError("Não foi possível ler o armazenamento.");
    setError(null);
    setR((await res.json()) as Report);
  }
  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, []);

  return (
    <section className="card mt-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Armazenamento na nuvem</h2>
        <button type="button" disabled={busy} onClick={() => void load(true)} className="btn btn-soft btn-sm">
          Testar conexão
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
      {r && (
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <p className="text-ink-3">Provedor</p>
            <p className="font-semibold">{r.provider === "r2" ? "Cloudflare R2 (privado)" : r.provider === "blob" ? "Vercel Blob" : "Não configurado"}</p>
          </div>
          <div>
            <p className="text-ink-3">Uso (limite de segurança {gb(r.capBytes)})</p>
            <p className={`font-semibold ${tone(r.level)}`}>
              {gb(r.stored)} salvos + {gb(r.reserved)} em envio · {pct(r.capShare)} · {r.level}
            </p>
            <p className="text-xs text-ink-4">
              {r.objects} arquivos · {r.uploading} envios em andamento
            </p>
          </div>
          <div>
            <p className="text-ink-3">Operações em {r.ops.month}</p>
            <p className={`font-semibold ${tone(r.ops.level)}`}>
              A: {r.ops.classA.toLocaleString("pt-BR")} ({pct(r.ops.classAShare)}) · B: {r.ops.classB.toLocaleString("pt-BR")} ({pct(r.ops.classBShare)})
            </p>
            <p className="text-xs text-ink-4">{r.ops.note}</p>
          </div>
          {r.idleTrials && r.idleTrials.members > 0 && (
            <p className="text-xs text-ink-3 sm:col-span-3" data-testid="idle-trials">
              {gb(r.idleTrials.bytes)} ainda ocupados por {r.idleTrials.members} {r.idleTrials.members === 1 ? "teste grátis encerrado" : "testes grátis encerrados"} há mais de 7 dias, sem assinatura. Nada é apagado automaticamente.
            </p>
          )}
          {r.check && (
            <p className={`sm:col-span-3 ${r.check.ok ? "text-emerald-500" : "text-red-500"}`}>
              {r.check.ok ? "Conexão com o R2 funcionando." : `Conexão com o R2 falhou: ${r.check.error}`}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
