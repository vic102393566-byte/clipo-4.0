"use client";

import { useEffect, useState } from "react";
import { ArrowClockwise, Info, WarningCircle } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import {
  BRANDED_CONTENT_POLICY_URL,
  combineCreators,
  MUSIC_USAGE_URL,
  TIKTOK_PRIVACY_LABELS,
  tiktokLabel,
  type TikTokChoices,
  type TikTokCreator,
} from "@/lib/tiktok-post";

export type TikTokInfoState = { status: "loading" } | { status: "error"; message: string } | { status: "ok"; info: TikTokCreator };

/**
 * The TikTok part of the publish screen, as the Content Sharing Guidelines require: the latest creator info
 * read when it opens, the account's nickname, privacy from the account's own options (no default), Comment /
 * Duet / Stitch turned on by hand, the commercial content disclosure and the consent text before the button.
 */
export function TikTokOptions({
  accountIds,
  value,
  onChange,
  onInfo,
}: {
  accountIds: string[];
  value: TikTokChoices;
  onChange: (v: TikTokChoices) => void;
  onInfo: (s: TikTokInfoState) => void;
}) {
  const [state, setState] = useState<TikTokInfoState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const key = accountIds.join(",");

  useEffect(() => {
    let alive = true;
    const set = (s: TikTokInfoState) => {
      if (!alive) return;
      setState(s);
      onInfo(s);
    };
    set({ status: "loading" });
    fetch(`/api/social/tiktok/creator?accountId=${encodeURIComponent(key)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => null)) as { creators?: TikTokCreator[]; error?: string } | null;
        const info = r.ok && j?.creators ? combineCreators(j.creators) : null;
        set(info ? { status: "ok", info } : { status: "error", message: j?.error ?? "Não foi possível ler os dados da sua conta do TikTok." });
      })
      .catch(() => set({ status: "error", message: "Não foi possível ler os dados da sua conta do TikTok. Verifique sua conexão." }));
    return () => {
      alive = false;
    };
    // onInfo is a setter from the parent; the creator info is read again when the accounts change or on "Tentar de novo"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const set = (patch: Partial<TikTokChoices>) => onChange({ ...value, ...patch });

  if (state.status === "loading")
    return (
      <div className="mt-3" data-testid="tiktok-options">
        <p className="text-xs font-semibold text-ink-3">TikTok</p>
        <div className="skeleton mt-1.5 h-20 rounded-xl" aria-label="Carregando os dados da conta do TikTok" />
      </div>
    );

  if (state.status === "error")
    return (
      <div className="mt-3" data-testid="tiktok-options">
        <p className="text-xs font-semibold text-ink-3">TikTok</p>
        <p className="mt-1.5 flex gap-1.5 text-xs text-danger">
          <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0" /> {state.message} Sem esses dados não é possível publicar no TikTok.
        </p>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn btn-ghost mt-1.5 h-8 px-3 text-xs">
          <ArrowClockwise className="size-3.5" /> Tentar de novo
        </button>
      </div>
    );

  const info = state.info;
  const label = tiktokLabel({ yourBrand: value.disclose && value.yourBrand, branded: value.disclose && value.branded });
  const branded = value.disclose && value.branded;
  const interactions = [
    { k: "comment" as const, label: "Permitir comentários", enabled: info.comment },
    { k: "duet" as const, label: "Permitir Dueto", enabled: info.duet },
    { k: "stitch" as const, label: "Permitir Costura", enabled: info.stitch },
  ];

  return (
    <div className="mt-3 space-y-3" data-testid="tiktok-options">
      <div>
        <p className="text-xs font-semibold text-ink-3">TikTok</p>
        <p className="mt-1 text-xs" data-testid="tiktok-nickname">
          Publicando na conta <span className="font-semibold">{info.nickname}</span>
        </p>
        {info.sandbox && (
          <p className="mt-1 text-xs text-ink-3" data-testid="tiktok-sandbox-privacy">
            Conta de teste do Sandbox do TikTok: o vídeo só pode ser publicado como “Somente eu”.
          </p>
        )}
        {!info.canPost && (
          <p className="mt-1.5 flex gap-1.5 text-xs text-danger" role="alert">
            <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0" /> {info.reason ?? "O TikTok não permite novas publicações desta conta agora. Tente de novo mais tarde."}
          </p>
        )}
      </div>

      <label className="block">
        <span className="text-xs font-semibold text-ink-3">Quem pode ver este vídeo</span>
        <select value={value.privacy} onChange={(e) => set({ privacy: e.target.value })} className="input mt-1.5 h-9 w-full py-0 text-xs" aria-label="Quem pode ver no TikTok" required>
          <option value="" disabled>
            Escolha quem pode ver
          </option>
          {info.privacyOptions.map((p) => {
            const blocked = branded && p === "SELF_ONLY";
            return (
              <option key={p} value={p} disabled={blocked} title={blocked ? "A visibilidade de conteúdo de marca não pode ser privada." : undefined}>
                {TIKTOK_PRIVACY_LABELS[p] ?? p}
                {blocked ? " (indisponível para conteúdo de marca)" : ""}
              </option>
            );
          })}
        </select>
      </label>

      <fieldset>
        <legend className="text-xs font-semibold text-ink-3">Permitir que outras pessoas</legend>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {interactions.map((x) => (
            <label key={x.k} className={cn("flex items-center gap-1.5 text-xs", !x.enabled && "cursor-not-allowed text-ink-4 opacity-60")} title={x.enabled ? undefined : "Desativado nas configurações da sua conta do TikTok"}>
              <input type="checkbox" checked={x.enabled && value[x.k]} disabled={!x.enabled} onChange={(e) => set({ [x.k]: e.target.checked })} className="size-4 accent-[var(--accent)]" />
              {x.label}
              {!x.enabled && <span className="text-[10px]">(desativado na sua conta)</span>}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold">Divulgar conteúdo comercial</p>
            <p className="text-[11px] leading-snug text-ink-4">Indique se este conteúdo promove você, uma marca, um produto ou um serviço.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={value.disclose}
            aria-label="Divulgar conteúdo comercial"
            onClick={() => set({ disclose: !value.disclose, yourBrand: false, branded: false })}
            className={cn("relative mt-0.5 h-6 w-10 shrink-0 rounded-full transition-colors", value.disclose ? "bg-accent" : "bg-line")}
          >
            <span className={cn("absolute top-0.5 size-5 rounded-full bg-white transition-all", value.disclose ? "left-[18px]" : "left-0.5")} />
          </button>
        </div>
        {value.disclose && (
          <div className="mt-2 space-y-2 rounded-xl border border-line p-2.5">
            <label className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={value.yourBrand} onChange={(e) => set({ yourBrand: e.target.checked })} className="mt-0.5 size-4 accent-[var(--accent)]" />
              <span>
                <span className="font-semibold">Sua marca</span>
                <span className="block text-[11px] text-ink-4">Você está promovendo a si mesmo ou o seu próprio negócio.</span>
              </span>
            </label>
            <label className={cn("flex items-start gap-2 text-xs", value.privacy === "SELF_ONLY" && "cursor-not-allowed opacity-60")} title={value.privacy === "SELF_ONLY" ? "A visibilidade de conteúdo de marca não pode ser privada." : undefined}>
              <input type="checkbox" checked={value.branded} disabled={value.privacy === "SELF_ONLY"} onChange={(e) => set({ branded: e.target.checked })} className="mt-0.5 size-4 accent-[var(--accent)]" />
              <span>
                <span className="font-semibold">Conteúdo de marca</span>
                <span className="block text-[11px] text-ink-4">
                  {value.privacy === "SELF_ONLY" ? "Conteúdo de marca não pode ser privado. Mude quem pode ver para usar esta opção." : "Você está promovendo outra marca ou um terceiro."}
                </span>
              </span>
            </label>
            {label ? (
              <p className="flex gap-1.5 text-[11px] text-ink-3">
                <Info className="mt-px size-3.5 shrink-0" /> Seu vídeo será rotulado como “{label}”.
              </p>
            ) : (
              <p className="flex gap-1.5 text-[11px] text-danger">
                <WarningCircle weight="fill" className="mt-px size-3.5 shrink-0" /> Você precisa indicar se o conteúdo promove você, um terceiro ou ambos.
              </p>
            )}
          </div>
        )}
      </div>

      <p className="text-[11px] leading-snug text-ink-4" data-testid="tiktok-consent">
        Ao publicar, você concorda com{" "}
        {branded && (
          <>
            a{" "}
            <a href={BRANDED_CONTENT_POLICY_URL} target="_blank" rel="noopener noreferrer" className="underline">
              Política de Conteúdo de Marca
            </a>{" "}
            e{" "}
          </>
        )}
        a{" "}
        <a href={MUSIC_USAGE_URL} target="_blank" rel="noopener noreferrer" className="underline">
          Confirmação de Uso de Música
        </a>{" "}
        do TikTok. Depois de publicado, pode levar alguns minutos para o vídeo ser processado e aparecer no seu perfil.
      </p>
    </div>
  );
}
