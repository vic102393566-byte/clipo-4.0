import "server-only";
import { cred, credInfo } from "./credentials";
import { YOUTUBE_SCOPES } from "./providers/youtube";
import { clientKeyProblem } from "./providers/tiktok";
import { LINKEDIN_SCOPES, linkedinVersion } from "./providers/linkedin";
import { igMode, META_PERMISSIONS, metaConfig } from "./providers/meta";
import { PINTEREST_SCOPES } from "./providers/pinterest";
import { THREADS_SCOPES } from "./providers/threads";
import { lastBeat, schedulerMode, schedulerReady } from "./scheduler";
import { DIRECT_PLATFORMS, type DirectPlatform } from "./types";

// Administrator diagnosis of the official integrations. Only harmless calls:
// each network is asked to validate the app's own credentials (a fake
// authorization code, an app token or the login page with our redirect URI).
// Nothing is published, no member token is used, no secret is returned.

export type CheckState = "ok" | "erro" | "aviso" | "pendente";
export type Check = { name: string; state: CheckState; detail: string };
export type Diagnosis = {
  platform: DirectPlatform;
  label: string;
  enabled: boolean;
  listed: boolean;
  variables: { name: string; present: boolean; cleaned: boolean; length: number }[];
  redirectUri: string;
  console: string;
  checks: Check[];
};

type Fetch = typeof fetch;
const FAKE_CODE = "clipo-diagnostico-codigo-invalido";
const listed = (p: string) => new Set((process.env.SOCIAL_DIRECT ?? "").split(/[,;\s]+/).map((s) => s.trim().toLowerCase())).has(p);
const v = (name: string, ...alt: string[]) => {
  const i = credInfo(name, ...alt);
  return { name: i.name ?? name, present: i.present, cleaned: i.cleaned, length: i.length };
};
const json = async (r: Response) => (await r.json().catch(() => null)) as Record<string, unknown> | null;
const str = (x: unknown) => (typeof x === "string" ? x : x && typeof x === "object" ? JSON.stringify(x) : "").slice(0, 200);
const cleanedNote = (vars: Diagnosis["variables"]): Check[] =>
  vars.filter((x) => x.cleaned).map((x) => ({ name: x.name, state: "aviso", detail: "O valor tinha espaços, quebra de linha ou aspas. O Clipo já os ignora; se quiser, regrave a variável sem eles." }));

/** Google's login page with our redirect URI: an error page names the problem (redirect_uri_mismatch…). */
export async function probeGoogleRedirect(clientId: string, redirectUri: string, f: Fetch = fetch): Promise<Check> {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: YOUTUBE_SCOPES.join(" "), access_type: "offline", state: "diagnostico" });
  const r = await f(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, { redirect: "manual", cache: "no-store" });
  const loc = r.headers.get("location") ?? "";
  const m = loc.match(/[?&]authError=([^&]+)/);
  if (!m) return { name: "URI de redirecionamento no Google", state: "ok", detail: `Aceita: ${redirectUri}` };
  let text = "";
  try {
    text = Buffer.from(decodeURIComponent(m[1]).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("latin1");
  } catch {}
  const code = text.match(/[a-z_]{6,}/)?.[0] ?? "erro";
  if (code === "redirect_uri_mismatch") return { name: "URI de redirecionamento no Google", state: "erro", detail: `Não cadastrada no cliente OAuth: ${redirectUri}` };
  return { name: "URI de redirecionamento no Google", state: "erro", detail: `O Google recusou o login (${code}).` };
}

