import "server-only";
import { linkedin } from "./providers/linkedin";
import { facebook, instagram } from "./providers/meta";
import { pinterest } from "./providers/pinterest";
import { threads } from "./providers/threads";
import { tiktok, tiktokSandbox } from "./providers/tiktok";
import { youtube } from "./providers/youtube";
import { isSandboxId, type DirectPlatform, type NetworkProvider } from "./types";

// Official integrations available in this build. Each one stays off until the
// owner sets its credentials and lists it in SOCIAL_DIRECT (see docs/integracoes-oficiais.md).
const PROVIDERS: Record<DirectPlatform, NetworkProvider> = { youtube, instagram, facebook, tiktok, linkedin, threads, pinterest };

export const providerFor = (p: DirectPlatform): NetworkProvider | null => PROVIDERS[p] ?? null;
export const registeredProviders = () => Object.values(PROVIDERS);

/** The provider that owns a connected account: TikTok Sandbox accounts use the sandbox app's keys. */
export const providerForAccount = (a: { id: string; platform: DirectPlatform }): NetworkProvider | null =>
  isSandboxId(a.id) ? (a.platform === "tiktok" ? tiktokSandbox : null) : providerFor(a.platform);

/**
 * TikTok Sandbox is available: its own credentials exist and this is not Production (the sandbox is
 * a developer test app; Production keeps only the official one).
 */
export const tiktokSandboxEnabled = () => process.env.VERCEL_ENV !== "production" && tiktokSandbox.configured();
export { tiktokSandbox };
