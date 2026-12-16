"use client";

import { feedbackEnabled, setFeedbackEnabled } from "@/lib/feedback-client";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Bell, Camera, CheckCircle, Circle, Copy, Key, MagicWand, Palette, UserCircle } from "@phosphor-icons/react";
import { CaptionStylePicker } from "@/components/editor/CaptionStylePicker";
import { Avatar } from "@/components/ui/Avatar";
import { useToast } from "@/components/ui/Toast";
import { captionFontClass } from "@/engine/captionFonts";
import { styleById } from "@/engine/captions";
import { EDIT_PRESETS, presetById } from "@/engine/presets";
import type { IntegrationStatus } from "@/lib/env";
import { askPermission, notifyPrefs, setNotifyPref, type NotifyKind } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { brDateTime, DEFAULT_TZ, zoneLabel } from "@/lib/schedule";
import { deviceZone, useTimeZone } from "@/lib/useTimeZone";

type Brand = { captionStyle?: string; editPreset?: string; cta?: string; handle?: string; dictionary?: string; styleNote?: string; styleOverrides?: Record<string, unknown> | null };

const TABS = [
  { id: "perfil", label: "Perfil", icon: UserCircle },
  { id: "marca", label: "Brand kit", icon: Palette },
  { id: "integracoes", label: "Integrações", icon: Key },
  { id: "notificacoes", label: "Fuso e avisos", icon: Bell },
] as const;

type Props = {
  user: { name: string; email: string; avatar?: string; role: string };
  /** null for customers: the services panel is an admin diagnostic */
  status: IntegrationStatus | null;
  webhookUrl: string;
  store: string;
};

async function resizeImage(file: File, size = 256): Promise<string> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const s = Math.min(bmp.width, bmp.height);
  ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.82);
}

