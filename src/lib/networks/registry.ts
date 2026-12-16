import "server-only";
import { linkedin } from "./providers/linkedin";
import { facebook, instagram } from "./providers/meta";
import { pinterest } from "./providers/pinterest";
import { threads } from "./providers/threads";
import { tiktok } from "./providers/tiktok";
import { youtube } from "./providers/youtube";
import type { DirectPlatform, NetworkProvider } from "./types";

// Official integrations available in this build. Each one stays off until the
// owner sets its credentials and lists it in SOCIAL_DIRECT (see docs/integracoes-oficiais.md).
const PROVIDERS: Record<DirectPlatform, NetworkProvider> = { youtube, instagram, facebook, tiktok, linkedin, threads, pinterest };

export const providerFor = (p: DirectPlatform): NetworkProvider | null => PROVIDERS[p] ?? null;
export const registeredProviders = () => Object.values(PROVIDERS);
