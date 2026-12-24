import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { aggregateStatus, friendlyError, normalizeStatus } from "@/lib/publish-status";
import { clearFailed, hiddenAgendaIds, listPostsDetailed, removeFromAgenda } from "@/lib/networks/hub";
import { NetworkError } from "@/lib/networks/types";
import { ZernioError, type ClipoPost, type SocialPost } from "@/lib/zernio";
import { socialError, socialSession } from "../_shared";

/** A post Clipo recorded but the network list does not show (yet): keep its date, time and networks. */
function fromLocal(p: ClipoPost): SocialPost & { local: true } {
  const future = p.scheduledFor && Date.parse(p.scheduledFor) > Date.now();
  const status = future ? "scheduled" : "publishing";
  return {
    id: p.id,
    title: p.title,
    content: p.caption,
    status,
    scheduledFor: p.scheduledFor ?? p.createdAt,
    publishedAt: null,
    platforms: p.targets.map((t) => ({ platform: t.platform, status, url: null, error: null })),
    thumbnail: null,
    local: true,
  };
}

const isRecentOrUpcoming = (p: ClipoPost) =>
  (p.scheduledFor !== null && Date.parse(p.scheduledFor) > Date.now()) || Date.now() - Date.parse(p.createdAt) < 48 * 3_600_000;

export async function GET() {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const local = await db.list<ClipoPost>(`posts:${g.session.uid}`, 300);
  // records the member removed from the Agenda that stay on the network (partial posts)
  const hidden = await hiddenAgendaIds(g.session.uid);
  const byId = new Map(local.map((p) => [p.id, p]));
  let remote: SocialPost[] = [];
  let warning: string | null = null;
  try {
    const got = await listPostsDetailed(g.session.uid, 100);
    remote = got.posts;
    // the calendar still shows what Clipo scheduled (and every official post), flagged as not confirmed
    if (got.partial) warning = "Não consegui confirmar o status com as redes agora. Os agendamentos abaixo são os registrados pelo Clipo.";
  } catch (err) {
    if (!local.length) return socialError(err);
    warning = "Não consegui confirmar o status com as redes agora. Os agendamentos abaixo são os registrados pelo Clipo.";
  }
  remote = remote.filter((p) => !hidden.has(p.id));
  const seen = new Set([...remote.map((p) => p.id), ...hidden]);
  const posts = [
    ...remote.map((p) => {
      const rec = byId.get(p.id);
      // the network list may omit the schedule or the targets right after creation
      return {
        ...p,
        scheduledFor: p.scheduledFor ?? rec?.scheduledFor ?? null,
        platforms: p.platforms.length ? p.platforms : (rec?.targets ?? []).map((t) => ({ platform: t.platform, status: p.status, url: null, error: null })),
        clipo: rec ?? null,
      };
    }),
    // only recent or upcoming records: an old post missing from the list was deleted on the network
    ...local.filter((p) => !seen.has(p.id) && isRecentOrUpcoming(p)).map((p) => ({ ...fromLocal(p), clipo: p })),
  ];
  // one vocabulary for every screen: scheduled → processing → published | failed, with readable errors
  const withState = posts.map((p) => {
    const platforms = p.platforms.map((x) => {
      const state = normalizeStatus(x.status || p.status, p.scheduledFor);
      return { ...x, state, error: state === "failed" ? friendlyError(x.error, x.platform) : null };
    });
    return { ...p, platforms, state: aggregateStatus(platforms.map((x) => ({ status: x.state })), normalizeStatus(p.status, p.scheduledFor)) };
  });
  return NextResponse.json({ posts: withState, warning });
}

/**
 * Removes Agenda records of the signed-in member only (never the video, the project or a network post):
 *  - ?id=<post>: cancels a scheduled post not sent yet, deletes a failed record, hides a partial one;
 *  - ?falhas=<dias>: clears every fully failed record older than <dias> days (0 = all failures).
 */
export async function DELETE(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const q = new URL(req.url).searchParams;
  const uid = g.session.uid;
  if (q.has("falhas")) {
    const days = Number(q.get("falhas"));
    if (!Number.isFinite(days) || days < 0 || days > 3650) return NextResponse.json({ error: "Período inválido" }, { status: 400 });
    try {
      return NextResponse.json({ ok: true, ...(await clearFailed(uid, Math.floor(days))) });
    } catch (err) {
      return socialError(err, g.session);
    }
  }
  const id = q.get("id");
  if (!id) return NextResponse.json({ error: "Post ausente" }, { status: 400 });
  let removed;
  try {
    removed = await removeFromAgenda(uid, id);
  } catch (err) {
    // a scheduled post Clipo recorded but the network no longer has: just forget it
    const known = await db.get<ClipoPost>(`posts:${uid}`, id);
    if (!((err instanceof ZernioError || err instanceof NetworkError) && err.status === 404 && known)) return socialError(err, g.session);
    removed = "deleted" as const;
  }
  // the Clipo record goes too, except for a partial post: its published part still counts in the reports
  if (removed !== "hidden") await db.del(`posts:${uid}`, id);
  return NextResponse.json({ ok: true, removed });
}
