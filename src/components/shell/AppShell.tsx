"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import {
  DotsThreeOutline,
  FilmStrip,
  Flask,
  House,
  Moon,
  Plus,
  Question,
  SignOut,
  SquaresFour,
  Sun,
  UserCircle,
  UserSwitch,
  X,
} from "@phosphor-icons/react";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { Avatar } from "@/components/ui/Avatar";
import { ToastProvider } from "@/components/ui/Toast";
import { setCloudEnabled } from "@/engine/cloud";
import type { Role } from "@/lib/jwt";
import { cn } from "@/lib/utils";
import { NAV, isActive } from "./nav";
import { openTour, WelcomeTour } from "./WelcomeTour";
import { InstallButton } from "@/components/pwa/InstallApp";
import { hours, timeLeft, useUsage, videoLeft, type Usage } from "./useUsage";

export type ShellUser = { name: string; email: string; avatar?: string; role: Role; cloud?: boolean };

function useTheme() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    const current = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    void Promise.resolve().then(() => setTheme(current));
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("clipo-theme", next);
    } catch {}
  };
  return { theme, toggle };
}

function logout() {
  // a full page load on purpose: drops every in-memory state of the session
  fetch("/api/auth/logout", { method: "POST" }).finally(() => {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload clears the session state
    window.location.href = "/login";
  });
}