async function youtube(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/youtube`;
  const variables = [v("YOUTUBE_CLIENT_ID", "NEXT_PUBLIC_GOOGLE_CLIENT_ID"), v("YOUTUBE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET")];
  const id = cred("YOUTUBE_CLIENT_ID", "NEXT_PUBLIC_GOOGLE_CLIENT_ID");
  const secret = cred("YOUTUBE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET");
  const checks: Check[] = cleanedNote(variables);
  if (id) checks.push(await probeGoogleRedirect(id, redirectUri, f).catch((e) => ({ name: "URI de redirecionamento no Google", state: "pendente" as const, detail: `Sem resposta do Google: ${str(e?.message)}` })));
  if (id && secret) {
    const r = await f("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: id, client_secret: secret, code: FAKE_CODE, grant_type: "authorization_code", redirect_uri: redirectUri }), cache: "no-store" });
    const j = await json(r);
    const err = str(j?.error);
    checks.push(
      err === "invalid_grant"
        ? { name: "Client ID + Client secret", state: "ok", detail: "O Google reconheceu o par (o código de teste foi recusado, como esperado)." }
        : err === "invalid_client" || err === "unauthorized_client"
          ? { name: "Client ID + Client secret", state: "erro", detail: `O Google recusou o cliente (${err}): o secret não confere com o Client ID.` }
          : { name: "Client ID + Client secret", state: "pendente", detail: `Resposta inesperada do Google: ${err || r.status}` },
    );
  } else checks.push({ name: "Credenciais", state: "erro", detail: "Falta o Client secret (YOUTUBE_CLIENT_SECRET ou GOOGLE_CLIENT_SECRET)." });
  return { platform: "youtube", label: "YouTube", enabled: listed("youtube") && Boolean(id && secret), listed: listed("youtube"), variables, redirectUri, console: "https://console.cloud.google.com/auth/clients", checks };
}

async function tiktok(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/tiktok`;
  const variables = [v("TIKTOK_CLIENT_KEY"), v("TIKTOK_CLIENT_SECRET")];
  const key = cred("TIKTOK_CLIENT_KEY");
  const secret = cred("TIKTOK_CLIENT_SECRET");
  const checks: Check[] = cleanedNote(variables);
  const problem = key ? clientKeyProblem(key) : null;
  if (problem) checks.push({ name: "Client key", state: "erro", detail: problem });
  if (key && secret && !problem) {
    const r = await f("https://open.tiktokapis.com/v2/oauth/token/", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: key, client_secret: secret, grant_type: "client_credentials" }), cache: "no-store" });
    const j = await json(r);
    const err = str(j?.error);
    checks.push(
      j?.access_token
        ? { name: "Client key + Client secret", state: "ok", detail: "O TikTok reconheceu o par de credenciais." }
        : err === "invalid_client"
          ? { name: "Client key + Client secret", state: "erro", detail: "O TikTok não reconhece o Client key/secret. Copie os dois do mesmo lugar: do app em produção ou do sandbox (cada um tem o seu par)." }
          : { name: "Client key + Client secret", state: "pendente", detail: `O TikTok não confirmou nem recusou o par (${err || r.status}).` },
    );
  } else if (!key || !secret) checks.push({ name: "Credenciais", state: "erro", detail: "Faltam TIKTOK_CLIENT_KEY e/ou TIKTOK_CLIENT_SECRET." });
  checks.push({ name: "Login Kit (web)", state: "pendente", detail: `Cadastre exatamente ${redirectUri}. Enquanto o app não for aprovado, use as credenciais do sandbox e entre com uma conta adicionada como usuário-alvo.` });
  return { platform: "tiktok", label: "TikTok", enabled: listed("tiktok") && Boolean(key && secret), listed: listed("tiktok"), variables, redirectUri, console: "https://developers.tiktok.com/apps", checks };
}

