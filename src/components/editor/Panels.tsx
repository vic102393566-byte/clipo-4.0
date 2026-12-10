"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowCounterClockwise, ArrowsClockwise, Check, Microphone, Pause, Play, Scissors, Sparkle, SpeakerHigh, Trash, WaveSine } from "@phosphor-icons/react";
import { BACKGROUNDS } from "@/engine/backgrounds";
import { styleById, type CaptionFont } from "@/engine/captions";
import { applyTemplate, MAX_TEMPLATES, newTemplateId, templateFromEdits, type EditTemplate } from "@/lib/templates";
import { FILTERS, type Scene } from "@/engine/compose";
import { musicPreviewUrl, TRACKS } from "@/engine/music";
import { AUDIO_MODES, DEFAULT_AUDIO_MODE } from "@/engine/audioChain";
import { applyPreset, EDIT_PRESETS } from "@/engine/presets";
import { previewPack } from "@/engine/sfx";
import { changesPerMinute, type EditPlan } from "@/engine/director";
import type { Clip, ClipEdits, FilterId, Format, HookStyle, Pace, Project, SfxPack, Transition, ZoomMode } from "@/engine/types";
import { cn, fmt } from "@/lib/utils";
import { CaptionStylePicker } from "./CaptionStylePicker";

type SetEdits = (patch: Partial<ClipEdits>) => void;

function Section({ title, children, hint }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-5 last:border-b-0">
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-ink-4">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 py-1.5 text-left text-sm text-ink-2" aria-pressed={on}>
      <span>
        {label}
        {hint && <span className="block text-[11px] text-ink-4">{hint}</span>}
      </span>
      <span className="toggle shrink-0" data-on={on} />
    </button>
  );
}

function Slider({ label, value, min, max, step, onChange, format }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string }) {
  return (
    <label className="block py-1.5">
      <span className="mb-2 flex justify-between text-sm text-ink-2">
        {label} <span className="font-mono text-xs text-ink-3">{format(value)}</span>
      </span>
      <input type="range" className="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Segmented<T extends string>({ value, options, onChange, cols }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; cols?: number }) {
  return (
    <div className="grid gap-1 rounded-xl bg-surface-2 p-1" style={{ gridTemplateColumns: `repeat(${cols ?? options.length}, minmax(0,1fr))` }}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={cn("rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors", value === o.id ? "bg-surface text-ink shadow-sm ring-1 ring-line-2" : "text-ink-3 hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Estilo

const FONTS: { id: CaptionFont; label: string }[] = [
  { id: "montserrat", label: "Montserrat" },
  { id: "anton", label: "Anton" },
  { id: "bebas", label: "Bebas" },
  { id: "poppins", label: "Poppins" },
  { id: "oswald", label: "Oswald" },
  { id: "rubik", label: "Rubik" },
  { id: "archivo", label: "Archivo" },
  { id: "kanit", label: "Kanit" },
  { id: "bangers", label: "Bangers" },
  { id: "luckiest", label: "Luckiest" },
  { id: "lilita", label: "Lilita" },
  { id: "titan", label: "Titan" },
  { id: "russo", label: "Russo" },
  { id: "teko", label: "Teko" },
  { id: "fredoka", label: "Fredoka" },
  { id: "blackops", label: "Black Ops" },
  { id: "bricolage", label: "Bricolage" },
  { id: "marker", label: "Marker" },
  { id: "playfair", label: "Playfair" },
  { id: "caveat", label: "Caveat" },
];

function ColorField({ label, value, fallback, onChange }: { label: string; value?: string; fallback: string; onChange: (v: string | undefined) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value ?? "") ? value! : /^#[0-9a-f]{6}$/i.test(fallback) ? fallback : "#ffffff";
  return (
    <label className="flex items-center justify-between gap-2 py-1 text-[13px]">
      <span className="text-ink-2">{label}</span>
      <span className="flex items-center gap-1.5">
        <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent" />
        {value && (
          <button type="button" onClick={() => onChange(undefined)} className="text-[11px] text-ink-4 underline">
            padrão
          </button>
        )}
      </span>
    </label>
  );
}

/** "Salvar como modelo" and applying a saved look to this clip. */
function TemplatesSection({ edits, set }: { edits: ClipEdits; set: SetEdits }) {
  const [list, setList] = useState<EditTemplate[] | null>(null);
  const [def, setDef] = useState<string | undefined>();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { brand?: { templates?: EditTemplate[]; defaultTemplate?: string } } | null) => {
        if (!alive) return;
        setList(j?.brand?.templates ?? []);
        setDef(j?.brand?.defaultTemplate);
      })
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, []);
  async function save(next: EditTemplate[], nextDef = def) {
    const r = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ brand: { templates: next, defaultTemplate: nextDef ?? null } }) }).catch(() => null);
    if (!r?.ok) {
      setMsg("Não foi possível salvar o modelo. Tente de novo.");
      return false;
    }
    setList(next);
    setDef(nextDef);
    return true;
  }
  async function saveAsTemplate() {
    const name = window.prompt("Nome do modelo", "Meu estilo")?.trim();
    if (!name) return;
    const cur = list ?? [];
    const same = cur.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!same && cur.length >= MAX_TEMPLATES) return setMsg(`Limite de ${MAX_TEMPLATES} modelos. Exclua um para salvar outro.`);
    const t: EditTemplate = { id: same?.id ?? newTemplateId(), name: name.slice(0, 60), edits: templateFromEdits(edits), createdAt: new Date().toISOString() };
    if (await save(same ? cur.map((x) => (x.id === same.id ? t : x)) : [...cur, t])) setMsg(same ? `Modelo “${t.name}” atualizado.` : `Modelo “${t.name}” salvo. Ele aparece na tela de envio.`);
  }
  return (
    <Section title="Modelos" hint="Salva legenda, CTA, enquadramento, tela dividida, zoom, transições, sons e cores">
      <button type="button" onClick={saveAsTemplate} className="btn btn-primary btn-sm h-9 w-full text-sm">
        Salvar como modelo
      </button>
      {list && list.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-[13px]">
              <span className="flex-1 truncate font-medium">{t.name}</span>
              <button type="button" className="text-xs font-semibold text-accent" onClick={() => set(applyTemplate(edits, t.edits))}>
                Aplicar
              </button>
              <button type="button" className={cn("text-xs", def === t.id ? "font-semibold text-mint" : "text-ink-3")} onClick={() => save(list, def === t.id ? undefined : t.id)} title="Usar automaticamente em vídeos novos">
                {def === t.id ? "Padrão ✓" : "Padrão"}
              </button>
              <button type="button" aria-label={`Excluir ${t.name}`} className="text-ink-4 hover:text-red-500" onClick={() => window.confirm(`Excluir o modelo “${t.name}”?`) && save(list.filter((x) => x.id !== t.id), def === t.id ? undefined : def)}>
                <Trash className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="mt-2 text-xs text-ink-3">{msg}</p>}
    </Section>
  );
}

