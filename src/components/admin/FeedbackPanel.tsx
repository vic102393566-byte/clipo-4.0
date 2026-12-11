"use client";

import { useEffect, useState } from "react";
import { ChatCircleText } from "@phosphor-icons/react";

type Summary = {
  since: string;
  events: number;
  ratings: { up: number; down: number };
  ratingByStyle: Record<string, { up: number; down: number }>;
  review: Record<string, number>;
  exports: number;
  styles: [string, number][];
  presets: [string, number][];
  modes: [string, number][];
  adjustments: { trim: number; cuts: number; splits: number; words: number; framing: number; hook: number; none: number };
  errors: [string, number][];
};

const ERROR_LABEL: Record<string, string> = { network: "conexão", memory: "memória", storage: "espaço", permission: "permissão", format: "formato", canceled: "cancelado", limit: "limite", other: "outro" };
const STAGE_LABEL: Record<string, string> = { process: "processamento", export: "exportação", import: "importação", publish: "publicação" };
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "—");

/** Anonymous feedback of the Beta (admins only): the base for manual improvements of the engine. */
export function FeedbackPanel() {
  const [s, setS] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/admin/feedback", { cache: "no-store" })
      .then(async (r) => (r.ok ? setS((await r.json()) as Summary) : setError("Não foi possível ler o feedback.")))
      .catch(() => setError("Não foi possível ler o feedback."));
  }, []);

  const list = (rows: [string, number][], label = (k: string) => k) =>
    rows.length ? (
      <ul className="space-y-1">
        {rows.slice(0, 6).map(([k, n]) => (
          <li key={k} className="flex justify-between gap-3">
            <span className="truncate">{label(k)}</span>
            <span className="font-mono text-ink-3">{n}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-ink-4">Sem dados ainda.</p>
    );

  return (
    <section className="card mt-4 p-5 sm:p-6" data-testid="feedback-panel">
      <h2 className="flex items-center gap-2 font-semibold">
        <ChatCircleText weight="fill" className="size-4 text-accent" /> Feedback anônimo do motor de edição
      </h2>
      <p className="mt-1 text-xs text-ink-4">
        Últimos 90 dias. Sem vídeos, áudios, transcrições, textos ou identificação dos membros. Serve para decidir melhorias manuais: nada aqui altera o motor automaticamente.
      </p>
      {error && <p className="mt-3 text-sm text-ink-3">{error}</p>}
      {s && (
        <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-3">Avaliações dos cortes</p>
            <p>
              👍 {s.ratings.up} · 👎 {s.ratings.down} <span className="text-ink-4">({pct(s.ratings.up, s.ratings.up + s.ratings.down)} positivas)</span>
            </p>
            <p className="mt-2 mb-1 text-xs font-semibold text-ink-3">Revisão</p>
            <p>
              aprovados {s.review.approved ?? 0} · rejeitados {s.review.rejected ?? 0} · excluídos {s.review.deleted ?? 0}
            </p>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-3">Estilos exportados ({s.exports})</p>
            {list(s.styles)}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-3">Ajustes manuais antes de exportar</p>
            <ul className="space-y-1">
              <li>aparar início/fim: {pct(s.adjustments.trim, s.exports)}</li>
              <li>cortes na linha do tempo: {pct(s.adjustments.cuts, s.exports)}</li>
              <li>palavras editadas: {pct(s.adjustments.words, s.exports)}</li>
              <li>enquadramento manual: {pct(s.adjustments.framing, s.exports)}</li>
              <li>sem nenhum ajuste: {pct(s.adjustments.none, s.exports)}</li>
            </ul>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-3">Erros</p>
            {list(s.errors, (k) => {
              const [stage, kind] = k.split(":");
              return `${STAGE_LABEL[stage] ?? stage} · ${ERROR_LABEL[kind] ?? kind}`;
            })}
          </div>
        </div>
      )}
    </section>
  );
}
