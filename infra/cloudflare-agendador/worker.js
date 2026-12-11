// Agendador do Clipo: Cloudflare Worker com Cron Trigger e KV (plano gratuito).
//
// Acorda a cada 5 minutos, mas só chama /api/cron/social do Clipo quando há post vencendo
// (ou a cada 2 horas, para conferir). Assim o banco de dados do Clipo dorme no resto do tempo:
// chamar a cada 5 minutos o manteria acordado o mês inteiro e esgotaria o plano gratuito da Neon.
//
// O Clipo avisa cada novo horário em POST /agendar; o Worker guarda o mais próximo no KV.
// Não guarda vídeos nem dados de clientes: só um horário. Não fala com as redes sociais.
//
// Configuração (Settings → Variables and Secrets / Bindings):
//   CLIPO_URL       texto    ex.: https://clipo-4-0.vercel.app (sem barra no fim)
//   CRON_SECRET     secreto  o mesmo valor de CRON_SECRET na Vercel
//   VERCEL_BYPASS   secreto  opcional: só para uma Preview protegida da Vercel
//   AGENDA          KV       namespace KV ligado com este nome

const KEY = "estado";
const CHECK_EVERY_MS = 2 * 3600_000;

const worker = {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env, Date.now()));
  },
  async fetch(request, env) {
    if (!env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`) return new Response("Não autorizado", { status: 401 });
    const url = new URL(request.url);
    // the Clipo registers a new due time
    if (request.method === "POST" && url.pathname === "/agendar") {
      const body = await request.json().catch(() => null);
      const at = Date.parse(body?.at ?? "");
      if (!Number.isFinite(at)) return Response.json({ ok: false, error: "horário inválido" }, { status: 400 });
      const s = await load(env);
      const next = s.next ? Math.min(s.next, at) : at;
      await save(env, { ...s, next, reg: Date.now() });
      return Response.json({ ok: true, next: new Date(next).toISOString() });
    }
    // manual test: runs a call to the Clipo now
    if (request.method === "GET" && url.pathname === "/") return Response.json(await call(env, Date.now()));
    return new Response("Não encontrado", { status: 404 });
  },
};
export default worker;

async function load(env) {
  const raw = await env.AGENDA.get(KEY);
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
const save = (env, s) => env.AGENDA.put(KEY, JSON.stringify(s));

/** Every 5 minutes: call the Clipo only if something is due (1 min early) or the 6-hour check is up. */
export async function tick(env, now) {
  const s = await load(env);
  const due = s.next && now >= s.next - 60_000;
  const check = !s.last || now - s.last >= CHECK_EVERY_MS;
  if (!due && !check) return { called: false };
  return call(env, now);
}

async function call(env, now) {
  if (!env.CLIPO_URL || !env.CRON_SECRET) {
    console.error("[agendador] defina CLIPO_URL e CRON_SECRET");
    return { called: false, error: "configuração incompleta" };
  }
  const headers = { authorization: `Bearer ${env.CRON_SECRET}` };
  if (env.VERCEL_BYPASS) headers["x-vercel-protection-bypass"] = env.VERCEL_BYPASS;
  const s = await load(env);
  try {
    const r = await fetch(`${env.CLIPO_URL.replace(/\/+$/, "")}/api/cron/social`, { headers, redirect: "manual" });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      // try again at the next tick (5 min): keep the due time
      console.error("[agendador] o Clipo respondeu", r.status);
      await save(env, { ...s, last: now, next: s.next ?? now });
      return { called: true, ok: false, status: r.status };
    }
    // the Clipo says when the next post is due (null: nothing waiting)
    let next = j?.next ? Date.parse(j.next) : null;
    if (!Number.isFinite(next)) next = null;
    // a time the Clipo registered while this call was running must not be lost
    const after = await load(env);
    if (after.reg && after.reg >= now && after.next) next = next ? Math.min(next, after.next) : after.next;
    await save(env, { last: now, next, reg: after.reg });
    console.log("[agendador]", JSON.stringify({ status: r.status, due: j?.due, next: j?.next ?? null }));
    return { called: true, ok: true, due: j?.due ?? 0, next: j?.next ?? null };
  } catch (e) {
    console.error("[agendador] sem resposta do Clipo", String(e));
    await save(env, { ...s, last: now, next: s.next ?? now });
    return { called: true, ok: false, error: String(e) };
  }
}