export function SettingsView({ user, status, webhookUrl, store }: Props) {
  const toast = useToast();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("perfil");
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [avatar, setAvatar] = useState(user.avatar);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const demo = user.role === "demo";

  async function saveProfile(patch: Record<string, unknown>) {
    setSaving(true);
    const r = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
    const data = (await r.json().catch(() => ({}))) as { error?: string; emailRequest?: string | null; demo?: boolean };
    setSaving(false);
    if (!r.ok) return toast({ title: "Não foi possível salvar", body: data.error, tone: "error" });
    if (data.demo) return toast({ title: "Conta de demonstração", body: "Na conta real, isso fica salvo no seu perfil.", tone: "info" });
    if (data.emailRequest) toast({ title: "Confirme o novo e-mail", body: `Enviamos um link para ${data.emailRequest}. Seu acesso continua ligado ao e-mail da compra.`, tone: "info" });
    else toast({ title: "Perfil atualizado" });
  }

  return (
    <div className={cn("mx-auto max-w-[1100px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9", captionFontClass)}>
      <p className="eyebrow mb-2">Conta</p>
      <h1 className="text-[2rem] font-bold leading-none tracking-[-0.045em] sm:text-[2.6rem]">Configurações</h1>

      <div className="mt-6 grid gap-6 md:grid-cols-[220px_1fr]">
        <nav className="no-scrollbar flex gap-1 overflow-x-auto md:flex-col">
          {TABS.filter((t) => t.id !== "integracoes" || status).map((t) => {
            const Icon = t.icon;
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn("relative flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors", on ? "text-ink" : "text-ink-3 hover:text-ink")}
              >
                {on && <motion.span layoutId="settings-tab" className="absolute inset-0 rounded-xl bg-surface-2 ring-1 ring-line-2" />}
                <Icon weight={on ? "fill" : "regular"} className={cn("relative size-5", on && "text-accent")} />
                <span className="relative">{t.label}</span>
              </button>
            );
          })}
        </nav>

        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          {tab === "perfil" && (
            <>
              <Panel title="Foto e nome" sub="Como você aparece no Clipo">
                <div className="flex items-center gap-4">
                  <button type="button" onClick={() => fileRef.current?.click()} className="group relative rounded-full" aria-label="Trocar foto">
                    <Avatar name={name} src={avatar} size={76} />
                    <span className="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <Camera className="size-6" />
                    </span>
                  </button>
                  <div className="text-sm text-ink-3">
                    <button type="button" className="btn btn-soft btn-sm" onClick={() => fileRef.current?.click()}>
                      Trocar foto
                    </button>
                    <p className="mt-1.5 text-xs">JPG ou PNG, recortada em quadrado.</p>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await resizeImage(f);
                      setAvatar(url);
                      await saveProfile({ avatar: url });
                    }}
                  />
                </div>
                <label className="mt-5 block">
                  <span className="label mb-2 block">Nome</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} className="input" />
                </label>
                <button type="button" disabled={saving || name.trim().length < 2} onClick={() => saveProfile({ name })} className="btn btn-primary mt-4">
                  Salvar
                </button>
              </Panel>
              <Panel title="E-mail" sub="O acesso é liberado pelo e-mail usado na compra">
                <input value={email} onChange={(e) => setEmail(e.target.value)} className="input" type="email" disabled={demo} />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button type="button" disabled={saving || email === user.email} onClick={() => saveProfile({ email })} className="btn btn-soft">
                    Trocar e-mail
                  </button>
                  <span className="text-xs text-ink-4">Senha não é necessária — você entra com Google ou com o e-mail da compra.</span>
                </div>
              </Panel>
            </>
          )}

          {tab === "marca" && <BrandKit demo={demo} />}

          {tab === "integracoes" && status && (
            <>
              <Panel title="Webhook da Cakto" sub="Libera e bloqueia o acesso automaticamente conforme o pagamento">
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-xl bg-surface-2 px-3 py-2.5 font-mono text-xs text-ink-2">{webhookUrl}</code>
                  <button
                    type="button"
                    className="btn btn-soft btn-icon"
                    aria-label="Copiar URL"
                    onClick={() => {
                      void navigator.clipboard.writeText(webhookUrl);
                      toast({ title: "URL copiada" });
                    }}
                  >
                    <Copy className="size-4" />
                  </button>
                </div>
                <p className="mt-2 text-xs text-ink-4">
                  Na Cakto: Integrações → Webhooks → cole esta URL e marque compra aprovada, reembolso, chargeback, assinatura cancelada e renovada.
                </p>
              </Panel>
              <Panel title="Serviços" sub="O que já está ligado neste ambiente">
                <ul className="divide-y divide-line">
                  {[
                    ["Banco de dados", status.database, status.database ? "Postgres (Neon)" : `local (${store})`],
                    ["Login com Google", status.google, "Google Identity"],
                    ["Webhook Cakto", status.cakto, "segredo configurado"],
                    ["Transcrição", true, status.transcriptionProvider ?? "no aparelho (Whisper local)"],
                    ["IA que avalia cortes e escreve ganchos", status.ai, status.aiProvider ?? ""],
                    ["YouTube (dados públicos)", status.youtube, "YouTube Data API"],
                    ["Armazenamento na nuvem", status.storage, status.storageProvider ?? ""],
                    ["Importar do Google Drive (seletor oficial)", status.drivePicker, "Google Picker · drive.file"],
                    ["Tradução de legendas (gratuita)", status.translation, "Groq"],
                    ["Conexão e publicação nas redes", status.social, "Zernio (alternativa)"],
                    ["YouTube oficial", status.official.youtube.enabled, status.official.youtube.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "YouTube Data API · sem credenciais"],
                    ["Instagram oficial", status.official.instagram.enabled, status.official.instagram.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "Instagram Login · sem credenciais"],
                    ["Facebook oficial (Páginas)", status.official.facebook.enabled, status.official.facebook.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "Facebook Login · sem credenciais"],
                    ["TikTok oficial", status.official.tiktok.enabled, status.official.tiktok.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "Content Posting API · sem credenciais"],
                    ["LinkedIn oficial (perfil)", status.official.linkedin.enabled, status.official.linkedin.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "Share on LinkedIn · sem credenciais"],
                    ["Threads oficial (perfil)", status.official.threads.enabled, status.official.threads.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "Threads API · sem credenciais"],
                    ["Pinterest oficial (Pins em vídeo)", status.official.pinterest.enabled, status.official.pinterest.credentials ? "credenciais presentes · ative em SOCIAL_DIRECT" : "Pinterest API v5 · sem credenciais"],
                    ["Agendamento próprio (Instagram/TikTok/LinkedIn/Threads/Pinterest)", status.official.scheduler, "CRON_SECRET + agendador a cada 5 min (Cloudflare Worker, gratuito)"],
                    ["Narração e trilhas com IA", status.voice, "ElevenLabs"],
                    ["E-mails", status.email, "Resend"],
                  ].map(([label, on, detail]) => (
                    <li key={label as string} className="flex items-center gap-3 py-3 text-sm">
                      {on ? <CheckCircle weight="fill" className="size-5 text-mint" /> : <Circle className="size-5 text-ink-4" />}
                      <span className="flex-1">{label as string}</span>
                      <span className="text-xs text-ink-4">{on ? (detail as string) : "não configurado"}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </>
          )}

          {tab === "notificacoes" && (
            <>
              <TimeZonePanel demo={demo} />
              <Notifications />
              <ImprovePanel />
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}

const ZONES = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Cuiaba",
  "America/Porto_Velho",
  "America/Rio_Branco",
  "America/Noronha",
  "America/Fortaleza",
  "America/Belem",
  "America/Recife",
  "America/Bahia",
  "Europe/Lisbon",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "UTC",
];

/** Time zone used to schedule posts and show dates (America/Sao_Paulo by default). */
/** Anonymous statistics that help improve the editing engine (lib/feedback.ts); on by default, opt-out here. */
function ImprovePanel() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    void Promise.resolve().then(() => setOn(feedbackEnabled()));
  }, []);
  return (
    <Panel title="Ajudar a melhorar o Clipo" sub="Estatísticas anônimas de uso, sem conteúdo dos seus vídeos">
      <button
        type="button"
        onClick={() => {
          setFeedbackEnabled(!on);
          setOn(!on);
        }}
        className="flex w-full items-center gap-3 py-2 text-left"
        aria-pressed={on}
        data-testid="feedback-toggle"
      >
        <span className="flex-1">
          <span className="block text-sm font-medium">Enviar estatísticas anônimas</span>
          <span className="block text-xs text-ink-4">
            Estilos usados, cortes aprovados ou rejeitados, tipos de ajuste manual e erros de processamento. Nunca enviamos vídeos, áudios, transcrições, legendas, títulos, nomes de arquivo nem seu e-mail. Nada disso treina o Clipo automaticamente. As avaliações com 👍 e 👎 nos cortes são sempre opcionais.
          </span>
        </span>
        <span className="toggle" data-on={on} />
      </button>
    </Panel>
  );
}

