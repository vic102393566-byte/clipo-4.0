import { NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getSession } from "@/lib/session";
import type { Project } from "@/engine/types";
import { userFolder } from "@/lib/folders";
import { isProjectId, ledgerApplies, meterProject, UsageLimitExceeded } from "@/lib/usage";
import { isR2Ref, keyOfRef, removeObject } from "@/lib/storage";

// Project metadata (transcript, cuts, edits) lives in Postgres per user;
// the heavy video files live in Cloudflare R2 (private) or Vercel Blob.

export const maxDuration = 30;

const col = (uid: string) => `projects:${uid}`;

export async function GET(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    const p = await db.get<Project>(col(session.uid), id);
    return p ? NextResponse.json(p) : NextResponse.json({ error: "Não encontrado" }, { status: 404 });
  }
  const all = await db.list<Project>(col(session.uid), 200);
  return NextResponse.json({
    folder: userFolder(session.uid),
    projects: all.map((p) => ({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      status: p.status,
      thumb: p.thumb,
      file: p.file,
      clips: p.clips.length,
      approved: p.clips.filter((c) => ["approved", "exported", "scheduled", "published"].includes(c.status)).length,
      cloudUrl: p.cloud?.url ?? null,
    })),
  });
}

export async function PUT(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  if (session.role === "demo") return NextResponse.json({ ok: true, skipped: "demo" });
  const p = (await req.json().catch(() => null)) as Project | null;
  if (!p?.id || !Array.isArray(p.clips)) return NextResponse.json({ error: "Projeto inválido" }, { status: 400 });
  // server-side check of plan hours: a processed project is billed for its duration before it is stored
  if (p.status === "ready" && isProjectId(p.id) && ledgerApplies(p.createdAt)) {
    const seconds = Number(p.file?.duration);
    if (!Number.isFinite(seconds) || seconds <= 0) return NextResponse.json({ error: "Projeto inválido" }, { status: 400 });
    try {
      await meterProject(session, p.id, seconds, "sync");
    } catch (err) {
      if (err instanceof UsageLimitExceeded) return NextResponse.json({ error: err.message, code: "limit" }, { status: 402 });
      throw err;
    }
  }
  await db.put(col(session.uid), p.id, p);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id ausente" }, { status: 400 });
  const p = await db.get<Project>(col(session.uid), id);
  if (p && env.blobToken) {
    const urls = [p.cloud?.url, ...p.clips.map((c) => c.exportUrl)].filter((u): u is string => !!u && u.includes("blob.vercel-storage.com"));
    if (urls.length) await del(urls).catch(() => {});
  }
  // private R2 files of this project (ownership is checked again for each one)
  if (p) {
    const refs = [p.cloud?.url, ...p.clips.map((c) => c.exportUrl)].filter(isR2Ref);
    for (const ref of refs) await removeObject(session.uid, keyOfRef(ref)).catch(() => {});
  }
  await db.del(col(session.uid), id);
  return NextResponse.json({ ok: true });
}
