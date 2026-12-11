"use client";

import { useEffect, useMemo, useState } from "react";
import { deviceMemoryGb } from "@/lib/device";
import { Lock } from "@phosphor-icons/react";
import { useUsage } from "@/components/shell/useUsage";
import { canExportAt } from "@/engine/export";
import { LONG_SIDE, QUALITIES, QUALITY_LABEL, allowedQualities, defaultQuality, nativeLong, outputSize, planMaxQuality, qualityNote, qualityRank, upscaleOf, videoBitrate, type ExportQuality } from "@/engine/quality";
import type { Clip, Project } from "@/engine/types";
import { cn } from "@/lib/utils";

export type QualityOption = { q: ExportQuality; allowed: boolean; reason: string | null; note: string; upscaled: boolean };

const PLAN_FOR: Record<ExportQuality, string> = { "720": "Criador", "1080": "Criador", "1440": "Pro", "2160": "Agência" };

/** What this member, on this device, with this source, can export — and what to pick by default. */
export function useQualityOptions(project: Project, clip: Clip) {
  const usage = useUsage();
  const max = planMaxQuality(usage?.plan, usage?.unlimited);
  const native = nativeLong(project.file, clip.edits.format, clip.edits.borders !== "off" ? project.contentBox : null);
  const [device, setDevice] = useState<Partial<Record<ExportQuality, boolean>>>({});
  // the plan and this device's encoder are known (or we stopped waiting): safe to start a render
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 2500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const out: Partial<Record<ExportQuality, boolean>> = {};
      for (const q of QUALITIES) {
        const { width, height } = outputSize(clip.edits.format, LONG_SIDE[q]);
        out[q] = await canExportAt(width, height, videoBitrate(q, 30));
      }
      if (alive) setDevice(out);
    })();
    return () => {
      alive = false;
    };
  }, [clip.edits.format]);

  const options = useMemo<QualityOption[]>(() => {
    // Safari does not report memory: iPhone/iPad count as low-memory for 4K (the tab would be closed)
    const mem = typeof navigator !== "undefined" ? deviceMemoryGb(navigator as Navigator & { deviceMemory?: number }) : 8;
    return QUALITIES.map((q) => {
      let reason: string | null = null;
      if (qualityRank(q) > qualityRank(max)) reason = `Disponível no plano ${PLAN_FOR[q]}`;
      else if (device[q] === false) reason = "Este navegador não gera vídeo neste tamanho";
      else if (q === "2160" && mem < 4) reason = "Pouca memória neste aparelho para 4K: use o computador";
      return { q, allowed: !reason, reason, note: qualityNote(q, native), upscaled: upscaleOf(q, native) > 1.05 };
    });
  }, [max, device, native]);

  const fallback = defaultQuality(max, native);
  const pick = (want?: ExportQuality | null) => {
    const ok = options.filter((o) => o.allowed).map((o) => o.q);
    if (want && ok.includes(want)) return want;
    if (ok.includes(fallback)) return fallback;
    return ok[ok.length - 1] ?? "1080";
  };
  const settled = waited || (usage !== null && Object.keys(device).length === QUALITIES.length);
  return { options, max, native, pick, settled, allowed: allowedQualities(max) };
}

export function QualityPicker({ options, value, onChange, native }: { options: QualityOption[]; value: ExportQuality; onChange: (q: ExportQuality) => void; native: number }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Resolução">
        {options.map((o) => (
          <button
            key={o.q}
            type="button"
            role="radio"
            aria-checked={value === o.q}
            disabled={!o.allowed}
            onClick={() => onChange(o.q)}
            className={cn("rounded-2xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50", value === o.q ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
          >
            <span className="flex items-center gap-1.5 font-semibold">
              {QUALITY_LABEL[o.q]} {!o.allowed && <Lock className="size-3.5" />}
            </span>
            <span className={cn("block text-xs", o.upscaled && o.allowed ? "text-butter" : "text-ink-3")}>{o.reason ?? (o.note || (o.q === "720" ? "mais rápido e leve" : ""))}</span>
          </button>
        ))}
      </div>
      {native > 0 && (
        <p className="mt-2 text-xs text-ink-4">
          A área usada do seu original tem {native} px no lado maior. Acima disso a imagem é ampliada: fica maior, mas sem detalhe novo (não é resolução nativa).
        </p>
      )}
    </div>
  );
}