/** Shared checks of the single Meta app (Facebook Login for Business serves both networks). */
async function metaChecks(platform: "facebook" | "instagram", origin: string, f: Fetch): Promise<Check[]> {
  const id = cred("META_APP_ID");
  const secret = cred("META_APP_SECRET");
  const config = metaConfig(platform);
  const checks: Check[] = [];
  if (!id || !secret) {
    checks.push({ name: "Credenciais", state: "erro", detail: "Faltam META_APP_ID e/ou META_APP_SECRET (App settings → Basic no painel da Meta)." });
    return checks;
  }
  const V = process.env.META_GRAPH_VERSION || "v27.0";
  const r = await f(`https://graph.facebook.com/${V}/oauth/access_token?${new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "client_credentials" })}`, { cache: "no-store" });
  const j = await json(r);
  const appToken = str(j?.access_token);
  const refused = str((j?.error as Record<string, unknown>)?.message);
  checks.push(
    appToken
      ? { name: "App ID + App secret", state: "ok", detail: "A Meta reconheceu o par App ID + chave secreta." }
      : /client secret|app secret/i.test(refused)
        ? { name: "App ID + App secret", state: "erro", detail: `A Meta recusou a chave secreta para este App ID (${refused}). Copie "Chave secreta do aplicativo" em Configurações do app → Básico do mesmo app cujo ID está em META_APP_ID. Não use a chave secreta do Instagram (caso de uso do Instagram) nem o "Token do cliente". Depois, faça um novo deploy da Preview.` }
        : { name: "App ID + App secret", state: "erro", detail: `A Meta recusou o app: ${refused || r.status}` },
  );
  if (appToken) {
    const app = await f(`https://graph.facebook.com/${V}/${id}?fields=name,privacy_policy_url,terms_of_service_url,app_domains&access_token=${encodeURIComponent(appToken)}`, { cache: "no-store" })
      .then(json)
      .catch(() => null);
    if (app && !app.error) {
      const host = new URL(origin).hostname;
      const domains = Array.isArray(app.app_domains) ? (app.app_domains as string[]) : [];
      checks.push({ name: "App", state: "ok", detail: `Nome: ${str(app.name) || "—"}` });
      checks.push(app.privacy_policy_url ? { name: "Política de privacidade", state: "ok", detail: str(app.privacy_policy_url) } : { name: "Política de privacidade", state: "erro", detail: `Cadastre ${origin}/privacidade em App settings → Basic.` });
      checks.push(app.terms_of_service_url ? { name: "Termos de uso", state: "ok", detail: str(app.terms_of_service_url) } : { name: "Termos de uso", state: "aviso", detail: `Cadastre ${origin}/termos em App settings → Basic.` });
      checks.push(domains.some((d) => host === d || host.endsWith(`.${d}`)) ? { name: "Domínio do app", state: "ok", detail: domains.join(", ") } : { name: "Domínio do app", state: "aviso", detail: `Adicione ${host} em App settings → Basic → App domains.` });
    } else checks.push({ name: "Dados do app", state: "pendente", detail: "A Meta não devolveu os dados do app; confira manualmente política, termos e domínio." });
  }
  checks.push(
    config
      ? /^\d{6,}$/.test(config)
        ? { name: "ID da configuração (config_id)", state: "ok", detail: `Login do Facebook para Empresas com a configuração ${config}.` }
        : { name: "ID da configuração (config_id)", state: "erro", detail: "O ID da configuração deve ter só números (Facebook Login for Business → Configurations)." }
      : platform === "instagram"
        ? { name: "ID da configuração (config_id)", state: "erro", detail: "Defina META_LOGIN_CONFIG_ID (ou META_IG_CONFIG_ID). Sem ele o Instagram tenta o login direto do Instagram, que a Meta não oferece para apps novos." }
        : { name: "ID da configuração (config_id)", state: "aviso", detail: "Sem META_LOGIN_CONFIG_ID o Facebook usa o login clássico com permissões. Apps novos devem usar a configuração do Login do Facebook para Empresas." },
  );
  checks.push({ name: "Permissões da configuração", state: "pendente", detail: `Marque somente: ${META_PERMISSIONS[platform].join(", ")}. Tipo de token: "User access token" (cada cliente entra com a própria conta).` });
  checks.push({ name: "Exclusão de dados", state: "pendente", detail: `Data Deletion Request URL e Deauthorize callback URL: ${origin}/api/social/meta/deletion` });
  return checks;
}

