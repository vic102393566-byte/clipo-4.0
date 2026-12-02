import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/safe-fetch", () => ({ safeGet: vi.fn() }));

import { POST as importRoute } from "@/app/api/import/route";
import { env } from "@/lib/env";
import { safeGet } from "@/lib/safe-fetch";
import { getSession } from "@/lib/session";

const imp = (url: string) => new Request("http://localhost/api/import", { method: "POST", body: JSON.stringify({ url }) });

beforeEach(() => {
  vi.mocked(getSession).mockResolvedValue({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" });
  vi.mocked(safeGet).mockReset();
  env.blobToken = "";
});

describe("importação sem armazenamento configurado (bug do teste prático)", () => {
  it("link do YouTube recebe a explicação da plataforma, não 'armazenamento não configurado'", async () => {
    const r = await importRoute(imp("https://www.youtube.com/watch?v=abc"));
    expect(r.status).toBe(422);
    expect((await r.json()).error).toMatch(/YouTube Studio/);
  });

  it("link aceito sem armazenamento: 503 com código e orientação, sem baixar nada", async () => {
    const r = await importRoute(imp("https://cdn.exemplo.com/video.mp4"));
    expect(r.status).toBe(503);
    const j = await r.json();
    expect(j.code).toBe("storage_not_configured");
    expect(j.error).toMatch(/Envie o arquivo/);
    expect(safeGet).not.toHaveBeenCalled();
  });
});
