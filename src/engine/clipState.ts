import { aggregateStatus, friendlyError, normalizeStatus, type PlatformResult, type PublishStatus } from "@/lib/publish-status";
import type { Clip, ClipStatus, Project } from "./types";

// A clip has three independent states — review (approve / reject), export
// (the rendered MP4) and publication (scheduled → processing → published |
// failed). They used to share one `status` field, so exporting a rejected clip
// brought it back, and approving an exported clip forgot the export. `status`
// is still written (older screens and the cloud summary read it), but it is
// always derived from the three states below.

export type Review = "pending" | "approved" | "rejected";

export type Publication = {
  postId: string;
  status: PublishStatus;
  scheduledFor: string | null;
  platforms: string[];
  results?: PlatformResult[];
  error?: string | null;
  updatedAt: string;
};

export function reviewOf(c: Clip): Review {
  if (c.review) return c.review;
  if (c.status === "rejected") return "rejected";
  if (c.status === "pending") return "pending";
  return "approved"; // exported / scheduled / published by an older version
}

export function isExported(c: Clip) {
  return Boolean(c.exportUrl || c.exportedAt);
}

export function publicationOf(c: Clip): Publication | null {
  if (c.publication !== undefined) return c.publication;
  if (c.status === "scheduled" || c.status === "published")
    return { postId: "", status: c.status, scheduledFor: c.scheduledAt ?? null, platforms: c.platforms ?? [], updatedAt: c.scheduledAt ?? "" };
  return null;
}

/** The single word older code reads. Rejection wins: a rejected clip never shows up as ready. */
export function headline(c: Clip): ClipStatus {
  if (reviewOf(c) === "rejected") return "rejected";
  const pub = publicationOf(c);
  if (pub?.status === "published" || pub?.status === "partial") return "published";
  if (pub?.status === "scheduled" || pub?.status === "processing") return "scheduled";
  if (isExported(c)) return "exported";
  return reviewOf(c) === "approved" ? "approved" : "pending";
}

function sync(c: Clip) {
  c.review = reviewOf(c);
  const pub = publicationOf(c);
  c.publication = pub;
  c.scheduledAt = pub?.scheduledFor ?? (pub?.status === "published" ? pub.updatedAt : undefined);
  c.platforms = pub?.platforms ?? c.platforms;
  c.status = headline(c);
  return c;
}

export function setReview(c: Clip, review: Review) {
  c.publication = publicationOf(c);
  c.review = review;
  return sync(c);
}

/** Approve toggles between approved and pending; it never touches the export or the publication. */
export function toggleApprove(c: Clip) {
  return setReview(c, reviewOf(c) === "approved" ? "pending" : "approved");
}

export function markExported(c: Clip, url?: string, at = new Date().toISOString()) {
  c.review = reviewOf(c);
  c.publication = publicationOf(c);
  c.exportedAt = at;
  if (url) c.exportUrl = url;
  return sync(c);
}

export function setPublication(c: Clip, pub: Publication | null) {
  c.review = reviewOf(c);
  c.publication = pub;
  return sync(c);
}

/** A clip waiting for the network can't be deleted: it would be published with no trace in Clipo. */
export function deleteBlocker(c: Clip): string | null {
  const pub = publicationOf(c);
  if (pub && (pub.status === "scheduled" || pub.status === "processing"))
    return "Este corte tem uma publicação agendada ou em andamento. Cancele na Agenda antes de excluir.";
  return null;
}

/** Removes a clip for good (after the user confirms). */
export function deleteClip(p: Project, clipId: string): { ok: true } | { ok: false; error: string } {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c) return { ok: false, error: "Corte não encontrado." };
  const blocker = deleteBlocker(c);
  if (blocker) return { ok: false, error: blocker };
  p.clips = p.clips.filter((x) => x.id !== clipId);
  return { ok: true };
}

export type ClipTab = "all" | "approved" | "exported" | "scheduled" | "published" | "failed" | "rejected";