async function facebook(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/facebook`;
  const variables = [v("META_APP_ID"), v("META_APP_SECRET"), v("META_LOGIN_CONFIG_ID", "META_FB_CONFIG_ID")];
  const ok = Boolean(cred("META_APP_ID") && cred("META_APP_SECRET"));
  const checks: Check[] = [...cleanedNote(variables), ...(await metaChecks("facebook", origin, f))];
  return { platform: "facebook", label: "Facebook (Páginas)", enabled: listed("facebook") && ok, listed: listed("facebook"), variables, redirectUri, console: "https://developers.facebook.com/apps", checks };
}

async function instagram(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/instagram`;
  const mode = igMode();
  if (mode !== "instagram") {
    const variables = [v("META_APP_ID"), v("META_APP_SECRET"), v("META_IG_CONFIG_ID", "META_LOGIN_CONFIG_ID")];
    const checks: Check[] = [...cleanedNote(variables), ...(await metaChecks("instagram", origin, f))];
    checks.push({ name: "Contas aceitas", state: "pendente", detail: "Instagram profissional (criador ou empresa) vinculado a uma Página do Facebook que a pessoa administra." });
    return { platform: "instagram", label: "Instagram (Login do Facebook para Empresas)", enabled: listed("instagram") && mode === "facebook", listed: listed("instagram"), variables, redirectUri, console: "https://developers.facebook.com/apps", checks };
  }
  // legacy: Instagram API with Instagram Login (apps created before the unified login)
  const variables = [v("INSTAGRAM_APP_ID"), v("INSTAGRAM_APP_SECRET")];
  const id = cred("INSTAGRAM_APP_ID");
  const secret = cred("INSTAGRAM_APP_SECRET");
  const checks: Check[] = cleanedNote(variables);
  checks.push({ name: "Modelo de login", state: "aviso", detail: "Usando o login direto do Instagram (modelo antigo). Para apps novos, defina META_LOGIN_CONFIG_ID e passe ao Login do Facebook para Empresas." });
  const r = await f("https://api.instagram.com/oauth/access_token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "authorization_code", redirect_uri: redirectUri, code: FAKE_CODE }), cache: "no-store" });
  const j = await json(r);
  const msg = str(j?.error_message ?? (j?.error as Record<string, unknown>)?.message ?? j?.error);
  checks.push(
    /platform app|client_id|client secret|app secret|invalid client/i.test(msg)
      ? { name: "App ID + App secret do Instagram", state: "erro", detail: `O Instagram recusou o app: ${msg}` }
      : /redirect/i.test(msg)
        ? { name: "URI de redirecionamento no Instagram", state: "erro", detail: `Cadastre exatamente ${redirectUri} (${msg})` }
        : { name: "App ID + App secret do Instagram", state: /code/i.test(msg) ? "ok" : "pendente", detail: msg ? `Resposta do Instagram ao código de teste: ${msg}` : `HTTP ${r.status}` },
  );
  return { platform: "instagram", label: "Instagram (login antigo)", enabled: listed("instagram"), listed: listed("instagram"), variables, redirectUri, console: "https://developers.facebook.com/apps", checks };
}

async function linkedin(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/linkedin`;
  const variables = [v("LINKEDIN_CLIENT_ID"), v("LINKEDIN_CLIENT_SECRET")];
  const id = cred("LINKEDIN_CLIENT_ID");
  const secret = cred("LINKEDIN_CLIENT_SECRET");
  const checks: Check[] = cleanedNote(variables);
  if (id && secret) {
    const r = await f("https://www.linkedin.com/oauth/v2/accessToken", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: FAKE_CODE, client_id: id, client_secret: secret, redirect_uri: redirectUri }), cache: "no-store" });
    const j = await json(r);
    const err = str(j?.error);
    const desc = str(j?.error_description);
    checks.push(
      err === "invalid_client"
        ? { name: "Client ID + Client secret", state: "erro", detail: `O LinkedIn recusou o app: ${desc || err}` }
        : { name: "Client ID + Client secret", state: err ? "ok" : "pendente", detail: err ? `O LinkedIn aceitou o app e recusou só o código de teste (${err}).` : `HTTP ${r.status}` },
    );
  } else checks.push({ name: "Credenciais", state: "erro", detail: "Faltam LINKEDIN_CLIENT_ID e/ou LINKEDIN_CLIENT_SECRET." });
  checks.push({ name: "Produtos e versão", state: "pendente", detail: `Ative "Sign In with LinkedIn using OpenID Connect" e "Share on LinkedIn" (escopos ${LINKEDIN_SCOPES.join(", ")}). Versão da API: ${linkedinVersion()}.` });
  return { platform: "linkedin", label: "LinkedIn", enabled: listed("linkedin") && Boolean(id && secret), listed: listed("linkedin"), variables, redirectUri, console: "https://www.linkedin.com/developers/apps", checks };
}

async function threads(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/threads`;
  const variables = [v("THREADS_APP_ID"), v("THREADS_APP_SECRET")];
  const id = cred("THREADS_APP_ID");
  const secret = cred("THREADS_APP_SECRET");
  const checks: Check[] = cleanedNote(variables);
  if (id && secret) {
    const r = await f("https://graph.threads.net/oauth/access_token", { method: "POST", body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: "authorization_code", redirect_uri: redirectUri, code: FAKE_CODE }), cache: "no-store" });
    const j = await json(r);
    const err = j?.error && typeof j.error === "object" ? (j.error as Record<string, unknown>) : null;
    const msg = str(err?.message ?? j?.error);
    checks.push(
      /client|secret|app/i.test(msg) && !/code/i.test(msg)
        ? { name: "Threads App ID + App secret", state: "erro", detail: `O Threads recusou o app: ${msg}` }
        : /redirect/i.test(msg)
          ? { name: "URI de redirecionamento no Threads", state: "erro", detail: `Cadastre exatamente ${redirectUri} (${msg})` }
          : { name: "Threads App ID + App secret", state: msg ? "ok" : "pendente", detail: msg ? `O Threads aceitou o app e recusou só o código de teste (${msg}).` : `HTTP ${r.status}` },
    );
  } else checks.push({ name: "Credenciais", state: "erro", detail: "Faltam THREADS_APP_ID e/ou THREADS_APP_SECRET (Threads App ID e secret do caso de uso Threads no app da Meta)." });
  checks.push({ name: "Permissões e callbacks", state: "pendente", detail: `Peça ${THREADS_SCOPES.join(", ")} na Análise do App. Desinstalação e exclusão de dados: ${origin}/api/social/threads/deletion` });
  return { platform: "threads", label: "Threads", enabled: listed("threads") && Boolean(id && secret), listed: listed("threads"), variables, redirectUri, console: "https://developers.facebook.com/apps", checks };
}