function TimeZonePanel({ demo }: { demo: boolean }) {
  const [tz, save] = useTimeZone();
  const toast = useToast();
  const device = deviceZone();
  const options = [...new Set([tz, ...(device ? [device] : []), ...ZONES])];
  const pick = async (v: string) => {
    if (demo) return toast({ title: "Na conta de demonstração o fuso não é salvo", tone: "info" });
    toast((await save(v)) ? { title: `Fuso salvo: ${zoneLabel(v)}`, tone: "success" } : { title: "Não foi possível salvar o fuso", tone: "error" });
  };
  return (
    <Panel title="Fuso horário" sub="Usado para agendar publicações e mostrar datas (dia/mês/ano)">
      <select className="input text-sm" value={tz} onChange={(e) => void pick(e.target.value)} aria-label="Fuso horário">
        {options.map((z) => (
          <option key={z} value={z}>
            {zoneLabel(z)}
            {z === DEFAULT_TZ ? " · padrão" : ""}
            {z === device ? " · deste aparelho" : ""}
          </option>
        ))}
      </select>
      <p className="mt-2 text-xs text-ink-4">Agora: {brDateTime(new Date(), tz)}.</p>
      {device && device !== tz && <p className="mt-1 text-xs text-ink-3">Este aparelho está em {zoneLabel(device)}. Os agendamentos seguem o fuso escolhido acima.</p>}
    </Panel>
  );
}

function Notifications() {
  const [prefs, setPrefs] = useState<Record<NotifyKind, boolean>>({ ready: true, export: true });
  const [perm, setPerm] = useState<string>("default");
  useEffect(() => {
    void Promise.resolve().then(() => {
      setPrefs(notifyPrefs());
      setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    });
  }, []);
  const rows: { kind: NotifyKind; label: string; hint: string }[] = [
    { kind: "ready", label: "Cortes prontos", hint: "quando o Clipo terminar de processar um vídeo" },
    { kind: "export", label: "Exportação concluída", hint: "quando o MP4 terminar de renderizar" },
  ];
  return (
    <Panel title="Avisos no navegador" sub="Para você poder trocar de aba enquanto o Clipo trabalha">
      {perm !== "granted" && (
        <div className="mb-3 rounded-xl border border-line bg-surface-2 p-3 text-sm">
          {perm === "unsupported" ? (
            "Este navegador não mostra notificações."
          ) : perm === "denied" ? (
            "As notificações estão bloqueadas para este site. Libere nas configurações do navegador (ícone de cadeado na barra de endereço)."
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={async () => setPerm(await askPermission())}>
              <Bell className="size-4" /> Permitir notificações
            </button>
          )}
        </div>
      )}
      {rows.map((n) => (
        <button
          key={n.kind}
          type="button"
          onClick={() => {
            const v = !prefs[n.kind];
            setNotifyPref(n.kind, v);
            setPrefs((p) => ({ ...p, [n.kind]: v }));
          }}
          className="flex w-full items-center gap-3 border-b border-line py-3 text-left last:border-0"
          aria-pressed={prefs[n.kind]}
        >
          <span className="flex-1">
            <span className="block text-sm font-medium">{n.label}</span>
            <span className="block text-xs text-ink-4">{n.hint}</span>
          </span>
          <span className="toggle" data-on={prefs[n.kind]} />
        </button>
      ))}
      <p className="mt-3 text-xs text-ink-4">Lembretes de posts agendados chegam pelas próprias redes — o Clipo publica no horário marcado.</p>
    </Panel>
  );
}