export function inTab(c: Clip, tab: ClipTab): boolean {
  const review = reviewOf(c);
  if (tab === "rejected") return review === "rejected";
  if (review === "rejected") return false; // rejected clips live only in their own tab
  const pub = publicationOf(c)?.status;
  switch (tab) {
    case "all":
      return true;
    case "approved":
      return review === "approved";
    case "exported":
      return isExported(c);
    case "scheduled":
      return pub === "scheduled" || pub === "processing";
    case "published":
      return pub === "published" || pub === "partial";
    case "failed":
      return pub === "failed" || pub === "partial";
  }
}

/** Ready for the scheduling queue: approved or exported, not rejected, not already on its way. */
export function readyToSchedule(c: Clip) {
  if (reviewOf(c) === "rejected") return false;
  const pub = publicationOf(c)?.status;
  if (pub === "scheduled" || pub === "processing" || pub === "published") return false;
  return reviewOf(c) === "approved" || isExported(c);
}

export type RemotePostLike = {
  id: string;
  status: string;
  scheduledFor: string | null;
  publishedAt?: string | null;
  platforms: { platform: string; status: string; url: string | null; error?: string | null }[];
  clipo: { projectId?: string; clipId?: string } | null;
};

/** The post as seen by the network, in Clipo's vocabulary. */
export function publicationFromPost(post: RemotePostLike, now = Date.now()): Publication {
  const results: PlatformResult[] = post.platforms.map((x) => {
    const status = normalizeStatus(x.status || post.status, post.scheduledFor, now);
    return { platform: x.platform, status, url: x.url, error: status === "failed" ? friendlyError(x.error ?? "", x.platform) : null };
  });
  const postStatus = normalizeStatus(post.status, post.scheduledFor, now);
  // a canceled post stays canceled even if its per-network entries still read "scheduled"
  const status = postStatus === "canceled" ? "canceled" : aggregateStatus(results, postStatus);
  return {
    postId: post.id,
    status,
    scheduledFor: post.scheduledFor,
    platforms: [...new Set(post.platforms.map((x) => x.platform))],
    results,
    error: results.find((r) => r.error)?.error ?? null,
    updatedAt: new Date(now).toISOString(),
  };
}

/**
 * Brings the clips of one project in line with what the networks report.
 * Returns true when something changed (the caller saves the project).
 */
export function reconcile(p: Project, posts: RemotePostLike[], now = Date.now()): boolean {
  let changed = false;
  for (const c of p.clips) {
    const mine = posts.filter((post) => post.clipo?.projectId === p.id && post.clipo.clipId === c.id);
    if (!mine.length) continue;
    const cur = publicationOf(c);
    // keep following the post the clip already points at; the first (newest) one otherwise
    const post = mine.find((x) => x.id === cur?.postId) ?? mine[0];
    if (cur?.postId && post.id !== cur.postId && cur.status !== "failed" && cur.status !== "canceled") continue;
    const next = publicationFromPost(post, now);
    if (cur && cur.postId === next.postId && cur.status === next.status && (cur.error ?? null) === (next.error ?? null)) continue;
    setPublication(c, next);
    changed = true;
  }
  return changed;
}

/** Right after sending: scheduled, or processing when published now (the network confirms later). */
export function publicationFromSend(when: string | null, platforms: string[], post?: { postId: string }): Publication {
  return { postId: post?.postId ?? "", status: when ? "scheduled" : "processing", scheduledFor: when, platforms, updatedAt: new Date().toISOString() };
}

/** The finished file is in the cloud, made from these settings (engine/renderCache.ts). */
export function markRendered(c: Clip, r: { url: string; sig: string; quality: "720" | "1080" | "1440" | "2160" }, at = new Date().toISOString()) {
  markExported(c, r.url, at);
  c.exportSig = r.sig;
  c.exportQuality = r.quality;
  return c;
}
