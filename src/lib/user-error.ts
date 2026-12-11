// Errors shown to members in Brazilian Portuguese. Browser and engine errors often arrive in English
// ("Failed to fetch", "QuotaExceededError"...): they are explained in Portuguese, keeping the original
// text only as a short technical detail. Messages the Clipo already wrote in Portuguese pass unchanged.

export type ErrorKind = "network" | "memory" | "storage" | "permission" | "format" | "canceled" | "limit" | "other";

const raw = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : typeof e === "string" ? e : "").trim();

export function errorKind(e: unknown): ErrorKind {
  const m = raw(e).toLowerCase();
  if (!m) return "other";
  if (/failed to fetch|networkerror|load failed|network request failed|err_network|sem conexão/.test(m)) return "network";
  if (/quota|no space|sem espaço/.test(m)) return "storage";
  if (/out of memory|allocation failed|array buffer allocation|memória/.test(m)) return "memory";
  if (/notallowed|permission|security ?error|permiss/.test(m)) return "permission";
  if (/decod|codec|notsupported|unsupported|demux|formato/.test(m)) return "format";
  if (/abort|cancel/.test(m)) return "canceled";
  if (/limite|limit|trial_ended|402/.test(m)) return "limit";
  return "other";
}

const MESSAGES: Partial<Record<ErrorKind, string>> = {
  network: "Sem conexão com o servidor. Verifique a internet e tente de novo.",
  storage: "O navegador ficou sem espaço para guardar o vídeo. Libere espaço no aparelho ou exclua projetos antigos.",
  memory: "O navegador ficou sem memória. Feche outras abas ou use um vídeo menor e tente de novo.",
  permission: "O navegador bloqueou essa ação. Permita o acesso e tente de novo.",
  format: "O navegador não conseguiu ler esse vídeo. Tente um arquivo MP4 (H.264) ou outro navegador.",
  canceled: "A operação foi cancelada.",
};

/** Looks like a message the Clipo wrote (Portuguese), not a raw English error. */
const portuguese = (m: string) => /[ãõçáéíóúâêô]|\b(não|falha|erro|tente|vídeo|arquivo|conexão|seu|sua|para|com|limite)\b/i.test(m);

export function userMessage(e: unknown, fallback: string): string {
  const message = e instanceof Error ? e.message.trim() : typeof e === "string" ? e.trim() : "";
  if (message && portuguese(message)) return message;
  const known = MESSAGES[errorKind(e)];
  if (known) return known;
  if (!message) return fallback;
  return `${fallback} (detalhe técnico: ${message.slice(0, 120)})`;
}
