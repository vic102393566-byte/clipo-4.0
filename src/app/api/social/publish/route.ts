import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import type { Project } from "@/engine/types";
import { normalizeStatus } from "@/lib/publish-status";
import { brDateTime, parseInstant, zoneLabel, zoneOr } from "@/lib/schedule";
import { isProjectId, ledgerApplies, meterProject, planOf, projectLedger, UsageLimitExceeded } from "@/lib/usage";
import { trialGate } from "@/lib/plan-guard";
import { listPosts, publish } from "@/lib/networks/hub";
import { claim, release } from "@/lib/networks/lock";
import { pullUrl } from "@/lib/networks/media";
import { presignGet } from "@/lib/r2";
import { countOps, isR2Ref, keyOfRef, ownedObject, requireR2, StorageError } from "@/lib/storage";
import { TIKTOK_PRIVACY, YOUTUBE_PRIVACY, perPlatformTexts, type ClipoPost, type TikTokPrivacy, type YouTubePrivacy } from "@/lib/zernio";
import { readPostOptions, tiktokProblem } from "@/lib/tiktok-post";
import { socialError, socialSession } from "../_shared";

type Body = Partial<ClipoPost> & { tiktokPrivacy?: string; tiktok?: unknown; youtubePrivacy?: string; youtubeMadeForKids?: unknown; allowDuplicate?: boolean; variants?: Record<string, { title?: unknown; caption?: unknown }> };

const REQUEST_ID = /^[\w-]{8,64}$/;

/**
 * An earlier post of the same clip that is still alive (scheduled, on its way or
 * published) on one of the same accounts. Failed and canceled posts don't count:
 * those are exactly the ones the creator wants to retry.
 */
async function liveDuplicate(uid: string, body: Body, accountIds: Set<string>) {
  if (!body.projectId || !body.clipId) return null;
  const local = await db.list<ClipoPost>(`posts:${uid}`, 300);
  const same = local.filter((p) => p.projectId === body.projectId && p.clipId === body.clipId && p.targets.some((t) => accountIds.has(t.accountId)));
  if (!same.length) return null;
  const remote = await listPosts(uid, 100).catch(() => null);
  for (const rec of same) {
    const r = remote?.find((p) => p.id === rec.id);
    if (remote && !r) continue; // removed from the network: gone
    const status = r ? normalizeStatus(r.status, r.scheduledFor ?? rec.scheduledFor) : "scheduled";
    if (status !== "failed" && status !== "canceled") return { record: rec, status };
  }
  return null;
}