export function StylePanel({ edits, set }: { edits: ClipEdits; set: SetEdits }) {
  const style = styleById(edits.captionStyle);
  const custom = edits.captionCustom ?? {};
  const setCustom = (p: Partial<NonNullable<ClipEdits["captionCustom"]>>) => {
    const next = { ...custom, ...p };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k];
    set({ captionCustom: Object.keys(next).length ? next : undefined });
  };
  return (
    <>
      <TemplatesSection edits={edits} set={set} />
      <Section title="Estilo da legenda" hint={`${style.name} · a palavra falada acende no ritmo da voz`}>
        <Toggle on={edits.captions !== false} onChange={(v) => set({ captions: v ? undefined : false })} label="Mostrar legenda" hint="desligada, o corte sai sem texto da fala na tela" />
        <CaptionStylePicker value={edits.captionStyle} onChange={(id) => set({ captionStyle: id, wordsPerPage: styleById(id).words })} compact />
      </Section>
      <Section title="Ajustes">
        <Slider label="Tamanho" value={edits.captionScale} min={0.6} max={1.5} step={0.05} onChange={(v) => set({ captionScale: v })} format={(v) => `${Math.round(v * 100)}%`} />
        <Slider label="Posição vertical" value={edits.captionY} min={0.12} max={0.92} step={0.01} onChange={(v) => set({ captionY: v })} format={(v) => `${Math.round(v * 100)}%`} />
        <Slider label="Posição horizontal" value={edits.captionX ?? 0.5} min={0.1} max={0.9} step={0.01} onChange={(v) => set({ captionX: v })} format={(v) => (Math.abs(v - 0.5) < 0.005 ? "centro" : `${Math.round(v * 100)}%`)} />
        <Slider label="Palavras por vez" value={edits.wordsPerPage} min={1} max={7} step={1} onChange={(v) => set({ wordsPerPage: v })} format={(v) => String(v)} />
        <Toggle on={edits.uppercase && style.uppercase} onChange={(v) => set({ uppercase: v })} label="Caixa alta" />
      </Section>
      <Section title="Fonte e cores" hint="Por cima do estilo escolhido · “padrão” volta ao original">
        <label className="flex items-center justify-between gap-2 py-1 text-[13px]">
          <span className="text-ink-2">Fonte</span>
          <select className="input h-8 w-40 py-0 text-[13px]" value={custom.font ?? style.font} onChange={(e) => setCustom({ font: e.target.value === style.font ? undefined : (e.target.value as CaptionFont) })}>
            {FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
                {f.id === style.font ? " (do estilo)" : ""}
              </option>
            ))}
          </select>
        </label>
        <ColorField label="Texto" value={custom.color} fallback={style.color} onChange={(v) => setCustom({ color: v })} />
        <ColorField label="Palavra falada / destaque" value={custom.activeColor} fallback={style.active.color} onChange={(v) => setCustom({ activeColor: v })} />
        {style.stroke && <ColorField label="Contorno" value={custom.strokeColor} fallback={style.stroke.color} onChange={(v) => setCustom({ strokeColor: v })} />}
        <Toggle on={edits.keywordHighlight} onChange={(v) => set({ keywordHighlight: v })} label="Destacar palavras-chave" hint="números, dinheiro e palavras fortes em outra cor" />
        <Toggle on={edits.emojis} onChange={(v) => set({ emojis: v })} label="Emojis automáticos" />
        <Toggle
          on={edits.censor?.text ?? false}
          onChange={(v) => set({ censor: { text: v, audio: v ? (edits.censor?.audio ?? "off") : "off" } })}
          label="Censurar palavrões na legenda"
          hint="p**ra, c*r*lho… a fala continua igual (reduz filtros das redes)"
        />
        {edits.censor?.text && (
          <Toggle
            on={edits.censor.audio === "beep"}
            onChange={(v) => set({ censor: { text: true, audio: v ? "beep" : "off" } })}
            label="Bipe no áudio também"
            hint="substitui o palavrão por um bipe no vídeo exportado"
          />
        )}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- Edição

const ZOOMS: { id: ZoomMode; label: string; hint: string }[] = [
  { id: "off", label: "Parada", hint: "câmera fixa" },
  { id: "punch", label: "Frase", hint: "aproxima e afasta a cada frase" },
  { id: "emphasis", label: "Ênfase", hint: "soco de zoom nas palavras fortes" },
  { id: "push", label: "Respira", hint: "aproximação lenta e contínua" },
  { id: "mix", label: "Misto", hint: "respira + ênfase" },
  { id: "cut", label: "Emenda", hint: "alterna 1× e 1,12× a cada corte (Clean)" },
];
const TRANSITIONS: { id: Transition; label: string }[] = [
  { id: "none", label: "Corte seco" },
  { id: "flash", label: "Flash" },
  { id: "zoom", label: "Zoom" },
  { id: "whip", label: "Chicote" },
  { id: "glitch", label: "Glitch" },
  { id: "fade", label: "Piscar" },
  { id: "radial", label: "Zoom radial" },
];
const SFX: { id: SfxPack; label: string; hint: string }[] = [
  { id: "off", label: "Sem efeitos", hint: "" },
  { id: "suave", label: "Suave", hint: "whoosh nos cortes" },
  { id: "viral", label: "Viral", hint: "whoosh, pop e impacto" },
  { id: "gamer", label: "Gamer", hint: "glitch e sons de arcade" },
];

