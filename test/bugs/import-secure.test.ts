import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/safe-fetch", () => ({ safeGet: vi.fn() }));

import { POST as importRoute } from "@/app/api/import/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { PART_SIZE } from "@/lib/r2";
import { safeGet, type SafeResponse } from "@/lib/safe-fetch";
import { getSession } from "@/lib/session";
import { usage } from "@/lib/storage";
import { sniffVideo, videoSignature } from "@/lib/video-sniff";

const R2 = {
  R2_ACCOUNT_ID: "acc123",
  R2_ACCESS_KEY_ID: "AKIDTEST",
  R2_SECRET_ACCESS_KEY: "secret-test-key-not-real",
  R2_BUCKET_NAME: "clipo",
  R2_ENDPOINT: "https://acc123.r2.cloudflarestorage.com",
};
const MP4_HEAD = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]); // ....ftypisom
const WEBM_HEAD = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8]);

const streamOf = (...chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const x of chunks) c.enqueue(x);
      c.close();
    },
  });
const fakeResponse = (body: ReadableStream<Uint8Array>, headers: Record<string, string>, status = 200): SafeResponse => ({ status, ok: status < 300, headers: new Headers(headers), body, url: "https://files.example.com/v.mp4" });
const imp = (body: unknown) => importRoute(new Request("http://localhost/api/import", { method: "POST", body: JSON.stringify(body) }));

/** fake R2 (S3 API): records every call, keeps multipart parts */
type Call = { method: string; url: URL; size: number };
let r2calls: Call[] = [];
let googleCalls: { url: URL; auth: string | null }[] = [];
let driveMeta: Record<string, unknown> = {};
let driveBody: () => Response;

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  Object.assign(process.env, R2);
  env.blobToken = "";
  r2calls = [];
  googleCalls = [];
  driveMeta = { name: "minha live.mp4", mimeType: "video/mp4", size: "2048" };
  driveBody = () => new Response(streamOf(MP4_HEAD, new Uint8Array(2036)), { status: 200 });
  vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  vi.mocked(safeGet).mockReset();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    if (url.hostname === "www.googleapis.com") {
      googleCalls.push({ url, auth: req.headers.get("authorization") });
      if (url.searchParams.get("alt") === "media") return driveBody();
      return Response.json(driveMeta);
    }
    let size = 0;
    if (req.body) {
      const buf = await req.arrayBuffer().catch(() => new ArrayBuffer(0));
      size = buf.byteLength;
    }
    r2calls.push({ method: req.method, url, size });
    if (req.method === "POST" && url.searchParams.has("uploads")) return new Response("<InitiateMultipartUploadResult><UploadId>up-1</UploadId></InitiateMultipartUploadResult>");
    if (req.method === "PUT" && url.searchParams.has("partNumber")) return new Response("", { headers: { etag: `"e${url.searchParams.get("partNumber")}"` } });
    if (req.method === "POST" && url.searchParams.has("uploadId")) return new Response("<CompleteMultipartUploadResult/>");
    return new Response("", { status: 200 });
  });
});
afterEach(() => {
  for (const k of Object.keys(R2)) delete process.env[k];
  vi.restoreAllMocks();
});

describe("assinatura do arquivo (antes de guardar)", () => {
  it("MP4/MOV e WebM passam; HTML, executável e ZIP não", () => {
    expect(videoSignature(MP4_HEAD)).toBe("mp4");
    expect(videoSignature(WEBM_HEAD)).toBe("webm");
    expect(videoSignature(new TextEncoder().encode("<!DOCTYPE html><html>"))).toBeNull();
    expect(videoSignature(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]))).toBeNull(); // MZ (exe)
    expect(videoSignature(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0]))).toBeNull(); // zip
  });

  it("a assinatura é lida mesmo quando chega em pedaços", async () => {
    const out = streamOf(MP4_HEAD.slice(0, 3), MP4_HEAD.slice(3, 9), MP4_HEAD.slice(9), new Uint8Array(5)).pipeThrough(sniffVideo());
    const bytes = new Uint8Array(await new Response(out).arrayBuffer());
    expect(bytes.length).toBe(17);
    expect(bytes[4]).toBe(0x66);
  });
});

