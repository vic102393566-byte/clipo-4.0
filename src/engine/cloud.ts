"use client";

import { upload } from "@vercel/blob/client";
import type { Project } from "./types";

// Cloud sync: metadata to /api/projects (Postgres), media to Cloudflare R2
// (private bucket, signed URLs) or, when R2 is not configured, Vercel Blob.

let enabled = false;
let folder: string | null = null;

export function setCloudEnabled(on: boolean) {
  enabled = on;
}
export const cloudEnabled = () => enabled;

async function userFolder() {
  if (folder) return folder;
  const r = await fetch("/api/projects");
  if (!r.ok) throw new Error("Sem acesso à nuvem");
  const j = (await r.json()) as { folder: string };
  folder = j.folder;
  return folder;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function syncProject(p: Project) {
  if (!enabled) return;
  clearTimeout(timers.get(p.id));
  timers.set(
    p.id,
    setTimeout(() => {
      timers.delete(p.id);
      void fetch("/api/projects", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p), keepalive: false }).catch(() => {});
    }, 1500),
  );
}

export async function deleteCloudProject(id: string) {
  if (!enabled) return;
  await fetch(`/api/projects?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
}

export type CloudSummary = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  status: Project["status"];
  thumb?: string;
  file: Project["file"];
  clips: number;
  approved: number;
  cloudUrl: string | null;
};

export async function listCloudProjects(): Promise<CloudSummary[]> {
  if (!enabled) return [];
  const r = await fetch("/api/projects");
  if (!r.ok) return [];
  const j = (await r.json()) as { folder: string; projects: CloudSummary[] };
  folder = j.folder;
  return j.projects;
}

export async function fetchCloudProject(id: string): Promise<Project | null> {
  if (!enabled) return null;
  const r = await fetch(`/api/projects?id=${encodeURIComponent(id)}`);
  return r.ok ? ((await r.json()) as Project) : null;
}

const safeName = (n: string) =>
  n
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w.-]+/g, "-")
    .slice(-60);

/** Upload straight from the browser. Cloudflare R2 (private, signed URL) when configured, else Vercel Blob. */
export async function uploadToCloud(kind: "videos" | "exports" | "thumbs", name: string, body: Blob, onProgress?: (p: number) => void) {
  const type = body.type || (kind === "thumbs" ? "image/jpeg" : "video/mp4");
  const r = await fetch("/api/storage/upload", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, name, size: body.size, type }),
  });
  const j = (await r.json().catch(() => ({}))) as { provider?: "r2" | "blob"; reservationId?: string; uploadUrl?: string; headers?: Record<string, string>; error?: string };
  if (!r.ok) throw new Error(j.error ?? "Não foi possível salvar na nuvem agora.");
  if (j.provider === "r2" && j.uploadUrl && j.reservationId) {
    await putWithProgress(j.uploadUrl, body, j.headers ?? { "content-type": type }, onProgress);
    const c = await fetch("/api/storage/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reservationId: j.reservationId }) });
    const cj = (await c.json().catch(() => ({}))) as { ref?: string; error?: string };
    if (!c.ok || !cj.ref) throw new Error(cj.error ?? "O envio não foi confirmado.");
    return cj.ref;
  }
  const f = await userFolder();
  const res = await upload(`u/${f}/${kind}/${safeName(name)}`, body, {
    access: "public",
    handleUploadUrl: "/api/blob",
    multipart: body.size > 8 * 1024 * 1024,
    contentType: body.type || undefined,
    onUploadProgress: (e) => onProgress?.(e.percentage / 100),
  });
  return res.url;
}

function putWithProgress(url: string, body: Blob, headers: Record<string, string>, onProgress?: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Envio recusado pela nuvem (${xhr.status}).`)));
    xhr.onerror = () => reject(new Error("A conexão caiu durante o envio."));
    xhr.send(body);
  });
}

/** A private R2 file ("r2://…") becomes a temporary link; other URLs are returned as they are. */
export async function resolveCloudUrl(url: string, download = false): Promise<string> {
  if (!url.startsWith("r2://")) return url;
  const r = await fetch(`/api/storage/url?ref=${encodeURIComponent(url)}${download ? "&download=1" : ""}`);
  const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!r.ok || !j.url) throw new Error(j.error ?? "Arquivo da nuvem indisponível.");
  return j.url;
}

/** Deletes one private R2 file of this member (others are ignored). */
export async function deleteCloudFile(url: string | undefined | null) {
  if (!url || !url.startsWith("r2://")) return;
  await fetch(`/api/storage?ref=${encodeURIComponent(url)}`, { method: "DELETE" }).catch(() => {});
}

/** Downloads a cloud video into a Blob (for editing on a new device). */
export async function downloadToBlob(url: string, onProgress?: (p: number) => void): Promise<Blob> {
  const r = await fetch(await resolveCloudUrl(url));
  if (!r.ok || !r.body) throw new Error("Não foi possível baixar o vídeo da nuvem");
  const total = Number(r.headers.get("content-length") ?? 0);
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress?.(got / total);
  }
  return new Blob(parts as BlobPart[], { type: r.headers.get("content-type") ?? "video/mp4" });
}
