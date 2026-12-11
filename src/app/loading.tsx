// Shown at once while the logged-in area loads (first visit after login, a cold server or a slow
// mobile network): never a blank white screen. It wraps the (app) layout, which reads the session.
export default function Loading() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg px-6 text-center" role="status" aria-live="polite" data-testid="app-loading">
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/pwa/icon-192.png" alt="" width={64} height={64} className="mx-auto size-16 animate-pulse rounded-2xl" />
        <p className="mt-4 font-semibold text-ink">Carregando o Clipo…</p>
        <p className="mt-1 text-sm text-ink-3">Na primeira vez do dia, isso pode levar alguns segundos.</p>
      </div>
    </div>
  );
}
