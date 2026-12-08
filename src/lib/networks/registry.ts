import "server-only";
import { youtube } from "./providers/youtube";
import type { DirectPlatform, NetworkProvider } from "./types";

// Official integrations available in this build. Each one stays off until the
// owner sets its credentials and lists it in SOCIAL_DIRECT (see docs/integracoes-oficiais.md).
const PROVIDERS: Partial<Record<DirectPlatform, NetworkProvider>> = { youtube };

export const providerFor = (p: DirectPlatform): NetworkProvider | null => PROVIDERS[p] ?? null;
export const registeredProviders = () => Object.values(PROVIDERS) as NetworkProvider[];