describe("importação por link para o R2", () => {
  it("arquivo que diz ser vídeo mas não é: recusado e nada fica guardado", async () => {
    const html = new TextEncoder().encode("<html><body>login</body></html>");
    vi.mocked(safeGet).mockResolvedValue(fakeResponse(streamOf(html), { "content-type": "application/octet-stream", "content-length": String(html.length) }));
    const r = await imp({ url: "https://files.example.com/v.mp4" });
    expect(r.status).toBe(422);
    expect((await r.json()).code).toBe("not_video");
    expect(r2calls.some((c) => c.method === "DELETE")).toBe(true);
    expect((await usage()).total).toBe(0);
  });

  it("link sem tamanho (Content-Length): envio em partes de 8 MiB, contado pelo tamanho real", async () => {
    const big = new Uint8Array(PART_SIZE + 1000);
    big.set(MP4_HEAD);
    vi.mocked(safeGet).mockResolvedValue(fakeResponse(streamOf(big.slice(0, 5_000_000), big.slice(5_000_000)), { "content-type": "video/mp4" }));
    const r = await imp({ url: "https://files.example.com/v.mp4" });
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j.size).toBe(PART_SIZE + 1000);
    const parts = r2calls.filter((c) => c.method === "PUT" && c.url.searchParams.has("partNumber"));
    expect(parts.map((p) => p.size)).toEqual([PART_SIZE, 1000]);
    expect(r2calls.some((c) => c.method === "POST" && c.url.searchParams.get("uploadId") === "up-1")).toBe(true);
    // the reservation of the worst case is replaced by the real size
    expect((await usage()).total).toBe(PART_SIZE + 1000);
  });

  it("acima de 400 MB: recusado antes de copiar", async () => {
    vi.mocked(safeGet).mockResolvedValue(fakeResponse(streamOf(MP4_HEAD), { "content-type": "video/mp4", "content-length": String(500 * 1024 * 1024) }));
    const r = await imp({ url: "https://files.example.com/v.mp4" });
    expect(r.status).toBe(413);
    expect(r2calls.length).toBe(0);
  });

  it("arquivo privado ou apagado: mensagem clara, em português", async () => {
    vi.mocked(safeGet).mockResolvedValue(fakeResponse(streamOf(), {}, 403));
    expect((await (await imp({ url: "https://files.example.com/v.mp4" })).json()).error).toMatch(/privado/);
    vi.mocked(safeGet).mockResolvedValue(fakeResponse(streamOf(), {}, 404));
    expect((await (await imp({ url: "https://files.example.com/v.mp4" })).json()).error).toMatch(/não encontrado/);
  });

  it("endereço interno bloqueado pelo safeGet: não revela detalhes", async () => {
    vi.mocked(safeGet).mockRejectedValue(new Error("Endereço não permitido"));
    const r = await imp({ url: "http://169.254.169.254/latest/meta-data" });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("Esse endereço não pode ser importado.");
  });

  it("link com usuário e senha embutidos é recusado", async () => {
    const r = await imp({ url: "https://user:pass@files.example.com/v.mp4" });
    expect(r.status).toBe(422);
    expect(safeGet).not.toHaveBeenCalled();
  });
});

describe("Google Drive pela autorização oficial (Picker, escopo drive.file)", () => {
  const TOKEN = "ya29.a0AfB_token-de-teste-1234567890";

  it("copia o arquivo escolhido para a nuvem do membro, só pela API do Google", async () => {
    const r = await imp({ drive: { fileId: "1AbCdEfGhIjKlMnOp", token: TOKEN } });
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j.source).toBe("Google Drive");
    expect(j.url).toMatch(/^r2:\/\//);
    expect(j.name).toBe("minha-live.mp4");
    // fixed host, token only in the Authorization header (never in the URL), and never echoed back
    expect(googleCalls.every((c) => c.url.origin === "https://www.googleapis.com" && c.auth === `Bearer ${TOKEN}` && !c.url.search.includes(TOKEN))).toBe(true);
    expect(JSON.stringify(j)).not.toContain(TOKEN);
    expect(safeGet).not.toHaveBeenCalled();
  });

  it("arquivo que não é vídeo, grande demais ou sem permissão de download: recusado com orientação", async () => {
    driveMeta = { name: "planilha.xlsx", mimeType: "application/vnd.ms-excel", size: "100" };
    expect((await (await imp({ drive: { fileId: "1AbCdEfGhIjKlMnOp", token: TOKEN } })).json()).error).toMatch(/não é um vídeo/);
    driveMeta = { name: "longo.mp4", mimeType: "video/mp4", size: String(900 * 1024 * 1024) };
    expect((await imp({ drive: { fileId: "1AbCdEfGhIjKlMnOp", token: TOKEN } })).status).toBe(413);
    driveMeta = { name: "x.mp4", mimeType: "video/mp4", size: "10", capabilities: { canDownload: false } };
    expect((await (await imp({ drive: { fileId: "1AbCdEfGhIjKlMnOp", token: TOKEN } })).json()).error).toMatch(/bloqueado downloads/);
  });

  it("id ou token malformados não chegam ao Google", async () => {
    const r = await imp({ drive: { fileId: "../../etc/passwd", token: TOKEN } });
    expect(r.status).toBe(400);
    expect(googleCalls.length).toBe(0);
  });

  it("demonstração não importa pela nuvem", async () => {
    vi.mocked(getSession).mockResolvedValue({ uid: "demo", email: "demo@x.com", name: "Demo", role: "demo" });
    expect((await imp({ drive: { fileId: "1AbCdEfGhIjKlMnOp", token: TOKEN } })).status).toBe(403);
  });
});