export function AppShell({ user, children }: { user: ShellUser; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetDrag = useDragControls();
  const [menuOpen, setMenuOpen] = useState(false);
  const immersive = pathname.startsWith("/studio");
  // members get their projects mirrored to the cloud when storage is configured; the demo stays on the device
  setCloudEnabled(user.cloud ?? user.role !== "demo");

  useEffect(() => {
    void Promise.resolve().then(() => {
      setMoreOpen(false);
      setMenuOpen(false);
    });
  }, [pathname, router]);

  const items = NAV.map((s) => ({ ...s, items: s.items.filter((i) => !i.roles || i.roles.includes(user.role)) }));

  // keyboard: N opens a new project
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable) return;
      if (!pathname.startsWith("/studio")) router.push("/criar");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, router]);

  if (immersive) {
    return (
      <ToastProvider>
        <main className="min-h-dvh">{children}</main>
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <div className="min-h-dvh lg:grid lg:grid-cols-[268px_1fr] md:grid md:grid-cols-[76px_1fr]">
        {/* ---------- desktop sidebar ---------- */}
        <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-bg-2 lg:flex">
          <div className="flex h-[72px] items-center px-6">
            <Link href="/dashboard" aria-label="Clipo — início">
              <Logo />
            </Link>
          </div>

          <div className="px-4">
            <Link href="/criar" className="btn btn-primary w-full justify-between pl-4 pr-2">
              <span className="flex items-center gap-2">
                <Plus weight="bold" className="size-4" /> Novo projeto
              </span>
              <span className="rounded-full bg-black/15 px-2 py-0.5 font-mono text-[11px]">N</span>
            </Link>
          </div>

          <nav className="mt-5 flex-1 space-y-6 overflow-y-auto px-3 pb-4 no-scrollbar">
            {items.map((section) => (
              <div key={section.section}>
                <p className="eyebrow mb-2 px-3 text-ink-4">{section.section}</p>
                <ul className="space-y-0.5">
                  {section.items.map((item) => {
                    const active = isActive(pathname, item.href);
                    const Icon = item.icon;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          className={cn(
                            "group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[0.9375rem] font-medium transition-colors",
                            active ? "text-ink" : "text-ink-3 hover:text-ink",
                          )}
                        >
                          {active && (
                            <motion.span
                              layoutId="nav-pill"
                              className="absolute inset-0 rounded-xl bg-surface-2 ring-1 ring-line-2"
                              transition={{ type: "spring", stiffness: 500, damping: 38 }}
                            />
                          )}
                          <Icon weight={active ? "fill" : "regular"} className={cn("relative size-[19px]", active && "text-accent")} />
                          <span className="relative flex-1 truncate">{item.label}</span>
                          {item.badge && (
                            <span className="relative rounded-full bg-butter px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-[#120d07]">
                              {item.badge}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="space-y-3 border-t border-line p-4">
            <button type="button" onClick={openTour} className="flex h-9 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink" data-testid="open-tour">
              <Question className="size-[18px]" /> Como usar o Clipo
            </button>
            <InstallButton className="flex h-9 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink" />
            <UsageCard />
            <div className="relative flex items-center gap-3 rounded-2xl p-1.5">
              <button type="button" onClick={() => setMenuOpen((o) => !o)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left" aria-expanded={menuOpen} aria-label="Menu da conta">
                <Avatar name={user.name} src={user.avatar} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{user.name}</span>
                  <span className="block truncate text-xs text-ink-4">{user.role === "demo" ? "Conta de demonstração" : user.email}</span>
                </span>
              </button>
              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="absolute bottom-[calc(100%+8px)] left-0 right-0 z-50 rounded-2xl border border-line-2 bg-surface-2 p-1.5 shadow-[var(--shadow-lg)]"
                  >
                    <Link href="/configuracoes" onClick={() => setMenuOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm hover:bg-surface-3">
                      <UserCircle className="size-4" /> Perfil e configurações
                    </Link>
                    <button type="button" onClick={logout} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-surface-3">
                      <UserSwitch className="size-4" /> Trocar de conta
                    </button>
                    <button type="button" onClick={logout} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm text-danger hover:bg-surface-3">
                      <SignOut className="size-4" /> Sair
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
              <button type="button" onClick={toggle} className="btn btn-soft btn-icon btn-sm" aria-label="Alternar tema">
                {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </button>
              <button type="button" onClick={logout} className="btn btn-soft btn-icon btn-sm" aria-label="Sair">
                <SignOut className="size-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* ---------- tablet rail ---------- */}
        {/* scrolls when it does not fit (phone held sideways, split screen on tablets) */}
        <aside className="sticky top-0 hidden h-dvh flex-col items-center gap-2 overflow-y-auto overscroll-contain border-r border-line bg-bg-2 py-4 [scrollbar-width:none] md:flex lg:hidden [&>*]:shrink-0" aria-label="Menu">
          <Link href="/dashboard" className="mb-3 shrink-0" aria-label="Clipo — início">
            <LogoMark size={32} />
          </Link>
          <Link href="/criar" className="btn btn-primary btn-icon mb-3" aria-label="Novo projeto">
            <Plus weight="bold" className="size-5" />
          </Link>
          {items.flatMap((s) => s.items).map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={cn(
                  "relative grid size-11 place-items-center rounded-xl transition-colors",
                  active ? "text-accent" : "text-ink-3 hover:bg-surface-2 hover:text-ink",
                )}
              >
                {active && (
                  <motion.span layoutId="rail-pill" className="absolute inset-0 rounded-xl bg-surface-2 ring-1 ring-line-2" />
                )}
                <Icon weight={active ? "fill" : "regular"} className="relative size-[21px]" />
              </Link>
            );
          })}
          <div className="mt-auto flex flex-col items-center gap-2">
            <button type="button" onClick={openTour} className="btn btn-soft btn-icon" aria-label="Como usar o Clipo" title="Como usar o Clipo">
              <Question className="size-4" />
            </button>
            <InstallButton compact className="btn btn-soft btn-icon" />
            <button type="button" onClick={toggle} className="btn btn-soft btn-icon" aria-label="Alternar tema">
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <button type="button" onClick={logout} className="btn btn-soft btn-icon" aria-label="Sair" title="Sair">
              <SignOut className="size-4" />
            </button>
            <span className="shrink-0" title={user.email}>
              <Avatar name={user.name} src={user.avatar} size={36} />
            </span>
          </div>
        </aside>

        {/* ---------- content ---------- */}
        <div className="relative min-w-0">
          {/* mobile top bar */}
          {!immersive && (
            <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-bg/80 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
              <Link href="/dashboard">
                <Logo size={24} className="[&>span:last-child]:text-[1.25rem]" />
              </Link>
              <div className="flex items-center gap-2">
                <button type="button" onClick={toggle} className="btn btn-soft btn-icon btn-sm" aria-label="Alternar tema">
                  {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
                </button>
                <Link href="/configuracoes" aria-label="Perfil">
                  <Avatar name={user.name} src={user.avatar} size={32} />
                </Link>
              </div>
            </header>
          )}

          <motion.main
            key={pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className={cn(!immersive && "pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0")}
          >
            {children}
          </motion.main>
        </div>
      </div>

      {/* ---------- mobile tab bar ---------- */}
      {!immersive && (
        <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-bg/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
          <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-2">
            <TabLink href="/dashboard" label="Início" icon={House} pathname={pathname} />
            <TabLink href="/projetos" label="Projetos" icon={FilmStrip} pathname={pathname} />
            <div className="grid place-items-center">
              <Link
                href="/criar"
                aria-label="Novo projeto"
                className="grid size-14 -translate-y-4 place-items-center rounded-[20px] bg-accent text-accent-ink shadow-[0_14px_30px_-10px_var(--accent)] ring-4 ring-bg transition-transform active:scale-95"
              >
                <Plus weight="bold" className="size-6" />
              </Link>
            </div>
            <TabLink href="/laboratorio" label="Ganchos" icon={Flask} pathname={pathname} />
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className="flex flex-col items-center gap-1 text-[11px] font-medium text-ink-3"
            >
              <DotsThreeOutline weight="fill" className="size-6" />
              Mais
            </button>
          </div>
        </nav>
      )}

      <AnimatePresence>
        {moreOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm md:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMoreOpen(false)}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Mais opções"
              // small phones and landscape: the sheet never grows past the screen and scrolls inside
              className="fixed inset-x-0 bottom-0 z-[61] max-h-[calc(100dvh-0.75rem)] overflow-y-auto overscroll-contain rounded-t-[28px] border-t border-line-2 bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] md:hidden"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              drag="y"
              dragListener={false}
              dragControls={sheetDrag}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.6 }}
              onDragEnd={(_, info) => {
                if (info.offset.y > 80) setMoreOpen(false);
              }}
            >
              {/* drag the handle down to close; the rest of the sheet scrolls normally */}
              <div className="-mx-5 -mt-5 mb-1 cursor-grab touch-none px-5 pb-3 pt-5" onPointerDown={(e) => sheetDrag.start(e)}>
                <div className="mx-auto h-1.5 w-10 rounded-full bg-line-3" />
              </div>
              <div className="mb-4 flex items-center gap-3">
                <Avatar name={user.name} src={user.avatar} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{user.name}</p>
                  <p className="truncate text-xs text-ink-3">{user.email}</p>
                </div>
                <button type="button" className="btn btn-soft btn-icon btn-sm" onClick={() => setMoreOpen(false)} aria-label="Fechar">
                  <X className="size-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {items
                  .flatMap((s) => s.items)
                  .map((item) => {
                    const Icon = item.icon;
                    const active = isActive(pathname, item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cn(
                          "flex flex-col items-center gap-2 rounded-2xl border p-3 text-center text-xs font-medium",
                          active ? "border-accent/40 bg-accent-soft text-ink" : "border-line bg-surface-2 text-ink-2",
                        )}
                      >
                        <Icon weight={active ? "fill" : "regular"} className={cn("size-6", active && "text-accent")} />
                        {item.label}
                      </Link>
                    );
                  })}
              </div>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  openTour();
                }}
                className="btn btn-soft mt-4 w-full"
              >
                <Question className="size-4" /> Como usar o Clipo
              </button>
              <InstallButton className="btn btn-soft mt-2 w-full" />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={toggle} className="btn btn-soft">
                  {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />} Tema {theme === "dark" ? "claro" : "escuro"}
                </button>
                <button type="button" onClick={logout} className="btn btn-ghost">
                  <SignOut className="size-4" /> Sair
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
      <WelcomeTour email={user.email} />
    </ToastProvider>
  );
}

function TabLink({
  href,
  label,
  icon: Icon,
  pathname,
}: {
  href: string;
  label: string;
  icon: typeof SquaresFour;
  pathname: string;
}) {
  const active = isActive(pathname, href);
  return (
    <Link href={href} className={cn("relative flex flex-col items-center gap-1 text-[11px] font-medium", active ? "text-ink" : "text-ink-3")}>
      <Icon weight={active ? "fill" : "regular"} className={cn("size-6", active && "text-accent")} />
      {label}
      {active && <motion.span layoutId="tab-dot" className="absolute -bottom-1.5 size-1 rounded-full bg-accent" />}
    </Link>
  );
}

function UsageCard() {
  const usage = useUsage();
  const [now] = useState(() => Date.now());
  if (!usage) return <div className="skeleton h-[92px] rounded-2xl" />;
  if (usage.trial) return <TrialCard trial={usage.trial} remaining={usage.remainingSeconds ?? 0} used={usage.usedSeconds} limit={usage.limitSeconds ?? 1} />;
  const used = usage.usedSeconds;
  const limit = usage.limitSeconds;
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const days = Math.max(0, Math.ceil((new Date(usage.periodEnd).getTime() - now) / 86_400_000));
  return (
    <Link href="/planos" className="block rounded-2xl border border-line bg-surface p-3.5 transition-colors hover:border-line-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-ink-2">{usage.unlimited ? "Administrador · acesso total" : `Plano ${usage.planName}`}</span>
        <span className="font-mono text-[11px] text-ink-3">{limit ? `${hours(used)}h / ${hours(limit)}h` : `${hours(used)}h · sem limite`}</span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className={cn("h-full rounded-full", pct > 90 ? "bg-danger" : "bg-gradient-to-r from-accent to-butter")} style={{ width: `${limit ? Math.max(2, pct) : 100}%`, opacity: limit ? 1 : 0.35 }} />
      </div>
      <p className="mt-2 text-[11px] text-ink-4">
        Renova em {days} {days === 1 ? "dia" : "dias"} · horas de vídeo transcrito
      </p>
    </Link>
  );
}

/** Free trial: time and video hours left, and the way to subscribe when either runs out. */
function TrialCard({ trial, remaining, used, limit }: { trial: NonNullable<Usage["trial"]>; remaining: number; used: number; limit: number }) {
  // the countdown refreshes every minute; the clock lives in state so render stays pure
  const [now, setNow] = useState(() => Date.parse(trial.endsAt) - trial.remainingMs);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const ended = trial.expired || Date.parse(trial.endsAt) <= now;
  const blocked = ended || trial.exhausted;
  const pct = Math.min(100, (used / limit) * 100);
  return (
    <Link href="/planos" className={cn("block rounded-2xl border bg-surface p-3.5 transition-colors hover:border-line-2", blocked ? "border-danger/40" : "border-line")}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-2">Teste grátis</span>
        <span className="font-mono text-[11px] text-ink-3">{ended ? "encerrado" : `${timeLeft(trial.endsAt, now)} restantes`}</span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className={cn("h-full rounded-full", pct > 90 || blocked ? "bg-danger" : "bg-gradient-to-r from-accent to-butter")} style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
      <p className="mt-2 text-[11px] text-ink-4">
        {blocked ? (
          <span className="font-semibold text-accent">{ended ? "O teste terminou" : "As 2 h de vídeo acabaram"} · Assinar para continuar</span>
        ) : (
          `${videoLeft(remaining)} de vídeo restantes · Assine quando quiser`
        )}
      </p>
    </Link>
  );
}
