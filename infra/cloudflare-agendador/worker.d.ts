// Types for the tests (the Worker itself is plain JavaScript, pasted into the Cloudflare panel).
type KV = { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void> };
export type AgendaEnv = { CLIPO_URL?: string; CRON_SECRET?: string; VERCEL_BYPASS?: string; AGENDA: KV };
declare const worker: {
  scheduled(event: { cron: string }, env: AgendaEnv, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void>;
  fetch(request: Request, env: AgendaEnv): Promise<Response>;
};
export default worker;
export function tick(env: AgendaEnv, now: number): Promise<{ called: boolean; ok?: boolean; due?: number; next?: string | null; status?: number; error?: string }>;