async function pinterest(origin: string, f: Fetch): Promise<Diagnosis> {
  const redirectUri = `${origin}/api/social/oauth/pinterest`;
  const variables = [v("PINTEREST_APP_ID"), v("PINTEREST_APP_SECRET")];
  const id = cred("PINTEREST_APP_ID");
  const secret = cred("PINTEREST_APP_SECRET");
  const checks: Check[] = cleanedNote(variables);
  if (id && secret) {
    const r = await f("https://api.pinterest.com/v5/oauth/token", { method: "POST", headers: { authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: FAKE_CODE, redirect_uri: redirectUri }), cache: "no-store" });
    const j = await json(r);
    const msg = str(j?.message);
    checks.push(
      r.status === 401
        ? { name: "App ID + App secret do Pinterest", state: "erro", detail: `O Pinterest recusou o app: ${msg || "credenciais inválidas"}` }
        : /redirect/i.test(msg)
          ? { name: "URI de redirecionamento no Pinterest", state: "erro", detail: `Cadastre exatamente ${redirectUri} (${msg})` }
          : { name: "App ID + App secret do Pinterest", state: msg ? "ok" : "pendente", detail: msg ? `O Pinterest aceitou o app e recusou só o código de teste (${msg}).` : `HTTP ${r.status}` },
    );
  } else checks.push({ name: "Credenciais", state: "erro", detail: "Faltam PINTEREST_APP_ID e/ou PINTEREST_APP_SECRET." });
  checks.push({ name: "Acesso", state: "pendente", detail: `Escopos ${PINTEREST_SCOPES.join(", ")}. Com acesso Trial, só contas autorizadas pelo Pinterest conectam; peça o acesso Standard para liberar os membros.` });
  return { platform: "pinterest", label: "Pinterest", enabled: listed("pinterest") && Boolean(id && secret), listed: listed("pinterest"), variables, redirectUri, console: "https://developers.pinterest.com/apps/", checks };
}

const RUN: Record<DirectPlatform, (origin: string, f: Fetch) => Promise<Diagnosis>> = { youtube, tiktok, instagram, facebook, linkedin, threads, pinterest };

/** One report per official integration. Network failures become "pendente", never a crash. */
export async function diagnose(requestOrigin: string, f: Fetch = fetch) {
  const origin = (process.env.SOCIAL_OAUTH_ORIGIN || requestOrigin).replace(/\/+$/, "");
  const reports = await Promise.all(
    DIRECT_PLATFORMS.map((p) =>
      RUN[p](origin, f).catch((e: unknown) => ({ platform: p, label: p, enabled: false, listed: listed(p), variables: [], redirectUri: `${origin}/api/social/oauth/${p}`, console: "", checks: [{ name: "Diagnóstico", state: "pendente" as const, detail: `Sem resposta da rede: ${str((e as Error)?.message)}` }] })),
    ),
  );
  return {
    origin,
    originFromEnv: Boolean(process.env.SOCIAL_OAUTH_ORIGIN),
    // version running here: variables saved after this deployment was built do not reach it
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    branch: process.env.VERCEL_GIT_COMMIT_REF ?? null,
    socialDirect: (process.env.SOCIAL_DIRECT ?? "").split(/[,;\s]+/).filter(Boolean),
    tokenKey: Boolean(process.env.SOCIAL_TOKEN_KEY),
    scheduler: await schedulerReady(),
    cronSecret: Boolean(process.env.CRON_SECRET),
    schedulerMode: schedulerMode(),
    lastBeat: await lastBeat().then((t) => (t ? new Date(t).toISOString() : null)).catch(() => null),
    reports,
  };
}