const PACES: { id: Pace; label: string; hint: string }[] = [
  { id: "calmo", label: "Calmo", hint: "podcast, história" },
  { id: "dinamico", label: "Dinâmico", hint: "o ritmo dos virais" },
  { id: "frenetico", label: "Frenético", hint: "hype, games, humor" },
];

export function EditPanel({ edits, set, plan, duration }: { edits: ClipEdits; set: SetEdits; plan?: EditPlan | null; duration?: number }) {
  const zoom = ZOOMS.find((z) => z.id === edits.zoomMode);
  const cpm = plan && duration ? changesPerMinute(plan, duration) : null;
  const counts = plan
    ? {
        cards: plan.overlays.filter((o) => o.kind === "emphasis").length,
        pops: plan.overlays.filter((o) => o.kind === "emoji" || o.kind === "badge").length,
        sounds: plan.cues.length,
      }
    : null;
  return (
    <>
      <Section title="Receita de edição" hint="Um clique troca legenda, câmera, transição, som e cor juntos">
        <div className="grid grid-cols-2 gap-1.5">
          {EDIT_PRESETS.map((p) => {
            const on = edits.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => set(applyPreset(edits, p.id))}
                className={cn("relative rounded-xl border p-2.5 text-left transition-colors", on ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
                aria-pressed={on}
              >
                <span className="block text-[13px] font-semibold leading-tight">{p.name}</span>
                <span className="mt-1 block text-[11px] leading-snug text-ink-4">{p.description}</span>
                {on && <Check weight="bold" className="absolute right-2 top-2 size-3.5 text-accent" />}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Direção de câmera" hint="Uma câmera vira várias: aberto, médio, close e close extremo, trocando no ritmo da fala">
        <Toggle on={edits.multicam} onChange={(v) => set({ multicam: v })} label="Câmera virtual (vários ângulos)" hint="cortes secos entre enquadramentos, como os editores fazem" />
        {edits.multicam ? (
          <>
            <div className="mt-2">
              <Segmented value={edits.pace} options={PACES} onChange={(v) => set({ pace: v })} />
              <p className="mt-1.5 text-[11px] text-ink-4">
                {PACES.find((p) => p.id === edits.pace)?.hint}
                {cpm !== null && ` · ${cpm} trocas de câmera por minuto`}
                {plan && duration && plan.native > 0 ? ` + ${Math.round((plan.native / duration) * 60)} cortes que já vinham no vídeo` : ""}
                {cpm !== null && " (virais: ~19 no total)"}
              </p>
            </div>
            <button type="button" onClick={() => set({ seed: Math.floor(Math.random() * 1e9) })} className="btn btn-soft btn-sm mt-3 w-full">
              <ArrowsClockwise className="size-4" /> Gerar outra variação de cortes
            </button>
          </>
        ) : (
          <div className="mt-2">
            <p className="mb-1.5 text-[11px] text-ink-4">{zoom?.hint}</p>
            <Segmented value={edits.zoomMode} options={ZOOMS} onChange={(v) => set({ zoomMode: v })} cols={3} />
            {edits.zoomMode !== "off" && (
              <Slider label="Intensidade" value={edits.zoomStrength} min={0} max={1} step={0.05} onChange={(v) => set({ zoomStrength: v })} format={(v) => `${Math.round(v * 100)}%`} />
            )}
          </div>
        )}
      </Section>

      <Section title="Elementos na tela" hint="Quebras de padrão que seguram a atenção">
        <Toggle on={edits.emphasisCards} onChange={(v) => set({ emphasisCards: v })} label="Frases de impacto" hint={`a palavra mais forte em letras gigantes${counts ? ` · ${counts.cards} neste corte` : ""}`} />
        <Toggle on={edits.stickers} onChange={(v) => set({ stickers: v })} label="Emojis e números" hint={`emoji ao lado do rosto, “#1, #2” nas listas${counts ? ` · ${counts.pops} neste corte` : ""}`} />
      </Section>

      <Section title="Transição nos cortes" hint={edits.multicam ? "Usada de vez em quando, nas viradas de frase — o resto é corte seco" : "Aplicada em cada pausa removida"}>
        <Segmented value={edits.transition} options={TRANSITIONS} onChange={(v) => set({ transition: v })} cols={3} />
        <Toggle on={edits.flashes !== false} onChange={(v) => set({ flashes: v })} label="Flashes brancos" hint="desligue para quem é sensível a luz piscando" />
      </Section>

      <Section title="Efeitos sonoros" hint={`Sintetizados pelo Clipo — sem direitos autorais${counts && edits.sfx !== "off" ? ` · ${counts.sounds} sons neste corte` : ""}`}>
        <div className="grid grid-cols-2 gap-1.5">
          {SFX.map((s) => {
            const on = edits.sfx === s.id;
            return (
              <div key={s.id} className={cn("flex items-center gap-1 rounded-xl border pr-1", on ? "border-accent bg-accent-soft" : "border-line")}>
                <button type="button" onClick={() => set({ sfx: s.id })} className="min-w-0 flex-1 px-2.5 py-2 text-left" aria-pressed={on}>
                  <span className="block text-[13px] font-semibold">{s.label}</span>
                  {s.hint && <span className="block truncate text-[11px] text-ink-4">{s.hint}</span>}
                </button>
                {s.id !== "off" && (
                  <button type="button" onClick={() => void previewPack(s.id)} className="btn btn-soft btn-icon btn-sm size-7 shrink-0" aria-label={`Ouvir ${s.label}`}>
                    <SpeakerHigh className="size-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Cor">
        <div className="grid grid-cols-4 gap-1.5">
          {(Object.keys(FILTERS) as FilterId[]).map((id) => {
            const f = FILTERS[id];
            const on = edits.filter === id;
            return (
              <button key={id} type="button" onClick={() => set({ filter: id })} className="group text-center" aria-pressed={on}>
                <span className={cn("block aspect-square rounded-xl ring-2 ring-offset-2 ring-offset-bg-2 transition", on ? "ring-accent" : "ring-transparent group-hover:ring-line-3")} style={{ background: f.swatch }} />
                <span className={cn("mt-1 block text-[11px]", on ? "font-semibold text-ink" : "text-ink-3")}>{f.label}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-3">
          <Toggle on={edits.vignette} onChange={(v) => set({ vignette: v })} label="Vinheta" hint="escurece as bordas, foco no rosto" />
          <Toggle on={edits.grain} onChange={(v) => set({ grain: v })} label="Granulado de filme" />
          <Toggle on={edits.progressBar} onChange={(v) => set({ progressBar: v })} label="Barra de progresso" hint="segura a retenção até o fim" />
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- Legendas

export function CaptionsPanel({ project, clip, scene, set, onSeekSource }: { project: Project; clip: Clip; scene: Scene | null; set: SetEdits; onSeekSource: (t: number) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const hidden = new Set(clip.edits.hiddenWords);
  const fillers = new Set(project.settings.removeFillers ? project.fillers : []);
  const s0 = clip.start + clip.edits.trimStart;
  const e0 = clip.end + clip.edits.trimEnd;
  const words = project.words.map((w, i) => ({ ...w, i })).filter((w) => w.e >= s0 && w.s <= e0);

  if (!project.words.length)
    return (
      <Section title="Legendas">
        <p className="text-sm text-ink-3">Este projeto foi processado sem transcrição, então não há legenda palavra por palavra. Crie o projeto de novo com a transcrição ativa.</p>
      </Section>
    );

  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const matches = find.trim() ? words.filter((w) => norm(clip.edits.wordEdits[w.i] ?? w.w) === norm(find)) : [];

  return (
    <>
      <Section title="Texto da legenda" hint="Clique numa palavra para corrigir. Duplo clique esconde a palavra da legenda.">
        <div className="flex flex-wrap gap-1 leading-relaxed">
          {words.map((w) => {
            const text = clip.edits.wordEdits[w.i] ?? w.w;
            const isHidden = hidden.has(w.i);
            const isFiller = fillers.has(w.i);
            return editing === w.i ? (
              <input
                key={w.i}
                autoFocus
                defaultValue={text}
                className="input h-7 w-auto min-w-[3ch] rounded-md px-1.5 text-sm"
                style={{ width: `${Math.max(3, text.length + 1)}ch` }}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  set({ wordEdits: { ...clip.edits.wordEdits, [w.i]: v || w.w } });
                  setEditing(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setEditing(null);
                }}
              />
            ) : (
              <button
                key={w.i}
                type="button"
                onClick={() => {
                  onSeekSource(w.s);
                  setEditing(w.i);
                }}
                onDoubleClick={() => {
                  const next = new Set(hidden);
                  if (next.has(w.i)) next.delete(w.i);
                  else next.add(w.i);
                  set({ hiddenWords: [...next] });
                  setEditing(null);
                }}
                className={cn(
                  "rounded-md px-1 py-0.5 text-sm transition-colors hover:bg-surface-3",
                  isHidden && "text-ink-4 line-through",
                  isFiller && "text-ink-4 line-through decoration-butter",
                  clip.edits.wordEdits[w.i] && "text-butter",
                )}
                title={isFiller ? "vício de linguagem — será cortado" : fmt.timecode(w.s)}
              >
                {text}
              </button>
            );
          })}
        </div>
        {scene && (
          <p className="mt-4 text-xs text-ink-4">
            {scene.pages.length} blocos de legenda · {fmt.time(scene.timeline.duration)} de corte final
          </p>
        )}
      </Section>
      <Section title="Corrigir em todo o corte" hint="Troca uma palavra em todos os lugares onde ela aparece">
        <div className="grid grid-cols-2 gap-2">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Procurar" className="input text-sm" />
          <input value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Trocar por" className="input text-sm" />
        </div>
        <button
          type="button"
          disabled={!matches.length || !replace.trim()}
          onClick={() => {
            const next = { ...clip.edits.wordEdits };
            for (const m of matches) next[m.i] = replace.trim();
            set({ wordEdits: next });
            setFind("");
            setReplace("");
          }}
          className="btn btn-soft btn-sm mt-2"
        >
          Trocar {matches.length ? `${matches.length} ${matches.length === 1 ? "ocorrência" : "ocorrências"}` : ""}
        </button>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- Enquadrar

const FORMATS: { id: Format; label: string }[] = [
  { id: "9:16", label: "9:16" },
  { id: "1:1", label: "1:1" },
  { id: "4:5", label: "4:5" },
  { id: "16:9", label: "16:9" },
];

export function FramePanel({ edits, set, hasFaces, onFormatAll, contentBox }: { edits: ClipEdits; set: SetEdits; hasFaces: boolean; onFormatAll?: (f: Format) => void; contentBox?: Project["contentBox"] }) {
  const vertical = edits.format !== "16:9";
  return (
    <>
      <Section title="Formato" hint={vertical ? "Vertical: Reels, TikTok e Shorts" : "Horizontal: YouTube e LinkedIn"}>
        <Segmented value={edits.format} options={FORMATS} onChange={(v) => set({ format: v, captionY: v === "16:9" ? 0.8 : edits.captionY > 0.78 ? 0.68 : edits.captionY })} />
        {onFormatAll && (
          <button type="button" onClick={() => onFormatAll(edits.format)} className="btn btn-ghost btn-sm mt-2 h-8 text-xs">
            Usar {edits.format} em todos os cortes do projeto
          </button>
        )}
      </Section>
      {vertical && (
        <Section title="Layout" hint="Como o vídeo horizontal ocupa a tela vertical">
          <Segmented
            value={edits.layout}
            options={[
              { id: "fill", label: "Preencher" },
              { id: "blur", label: "Desfocado" },
              { id: "split", label: "Dividido" },
            ]}
            onChange={(v) => set({ layout: v, captionY: v === "split" ? 0.5 : edits.captionY === 0.5 ? 0.68 : edits.captionY })}
          />
          {edits.layout === "split" && (
            <div className="mt-3">
              <p className="mb-2 text-xs font-semibold text-ink-3">Fundo da metade de baixo · livre de direitos</p>
              <div className="grid grid-cols-2 gap-1.5">
                {BACKGROUNDS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => set({ background: b.id })}
                    className={cn("rounded-xl border px-3 py-2 text-left text-[13px] font-medium transition-colors", (edits.background ?? "blur") === b.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Section>
      )}
      <Section title="Enquadramento" hint={hasFaces ? "Rosto detectado — a câmera segue você" : "Nenhum rosto neste trecho — o Clipo segue o elemento principal ou mostra o quadro inteiro"}>
        <Segmented
          value={edits.reframe}
          options={[
            { id: "auto", label: "Automático" },
            { id: "center", label: "Centro" },
            { id: "manual", label: "Manual" },
          ]}
          onChange={(v) => set({ reframe: v })}
        />
        {vertical && edits.reframe === "auto" && edits.layout === "fill" && (
          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
            <input type="checkbox" className="mt-0.5" checked={edits.smartFrame !== false} onChange={(ev) => set({ smartFrame: ev.target.checked })} />
            <span className="text-[13px] leading-snug">
              <span className="font-semibold">Enquadramento inteligente por cena</span>
              <span className="block text-xs text-ink-3">Segue o rosto ou o elemento principal; sem rosto e com conteúdo espalhado, mostra o quadro inteiro com fundo desfocado; gameplay com webcam vira tela dividida. Trocas suaves dentro da mesma cena.</span>
            </span>
          </label>
        )}
        {edits.reframe === "manual" && (
          <>
            <Slider label="Posição horizontal" value={edits.manualX} min={0} max={1} step={0.01} onChange={(v) => set({ manualX: v })} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Posição vertical" value={edits.manualY ?? 0.46} min={0} max={1} step={0.01} onChange={(v) => set({ manualY: v })} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Aproximar" value={edits.manualZoom ?? 1} min={1} max={2} step={0.05} onChange={(v) => set({ manualZoom: v })} format={(v) => `${v.toFixed(2)}×`} />
          </>
        )}
      </Section>
      {contentBox && (
        <Section title="Bordas do original" hint={contentBox.kind === "bars" ? "O original tem faixas pretas em volta da imagem" : "O original tem a imagem sobre um fundo desfocado"}>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
            <input type="checkbox" className="mt-0.5" checked={edits.borders !== "off"} onChange={(ev) => set({ borders: ev.target.checked ? "auto" : "off" })} />
            <span className="text-[13px] leading-snug">
              <span className="font-semibold">Remover bordas e fundo vazio</span>
              <span className="block text-xs text-ink-3">Enquadra só a imagem de verdade ({Math.round(contentBox.w * 100)}% × {Math.round(contentBox.h * 100)}% do quadro), sem faixas nem fundo artificial.</span>
            </span>
          </label>
        </Section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Gancho

const CTA_PRESETS = ["Siga para mais dicas", "Comente “EU QUERO”", "Salve para não esquecer", "Link na bio", "Inscreva-se no canal", "Manda para um amigo"];
const HOOK_STYLES: { id: HookStyle; label: string }[] = [
  { id: "label", label: "Etiqueta" },
  { id: "headline", label: "Manchete" },
  { id: "card", label: "Cartão" },
  { id: "banner", label: "Faixa" },
  { id: "sticker", label: "Adesivo" },
  { id: "neon", label: "Neon" },
  { id: "minimal", label: "Limpo" },
];

export function HookPanel({ project, clip, set, aiEnabled = false, duration }: { project: Project; clip: Clip; set: SetEdits; aiEnabled?: boolean; duration?: number }) {
  const e = clip.edits;
  const [aiTitles, setAiTitles] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const firstLine = useMemo(() => {
    const t = project.words
      .filter((w) => w.s >= clip.start + e.trimStart && w.s <= clip.start + e.trimStart + 8)
      .map((w) => w.w)
      .join(" ");
    return t.length > 80 ? `${t.slice(0, 77).replace(/\s+\S*$/, "")}…` : t;
  }, [project.words, clip.start, e.trimStart]);
  const ideas = useMemo(
    () => [clip.hookLine, ...aiTitles, clip.title, firstLine].filter((t): t is string => !!t && t.trim().length > 3).filter((t, i, a) => a.indexOf(t) === i).slice(0, 8),
    [clip.hookLine, clip.title, aiTitles, firstLine],
  );

  async function generate() {
    setAiLoading(true);
    setAiError(null);
    const text = project.words
      .filter((w) => w.s >= clip.start + e.trimStart && w.e <= clip.end + e.trimEnd)
      .map((w) => w.w)
      .join(" ");
    const r = await fetch("/api/ai/copy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: clip.title, text }) }).catch(() => null);
    const data = (await r?.json().catch(() => ({}))) as { titles?: string[]; error?: string } | undefined;
    setAiLoading(false);
    if (!r?.ok || !data?.titles) return setAiError(data?.error ?? "A IA não respondeu. Tente de novo em alguns segundos.");
    setAiTitles(data.titles);
  }
  return (
    <>
      <Section title="Gancho na tela" hint="Título grande nos 3 primeiros segundos — o que para o scroll">
        <Toggle on={e.showHookTitle} onChange={(v) => set({ showHookTitle: v })} label="Mostrar gancho" />
        <textarea value={e.hookTitle} onChange={(ev) => set({ hookTitle: ev.target.value })} rows={3} maxLength={110} className="input mt-2 h-auto resize-none py-2.5 text-sm" />
        <div className="mt-3">
          <Segmented value={e.hookStyle} options={HOOK_STYLES} onChange={(v) => set({ hookStyle: v, showHookTitle: true })} cols={4} />
        </div>
        {e.showHookTitle && (
          <div className="mt-3">
            <Slider label="Tamanho" value={e.hookScale ?? 1} min={0.6} max={1.6} step={0.05} onChange={(v) => set({ hookScale: v })} format={(v) => `${Math.round(v * 100)}%`} />
            <Slider label="Tempo na tela" value={e.hookDuration ?? 3.2} min={1} max={Math.max(1.5, Math.min(10, (duration ?? 10) - 0.5))} step={0.1} onChange={(v) => set({ hookDuration: v })} format={(v) => `${v.toFixed(1)} s`} />
            {(e.hookX || e.hookY) ? (
              <button type="button" className="mt-1 text-xs text-ink-3 underline" onClick={() => set({ hookX: 0, hookY: 0 })}>
                Voltar o gancho para a posição padrão
              </button>
            ) : (
              <p className="text-[11px] text-ink-4">Pause a prévia e arraste o gancho para mudar de lugar.</p>
            )}
          </div>
        )}
        <div className="mb-2 mt-4 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-3">
            <Sparkle weight="fill" className="size-3.5 text-butter" /> Sugestões
          </p>
          {aiEnabled && (
            <button type="button" onClick={generate} disabled={aiLoading} className="btn btn-soft btn-sm h-7 px-2.5 text-xs">
              {aiLoading ? "Gerando…" : aiTitles.length ? "Gerar outras" : "Gerar com IA"}
            </button>
          )}
        </div>
        {aiError && <p className="mb-2 text-xs text-danger">{aiError}</p>}
        <div className="space-y-1.5">
          {ideas.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => set({ hookTitle: t, showHookTitle: true })}
              className={cn("w-full rounded-xl border px-3 py-2 text-left text-[13px] transition-colors", t === e.hookTitle ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
            >
              {t}
            </button>
          ))}
        </div>
      </Section>
      <NarrationSection clip={clip} set={set} />
      <Section title="Chamada para ação (CTA)" hint="Opcional · arraste na prévia para mover">
        <Toggle on={e.cta.enabled} onChange={(v) => set({ cta: { ...e.cta, enabled: v } })} label="Mostrar CTA" />
        <input value={e.cta.text} onChange={(ev) => set({ cta: { ...e.cta, text: ev.target.value } })} maxLength={40} className="input mt-2 text-sm" placeholder="Escreva sua chamada" />
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CTA_PRESETS.map((p) => (
            <button key={p} type="button" onClick={() => set({ cta: { ...e.cta, text: p, enabled: true } })} className="chip cursor-pointer hover:border-line-3">
              {p}
            </button>
          ))}
        </div>
        <div className="mt-3">
          <Segmented
            value={e.cta.style}
            options={[
              { id: "pill", label: "Seguir" },
              { id: "card", label: "Cartão" },
              { id: "arrow", label: "Seta" },
            ]}
            onChange={(v) => set({ cta: { ...e.cta, style: v } })}
          />
        </div>
        {e.cta.enabled && (
          <div className="mt-3">
            <Slider label="Tamanho" value={e.cta.scale ?? 1} min={0.6} max={1.8} step={0.05} onChange={(v) => set({ cta: { ...e.cta, scale: v } })} format={(v) => `${Math.round(v * 100)}%`} />
            <Toggle
              on={e.cta.start === undefined || e.cta.start === null}
              onChange={(v) => set({ cta: { ...e.cta, start: v ? null : Math.max(0, Math.round(((duration ?? 10) - 3) * 10) / 10), duration: v ? null : (e.cta.duration ?? 3) } })}
              label="Nos últimos 3 segundos"
              hint="desligue para escolher quando aparece e por quanto tempo"
            />
            {e.cta.start !== undefined && e.cta.start !== null && (
              <>
                <Slider label="Aparece em" value={e.cta.start} min={0} max={Math.max(1, (duration ?? 10) - 0.5)} step={0.1} onChange={(v) => set({ cta: { ...e.cta, start: v } })} format={(v) => `${v.toFixed(1)} s`} />
                <Slider label="Duração" value={e.cta.duration ?? 3} min={0.5} max={Math.max(1, duration ?? 10)} step={0.1} onChange={(v) => set({ cta: { ...e.cta, duration: v } })} format={(v) => `${v.toFixed(1)} s`} />
              </>
            )}
            <ColorField label="Cor do fundo" value={e.cta.color} fallback={e.cta.style === "card" ? "#ffffff" : "#FF5B3A"} onChange={(v) => set({ cta: { ...e.cta, color: v } })} />
            <ColorField label="Cor do texto" value={e.cta.textColor} fallback={e.cta.style === "card" ? "#120d07" : "#170804"} onChange={(v) => set({ cta: { ...e.cta, textColor: v } })} />
            {(e.cta.x !== undefined || e.cta.y !== undefined) && (
              <button type="button" className="mt-1 text-xs text-ink-3 underline" onClick={() => set({ cta: { ...e.cta, x: undefined, y: undefined } })}>
                Voltar o CTA para a posição padrão
              </button>
            )}
          </div>
        )}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- Áudio

export function AudioPanel({ clip, set, duration }: { clip: Clip; set: SetEdits; duration: number }) {
  return (
    <>
      <Section title="Som do vídeo" hint="Como o áudio original é tratado na exportação">
        <Segmented value={clip.edits.audioMode ?? DEFAULT_AUDIO_MODE} options={AUDIO_MODES.map((m) => ({ id: m.id, label: m.label }))} onChange={(v) => set({ audioMode: v })} />
        <p className="mt-2 text-xs text-ink-3" data-testid="audio-mode-hint">{AUDIO_MODES.find((m) => m.id === (clip.edits.audioMode ?? DEFAULT_AUDIO_MODE))?.hint}</p>
      </Section>
      <AudioPanelInner clip={clip} set={set} duration={duration} />
      <AiMusicSection clip={clip} set={set} duration={duration} />
    </>
  );
}

function AudioPanelInner({ clip, set, duration }: { clip: Clip; set: SetEdits; duration: number }) {
  const e = clip.edits;
  const [previewing, setPreviewing] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => audioRef.current?.pause(), []);

  async function preview(id: string) {
    audioRef.current?.pause();
    if (previewing === id) {
      setPreviewing(null);
      return;
    }
    setPreviewing(id);
    const url = await musicPreviewUrl(id, 20);
    const a = new Audio(url);
    a.volume = 0.6;
    audioRef.current = a;
    a.onended = () => setPreviewing(null);
    void a.play();
  }

  return (
    <>
      <Section title="Cortes dinâmicos" hint="Remove as pausas para um ritmo de vídeo viral">
        <Toggle on={e.removeSilence} onChange={(v) => set({ removeSilence: v })} label="Cortar silêncios" />
        {e.removeSilence && (
          <Slider label="Cortar pausas maiores que" value={e.minSilence} min={0.2} max={1.5} step={0.05} onChange={(v) => set({ minSilence: v })} format={(v) => `${v.toFixed(2)} s`} />
        )}
      </Section>
      <Section title="Trilha de fundo" hint="Geradas pelo Clipo — livres de direitos autorais">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => set({ music: { ...e.music, track: null, url: undefined, label: undefined } })}
            className={cn("flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-sm", !e.music.track && !e.music.url ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
          >
            Sem música
          </button>
          {TRACKS.map((t) => (
            <div key={t.id} className={cn("flex items-center gap-2 rounded-xl border px-2 py-1.5", e.music.track === t.id && !e.music.url ? "border-accent bg-accent-soft" : "border-line")}>
              <button type="button" onClick={() => preview(t.id)} className="btn btn-soft btn-icon btn-sm shrink-0" aria-label={`Ouvir ${t.name}`}>
                {previewing === t.id ? <Pause weight="fill" className="size-4" /> : <Play weight="fill" className="size-4" />}
              </button>
              <button type="button" onClick={() => set({ music: { ...e.music, track: t.id, url: undefined, label: undefined } })} className="min-w-0 flex-1 text-left">
                <span className="block text-sm font-semibold">{t.name}</span>
                <span className="block text-[11px] text-ink-4">
                  {t.mood} · {t.bpm} bpm
                </span>
              </button>
            </div>
          ))}
        </div>
        {(e.music.track || e.music.url) && (
          <div className="mt-3">
            <Slider label="Volume da música" value={e.music.volume} min={0.02} max={0.6} step={0.01} onChange={(v) => set({ music: { ...e.music, volume: v } })} format={(v) => `${Math.round(v * 100)}%`} />
            <Toggle on={e.music.duck} onChange={(v) => set({ music: { ...e.music, duck: v } })} label="Abaixar quando você fala" />
            {!e.music.url && e.multicam && (
              <Toggle on={e.beatSync} onChange={(v) => set({ beatSync: v })} label="Cortar na batida da música" hint="as trocas de câmera caem no tempo do beat" />
            )}
          </div>
        )}
        <p className="mt-3 text-[11px] text-ink-4">Corte final: {fmt.time(duration)}</p>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- Corte

export function TrimPanel({ clip, set, onSplit, onSeekSource }: { clip: Clip; set: SetEdits; onSplit: () => void; onSeekSource: (t: number) => void }) {
  const e = clip.edits;
  const nudge = (edge: "trimStart" | "trimEnd", d: number) => set({ [edge]: Math.round((e[edge] + d) * 100) / 100 } as Partial<ClipEdits>);
  const removed = e.manualCuts.reduce((s, c) => s + (c.e - c.s), 0);
  return (
    <>
      <Section title="Início e fim" hint="Ajuste fino — ou arraste as alças amarelas na linha do tempo">
        {(["trimStart", "trimEnd"] as const).map((k) => (
          <div key={k} className="flex items-center justify-between py-2">
            <span className="text-sm text-ink-2">{k === "trimStart" ? "Início" : "Fim"}</span>
            <div className="flex items-center gap-1.5">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => nudge(k, -0.5)}>
                −0,5s
              </button>
              <span className="w-16 text-center font-mono text-xs text-ink-3">{fmt.timecode((k === "trimStart" ? clip.start : clip.end) + e[k])}</span>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => nudge(k, 0.5)}>
                +0,5s
              </button>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => set({ trimStart: 0, trimEnd: 0 })} className="btn btn-ghost btn-sm mt-2">
          <ArrowCounterClockwise className="size-4" /> Restaurar sugestão do Clipo
        </button>
      </Section>
      <Section title="Cortar trechos do meio" hint="Divida no cursor, clique no pedaço na linha do tempo e apague">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onSplit} className="btn btn-soft btn-sm">
            <Scissors className="size-4" /> Dividir aqui <kbd className="ml-1 rounded bg-surface-3 px-1 font-mono text-[10px]">S</kbd>
          </button>
          <button type="button" disabled={!e.splits.length && !e.manualCuts.length} onClick={() => set({ splits: [], manualCuts: [] })} className="btn btn-ghost btn-sm">
            Limpar divisões
          </button>
        </div>
        <p className="mt-3 text-xs text-ink-4">
          Atalhos: <kbd className="font-mono">S</kbd> divide · <kbd className="font-mono">Delete</kbd> apaga o pedaço selecionado · <kbd className="font-mono">Esc</kbd> desmarca
        </p>
        {e.manualCuts.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {e.manualCuts.map((c, i) => (
              <li key={`${c.s}-${c.e}`} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-[13px]">
                <Trash className="size-4 shrink-0 text-ink-4" />
                <button type="button" onClick={() => onSeekSource(c.s)} className="min-w-0 flex-1 text-left font-mono text-xs text-ink-2">
                  {fmt.timecode(c.s)} → {fmt.timecode(c.e)} <span className="text-ink-4">({(c.e - c.s).toFixed(1)} s)</span>
                </button>
                <button type="button" onClick={() => set({ manualCuts: e.manualCuts.filter((_, j) => j !== i) })} className="btn btn-soft btn-sm h-7 px-2 text-xs">
                  Restaurar
                </button>
              </li>
            ))}
          </ul>
        )}
        {removed > 0 && <p className="mt-2 text-[11px] text-ink-4">{removed.toFixed(1)} s removidos à mão</p>}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- IA de voz e música (ElevenLabs)

type Voice = { id: string; name: string; description: string };

type AiAudio = { enabled: boolean; voices: Voice[]; music: boolean; credits: { used: number; limit: number } | null };
let aiAudioCache: Promise<AiAudio> | null = null;

function useAiAudio() {
  const [state, setState] = useState<AiAudio | null>(null);
  useEffect(() => {
    aiAudioCache ??= fetch("/api/ai/voice")
      .then((r) => r.json())
      .then((j: Partial<AiAudio>) => ({ enabled: !!j.enabled, voices: j.voices ?? [], music: !!j.music, credits: j.credits ?? null }))
      .catch(() => ({ enabled: false, voices: [], music: false, credits: null }));
    void aiAudioCache.then(setState);
  }, []);
  return state;
}

function NarrationSection({ clip, set }: { clip: Clip; set: SetEdits }) {
  const ai = useAiAudio();
  const e = clip.edits;
  const [voiceId, setVoiceId] = useState<string>(e.voice?.voiceId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const first = ai?.voices[0]?.id;
    if (!voiceId && first) void Promise.resolve().then(() => setVoiceId(first));
  }, [ai, voiceId]);
  useEffect(() => () => audioRef.current?.pause(), []);

  async function generate() {
    const text = e.hookTitle.trim();
    if (!text) return setError("Escreva o gancho primeiro.");
    setBusy(true);
    setError(null);
    const r = await fetch("/api/ai/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, voiceId }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { url?: string; duration?: number; error?: string } | null;
    setBusy(false);
    if (!r?.ok || !j?.url) return setError(j?.error ?? "Não foi possível gerar a narração.");
    set({ voice: { url: j.url, text, voiceId, duration: j.duration ?? 3, volume: 1 } });
    audioRef.current?.pause();
    audioRef.current = new Audio(j.url);
    void audioRef.current.play().catch(() => {});
  }

  return (
    <Section title="Narração do gancho com IA" hint="Uma voz lê o gancho nos primeiros segundos, por cima do vídeo">
      {!ai ? (
        <div className="skeleton h-10 rounded-xl" />
      ) : !ai.enabled ? (
        <p className="text-xs text-ink-3">A narração com IA não está disponível no momento.</p>
      ) : (
        <>
          <select value={voiceId} onChange={(ev) => setVoiceId(ev.target.value)} className="input text-sm">
            {ai.voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.description ? ` — ${v.description}` : ""}
              </option>
            ))}
          </select>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={generate} disabled={busy} className="btn btn-soft btn-sm">
              <Microphone className="size-4" /> {busy ? "Gerando…" : e.voice ? "Gerar de novo" : "Gerar narração"}
            </button>
            {e.voice && (
              <button type="button" onClick={() => set({ voice: null })} className="btn btn-ghost btn-sm">
                Remover
              </button>
            )}
          </div>
          {ai.credits && (
            <p className="mt-2 text-[11px] text-ink-4">
              ElevenLabs: {ai.credits.used.toLocaleString("pt-BR")} de {ai.credits.limit.toLocaleString("pt-BR")} caracteres usados neste mês
            </p>
          )}
          {e.voice && (
            <>
              <p className="mt-2 text-[11px] text-ink-4">“{e.voice.text}” · {e.voice.duration.toFixed(1)} s · o áudio original abaixa enquanto a voz fala</p>
              <Slider label="Volume da narração" value={e.voice.volume} min={0.3} max={1.5} step={0.05} onChange={(v) => set({ voice: { ...e.voice!, volume: v } })} format={(v) => `${Math.round(v * 100)}%`} />
            </>
          )}
          {error && <p className="mt-2 text-xs text-danger">{error}</p>}
        </>
      )}
    </Section>
  );
}

const MOODS = ["trap energético para cortes rápidos", "lo-fi calmo para podcast", "cinematográfico emocionante", "pop animado e positivo", "suspense misterioso", "phonk agressivo"];

function AiMusicSection({ clip, set, duration }: { clip: Clip; set: SetEdits; duration: number }) {
  const ai = useAiAudio();
  const e = clip.edits;
  const [prompt, setPrompt] = useState(MOODS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ai?.enabled) return null;
  if (!ai.music)
    return (
      <Section title="Trilha original com IA" hint="A ElevenLabs compõe uma música exclusiva no clima do corte">
        <p className="text-xs text-ink-3">Disponível quando a conta da ElevenLabs estiver num plano pago (a partir de US$ 6/mês). Enquanto isso, use as 8 trilhas do Clipo acima — também livres de direitos.</p>
      </Section>
    );

  async function compose() {
    setBusy(true);
    setError(null);
    const r = await fetch("/api/ai/music", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt, seconds: Math.min(60, Math.max(10, Math.ceil(duration))) }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { url?: string; error?: string } | null;
    setBusy(false);
    if (!r?.ok || !j?.url) return setError(j?.error ?? "Não foi possível gerar a trilha.");
    set({ music: { ...e.music, track: null, url: j.url, label: prompt } });
  }

  return (
    <Section title="Trilha original com IA" hint="A ElevenLabs compõe uma música exclusiva, sem direitos autorais, no clima do corte">
      <div className="flex flex-wrap gap-1.5">
        {MOODS.map((m) => (
          <button key={m} type="button" onClick={() => setPrompt(m)} className={cn("chip cursor-pointer text-[11px]", prompt === m && "border-transparent bg-ink text-bg")}>
            {m}
          </button>
        ))}
      </div>
      <input value={prompt} onChange={(ev) => setPrompt(ev.target.value)} className="input mt-2 text-sm" maxLength={200} />
      <button type="button" onClick={compose} disabled={busy} className="btn btn-soft btn-sm mt-2 w-full">
        <WaveSine className="size-4" /> {busy ? "Compondo (até 1 min)…" : "Compor trilha"}
      </button>
      {e.music.url && <p className="mt-2 text-[11px] text-mint">Usando a trilha da IA: “{e.music.label}”</p>}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </Section>
  );
}