export async function POST(req: Request) {
  const g = await socialSession();
  if ("error" in g) return g.error;
  const blocked = await trialGate(g.session, { allowExhausted: true });
  if (blocked) return blocked;
  const body = (await req.json().catch(() => null)) as Body | null;
  if (!body?.videoUrl || !(/^https:\/\//.test(body.videoUrl) || isR2Ref(body.videoUrl))) return NextResponse.json({ error: "Exporte o corte antes de publicar" }, { status: 400 });
  const targets = (body.targets ?? []).filter((t) => t && typeof t.accountId === "string" && typeof t.platform === "string").slice(0, 10);
  // an absolute instant ("…Z" / "…-03:00"): a bare "2026-12-08T18:00" would be read in the server's zone
  const when = body.scheduledFor ? parseInstant(body.scheduledFor) : null;
  if (body.scheduledFor && !when) return NextResponse.json({ error: "Data de agendamento inválida. Escolha a data e o horário de novo.", code: "bad_date" }, { status: 400 });
  // small tolerance for the device clock and the time the request takes
  if (when && when.getTime() < Date.now() - 60_000)
    return NextResponse.json({ error: `Esse horário já passou (${brDateTime(when, zoneOr(body.timezone))}, ${zoneLabel(zoneOr(body.timezone))}). Escolha um horário no futuro.`, code: "past" }, { status: 400 });
  const tiktokPrivacy = typeof body.tiktokPrivacy === "string" && (TIKTOK_PRIVACY as readonly string[]).includes(body.tiktokPrivacy) ? (body.tiktokPrivacy as TikTokPrivacy) : undefined;
  // TikTok asks the creator to choose who sees the video on every post: no silent "public" default
  if (targets.some((t) => t.platform === "tiktok") && !tiktokPrivacy)
    return NextResponse.json({ error: "Escolha quem pode ver o vídeo no TikTok.", code: "tiktok_privacy" }, { status: 400 });
  // interactions (Comment, Duet, Stitch) and the commercial disclosure, as chosen by the creator; none on by default
  const tiktok = readPostOptions(body.tiktok);
  if (tiktok === "invalid") return NextResponse.json({ error: "Opções do TikTok inválidas. Revise e tente de novo.", code: "tiktok_options" }, { status: 400 });
  if (targets.some((t) => t.platform === "tiktok")) {
    const problem = tiktokProblem({ ...tiktok, privacy: tiktokPrivacy ?? "" });
    if (problem) return NextResponse.json({ error: problem, code: "tiktok_options" }, { status: 400 });
  }
  // YouTube: the creator chooses the visibility (Required Minimum Functionality) and declares whether the video
  // is made for kids (COPPA); neither is ever assumed
  const youtubePrivacy = typeof body.youtubePrivacy === "string" && (YOUTUBE_PRIVACY as readonly string[]).includes(body.youtubePrivacy) ? (body.youtubePrivacy as YouTubePrivacy) : undefined;
  const youtubeMadeForKids = typeof body.youtubeMadeForKids === "boolean" ? body.youtubeMadeForKids : undefined;
  if (targets.some((t) => t.platform === "youtube")) {
    if (!youtubePrivacy) return NextResponse.json({ error: "Escolha a visibilidade do vídeo no YouTube: público, não listado ou privado.", code: "youtube_privacy" }, { status: 400 });
    if (youtubeMadeForKids === undefined) return NextResponse.json({ error: "Responda se o vídeo é para crianças. O YouTube exige essa informação em todo vídeo.", code: "youtube_kids" }, { status: 400 });
    if (when && youtubePrivacy !== "public")
      return NextResponse.json({ error: "No YouTube, o agendamento publica o vídeo como público no horário escolhido. Para não listado ou privado, publique agora.", code: "youtube_privacy_schedule" }, { status: 400 });
  }

  // One send at a time for the same clip on the same accounts: two identical requests that arrive together
  // (a network retry while the first is still sending, two tabs) would both pass the checks below before
  // either is recorded, and the video would go out twice. The lock lasts while the request runs.
  const lockId = createHash("sha256").update([g.session.uid, String(body.clipId ?? body.videoUrl), ...targets.map((t) => t.accountId).sort()].join("|")).digest("hex").slice(0, 40);
  // a little longer than the longest a function may run (300 s): if the run is killed, the lock frees itself soon after
  if (!(await claim("publish-lock", lockId, 6 * 60_000)))
    return NextResponse.json({ error: "Este corte já está sendo enviado para essas contas. Aguarde alguns segundos e confira na Agenda.", code: "in_progress" }, { status: 409 });
  const session = g.session;
  const sent: Body & { videoUrl: string } = { ...body, videoUrl: body.videoUrl };
  try {
    return await sendOnce();
  } finally {
    await release("publish-lock", lockId).catch(() => {});
  }

  async function sendOnce() {
    const g = { session };
    const body = sent;
    // the same attempt sent twice (double click, network retry) returns the first result
    const requestId = typeof body.requestId === "string" && REQUEST_ID.test(body.requestId) ? body.requestId : null;
    if (requestId) {
      const seen = await db.get<{ postId: string; record: ClipoPost }>(`publish-requests:${g.session.uid}`, requestId);
      if (seen) return NextResponse.json({ post: { _id: seen.postId, status: seen.record.scheduledFor ? "scheduled" : "publishing" }, record: seen.record, replay: true });
    }

    // a clip already scheduled or published on the same account is not sent again by accident
    if (!body.allowDuplicate) {
      const dup = await liveDuplicate(g.session.uid, body, new Set(targets.map((t) => t.accountId)));
      if (dup)
        return NextResponse.json(
          {
            error:
              dup.status === "published"
                ? "Este corte já foi publicado nesta conta. Para publicar de novo, confirme o envio duplicado."
                : "Este corte já está agendado ou sendo publicado nesta conta. Cancele o agendamento na Agenda antes de enviar outro.",
            code: "duplicate",
            status: dup.status,
            postId: dup.record.id,
          },
          { status: 409 },
        );
    }

    // a project processed without being billed (e.g. a client that skipped /api/usage) is billed before publishing
    if (isProjectId(body.projectId) && !(await projectLedger(g.session.uid, body.projectId))) {
      const project = await db.get<Project>(`projects:${g.session.uid}`, body.projectId);
      if (project && ledgerApplies(project.createdAt) && Number(project.file?.duration) > 0) {
        try {
          await meterProject(g.session, body.projectId, Number(project.file.duration), "publish");
        } catch (err) {
          if (err instanceof UsageLimitExceeded) return NextResponse.json({ error: err.message, code: "limit" }, { status: 402 });
          throw err;
        }
      }
    }
    // a private R2 file: the networks get a signed link to this member's own file, valid up to 7 days
    let mediaUrl = body.videoUrl;
    let pull: string | undefined;
    if (isR2Ref(body.videoUrl)) {
      if (when && when.getTime() > Date.now() + 6.5 * 86400_000)
        return NextResponse.json({ error: "Com o armazenamento privado, agende para no máximo 6 dias à frente (o link do vídeo vale 7 dias)." }, { status: 400 });
      try {
        const obj = await ownedObject(g.session.uid, keyOfRef(body.videoUrl));
        mediaUrl = await presignGet(requireR2(), obj.key, 604800);
        await countOps(0, 1);
        if (targets.some((t) => t.platform === "tiktok")) pull = await pullUrl(g.session.uid, body.videoUrl, new URL(req.url).origin);
      } catch (err) {
        if (err instanceof StorageError) return NextResponse.json({ error: "O vídeo exportado não foi encontrado na nuvem. Exporte de novo." }, { status: err.status });
        throw err;
      }
    }
    const plan = await planOf(g.session);
    try {
      const posts = await publish(g.session.uid, {
        caption: String(body.caption ?? ""),
        title: String(body.title ?? ""),
        videoRef: body.videoUrl,
        mediaUrl,
        pullUrl: pull,
        targets,
        scheduledFor: when ? when.toISOString() : null,
        tiktokPrivacy,
        tiktok: targets.some((t) => t.platform === "tiktok") && tiktok !== "invalid" ? tiktok : undefined,
        durationSec: typeof body.durationSec === "number" && body.durationSec > 0 ? body.durationSec : undefined,
        youtubePrivacy,
        youtubeMadeForKids,
        perPlatform: perPlatformTexts(body.variants, targets.map((t) => t.platform)),
      }, { maxAccounts: plan.unlimited ? null : plan.accounts });
      const records: ClipoPost[] = posts.map((post) => ({
        id: post._id,
        projectId: body.projectId,
        clipId: body.clipId,
        title: String(body.title ?? "").slice(0, 120),
        caption: String(body.caption ?? "").slice(0, 2200),
        hook: body.hook,
        durationSec: typeof body.durationSec === "number" ? Math.round(body.durationSec) : undefined,
        captionStyle: typeof body.captionStyle === "string" ? body.captionStyle.slice(0, 40) : undefined,
        preset: typeof body.preset === "string" ? body.preset.slice(0, 40) : undefined,
        format: typeof body.format === "string" ? body.format.slice(0, 8) : undefined,
        videoUrl: String(body.videoUrl),
        thumb: typeof body.thumb === "string" && body.thumb.length < 60_000 ? body.thumb : undefined,
        targets: post.targets,
        scheduledFor: when ? when.toISOString() : null,
        createdAt: new Date().toISOString(),
        requestId: requestId ?? undefined,
        timezone: typeof body.timezone === "string" ? body.timezone.slice(0, 60) : undefined,
      }));
      for (const r of records) await db.put(`posts:${g.session.uid}`, r.id, r);
      const [post, record] = [posts[0], records[0]];
      if (requestId) await db.put(`publish-requests:${g.session.uid}`, requestId, { postId: post._id, record, records });
      return NextResponse.json({ post, record, records });
    } catch (err) {
      return socialError(err, g.session);
    }
  }
}