function BrandKit({ demo }: { demo: boolean }) {
  const toast = useToast();
  const [brand, setBrand] = useState<Brand | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : { brand: {} }))
      .then((j: { brand?: Brand }) => setBrand(j.brand ?? {}))
      .catch(() => setBrand({}));
  }, []);

  async function save(patch: Brand, quiet = false) {
    setBrand((b) => ({ ...(b ?? {}), ...patch }));
    try {
      const kit = JSON.parse(localStorage.getItem("clipo-brand-kit") ?? "{}");
      localStorage.setItem("clipo-brand-kit", JSON.stringify({ ...kit, ...patch }));
    } catch {}
    setSaving(true);
    const r = await fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ brand: patch }) }).catch(() => null);
    setSaving(false);
    if (!quiet) toast(r?.ok ? { title: demo ? "Salvo neste aparelho" : "Brand kit salvo", body: demo ? "Na conta real ele segue você em qualquer aparelho." : undefined } : { title: "Não foi possível salvar", tone: "error" });
  }

  if (!brand) return <div className="skeleton h-64 rounded-[22px]" />;
  return (
    <>
      <Panel title="Receita de edição padrão" sub="Câmera, transições, sons e cor usados nos novos projetos">
        <div className="grid gap-1.5 sm:grid-cols-2">
          {EDIT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => save({ editPreset: p.id })}
              className={cn("rounded-xl border px-3 py-2 text-left transition-colors", (brand.editPreset ?? "viral") === p.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-3")}
            >
              <span className="block text-sm font-semibold">{p.name}</span>
              <span className="block text-[11px] text-ink-4">{p.description}</span>
            </button>
          ))}
        </div>
      </Panel>
      {brand.styleNote && (
        <Panel title="Estilo aprendido" sub="Do vídeo de referência que você enviou">
          <div className="flex items-start gap-3">
            <MagicWand weight="fill" className="mt-0.5 size-5 shrink-0 text-lilac" />
            <p className="flex-1 text-sm text-ink-2">{brand.styleNote}</p>
          </div>
          <p className="mt-2 text-xs text-ink-4">
            Base: {presetById(brand.editPreset ?? "viral").name} · legenda {styleById(brand.captionStyle ?? "marca-texto").name}
          </p>
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => save({ styleNote: "", styleOverrides: null })}>
            Esquecer este estilo
          </button>
        </Panel>
      )}
      <Panel title="Estilo padrão de legenda" sub={`Hoje: ${styleById(brand.captionStyle ?? "marca-texto").name}`}>
        <CaptionStylePicker value={brand.captionStyle ?? "marca-texto"} onChange={(id) => save({ captionStyle: id })} />
      </Panel>
      <Panel title="Identidade" sub="Seu @ e a chamada que aparece no fim dos cortes">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label mb-2 block">Seu @ principal</span>
            <input className="input" placeholder="@seuperfil" defaultValue={brand.handle ?? ""} onBlur={(e) => e.target.value !== (brand.handle ?? "") && save({ handle: e.target.value.trim() })} />
          </label>
          <label>
            <span className="label mb-2 block">CTA padrão</span>
            <input className="input" placeholder="Siga para mais dicas" defaultValue={brand.cta ?? ""} maxLength={40} onBlur={(e) => e.target.value !== (brand.cta ?? "") && save({ cta: e.target.value.trim() })} />
          </label>
        </div>
      </Panel>
      <Panel title="Dicionário" sub="Palavras que a transcrição costuma errar (seu nome, sua marca, termos técnicos)">
        <textarea
          className="input h-auto resize-none py-2.5 text-sm"
          rows={3}
          placeholder="Clipo, Bia Rocha, CDB, Nubank…"
          defaultValue={brand.dictionary ?? ""}
          maxLength={600}
          onBlur={(e) => e.target.value !== (brand.dictionary ?? "") && save({ dictionary: e.target.value.trim() })}
        />
        <p className="mt-2 text-xs text-ink-4">{saving ? "Salvando…" : "Salvo automaticamente ao sair do campo."}</p>
      </Panel>
    </>
  );
}

function Panel({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="font-semibold">{title}</h2>
      <p className="mb-4 text-sm text-ink-3">{sub}</p>
      {children}
    </section>
  );
}
