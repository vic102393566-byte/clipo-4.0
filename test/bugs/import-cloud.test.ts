import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/safe-fetch", () => ({ safeGet: vi.fn() }));

import { POST as blobRoute } from "@/app/api/blob/route";
import { POST as importRoute } from "@/app/api/import/route";
import { env } from "@/lib/env";
import { safeGet } from "@/lib/safe-fetch";
import { getSession } from "@/lib/session";

const imp = (url: string) => new Request("http://localhost/api/import", { method: "POST", body: JSON.stringify({ url }) });

beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  vi.mocked(safeGet).mockReset();
  env.blobToken = "vercel_blob_rw_store_secret";
});

describe("importação por link", () => {
  it.each([
    ["https://www.youtube.com/watch?v=abc", /YouTube Studio/],
    ["https://youtu.be/abc", /YouTube/],
    ["https://m.youtube.com/shorts/abc", /YouTube/],
    ["https://www.youtube-nocookie.com/embed/abc", /YouTube/],
    ["https://www.tiktok.com/@a/video/1", /TikTok/],
    ["https://vm.tiktok.com/ZMabc/", /TikTok/],
    ["https://www.instagram.com/reel/abc/", /Instagram/],
    ["https://instagr.am/p/abc", /Instagram/],
    ["https://fb.watch/abc", /não libera/],
    ["https://x.com/a/status/1", /não libera/],
  ])("%s é recusado com orientação, sem tentar baixar", async (url, msg) => {
    const r = await importRoute(imp(url));
    expect(r.status).toBe(422);
    expect((await r.json()).error).toMatch(msg);
    expect(safeGet).not.toHaveBeenCalled();
  });

  it("link de pasta do Drive explica o que fazer", async () => {
    const r = await importRoute(imp("https://drive.google.com/drive/folders/1AbCdEfGhIjK"));
    expect((await r.json()).error).toMatch(/pasta/);
  });

  it("Drive, Dropbox e link direto continuam sendo aceitos", async () => {
    vi.mocked(safeGet).mockResolvedValue({ status: 200, ok: true, headers: new Headers({ "content-type": "text/html" }), body: new ReadableStream(), url: "" });
    await importRoute(imp("https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view"));
    await importRoute(imp("https://www.dropbox.com/s/abc/video.mp4?dl=0"));
    await importRoute(imp("https://cdn.exemplo.com/video.mp4"));
    const urls = vi.mocked(safeGet).mock.calls.map((c) => c[0]);
    expect(urls[0]).toContain("drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMn");
    expect(urls[1]).toContain("dl=1");
    expect(urls[2]).toBe("https://cdn.exemplo.com/video.mp4");
  });

  it("página em vez de arquivo é recusada e o download é cancelado", async () => {
    const cancel = vi.fn(async () => {});
    vi.mocked(safeGet).mockResolvedValue({ status: 200, ok: true, headers: new Headers({ "content-type": "text/html" }), body: { cancel } as unknown as ReadableStream, url: "" });
    const r = await importRoute(imp("https://site.exemplo.com/pagina"));
    expect(r.status).toBe(422);
    expect(cancel).toHaveBeenCalled();
  });
});

describe("nuvem", () => {
  it("sem armazenamento configurado, o servidor explica o motivo (503) em vez de um 400 genérico", async () => {
    env.blobToken = "";
    const r = await blobRoute(new Request("http://localhost/api/blob", { method: "POST", body: JSON.stringify({ type: "blob.generate-client-token", payload: { pathname: "u/x/exports/a.mp4" } }) }));
    expect(r.status).toBe(503);
    expect((await r.json()).error).toMatch(/não está disponível no momento/);
  });
});
