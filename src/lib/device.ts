// Device facts the browser does not report everywhere. Safari (iPhone, iPad, Mac) has no
// navigator.deviceMemory, so "unknown" must not be read as "plenty".

export function isAppleMobile(ua: string, touchPoints = 0) {
  return /iPhone|iPod|iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** Memory in GB as far as it is known, with a conservative guess for iPhone/iPad (one tab gets ~1–2 GB). */
export function deviceMemoryGb(nav: { userAgent: string; maxTouchPoints?: number; deviceMemory?: number }): number {
  if (typeof nav.deviceMemory === "number") return nav.deviceMemory;
  if (isAppleMobile(nav.userAgent, nav.maxTouchPoints ?? 0)) return 2;
  return 8;
}

/**
 * Keeps the screen on while a long task runs (export): on phones a locked screen or another app pauses
 * the page and the video stops being generated. Returns a release function; does nothing where the
 * Screen Wake Lock API is missing. The lock is taken again when the page comes back to the front.
 */
export function keepScreenOn(): () => void {
  type Sentinel = { release(): Promise<void> };
  const wl = (typeof navigator !== "undefined" ? (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<Sentinel> } }).wakeLock : undefined) ?? null;
  if (!wl) return () => undefined;
  let sentinel: Sentinel | null = null;
  let done = false;
  const take = () => {
    if (done || document.visibilityState !== "visible") return;
    wl.request("screen")
      .then((s) => {
        if (done) void s.release().catch(() => undefined);
        else sentinel = s;
      })
      .catch(() => undefined);
  };
  take();
  document.addEventListener("visibilitychange", take);
  return () => {
    done = true;
    document.removeEventListener("visibilitychange", take);
    void sentinel?.release().catch(() => undefined);
    sentinel = null;
  };
}
