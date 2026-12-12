import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { GET as connectRoute } from "@/app/api/social/connect/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";
import { ownKeyPrefix } from "@/lib/storage";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const bia: Session = { uid: "bia@x.com", email: "bia@x.com", name: "Bia", role: "member" };
const R2 = { R2_ACCOUNT_ID: "acc", R2_ACCESS_KEY_ID: "AKID", R2_SECRET_ACCESS_KEY: "s3cr3t-not-real", R2_BUCKET_NAME: "clipo", R2_ENDPOINT: "https://acc.r2.cloudflarestorage.com" };

const sent: Record<string, unknown>[] = [];
let accounts = ["acc_1", "acc_2", "acc_3"];

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  // members who already have accounts on Zernio have a profile there (reading no longer creates one)
  await db.put("social", "ana@x.com", { profileId: "prof", uid: "ana@x.com" });
  await db.put("social", "bia@x.com", { profileId: "prof_1", uid: "bia@x.com" });
  sent.length = 0;
  accounts = ["acc_1", "acc_2", "acc_3"];
  env.zernioKey = "zk_test";
  Object.assign(process.env, R2);
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
  vi.mocked(getSession).mockResolvedValue(ana);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (url.pathname.endsWith("/profiles") && method === "GET") return Response.json({ profiles: [{ _id: "prof", externalId: "x" }] });
    if (url.pathname.endsWith("/profiles")) return Response.json({ profile: { _id: "prof" } });
    if (url.pathname.endsWith("/accounts")) return Response.json({ accounts: accounts.map((id) => ({ _id: id, platform: "tiktok", username: id })) });
    if (url.pathname.includes("/connect")) return Response.json({ authUrl: "https://zernio.example/oauth" });
    if (url.pathname.endsWith("/posts") && method === "POST") {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ post: { _id: `post_${sent.length}`, status: "scheduled" } }, { status: 201 });
    }
    if (url.pathname.endsWith("/posts")) return Response.json({ posts: [] });
    return Response.json({}, { status: 404 });
  });
});

const publish = (targets: string[], videoUrl = "https://store.public.blob.vercel-storage.com/u/x/exports/c1.mp4", extra: Record<string, unknown> = {}) =>
  publishRoute(
    new Request("http://localhost/api/social/publish", {
      method: "POST",
      body: JSON.stringify({ caption: "Legenda", title: "Corte", videoUrl, clipId: "c1", tiktokPrivacy: "SELF_ONLY", targets: targets.map((accountId) => ({ platform: "tiktok", accountId })), ...extra }),
    }),
  );

describe("limite de contas por plano", () => {
  it("o plano Criador (1 conta) não conecta a segunda", async () => {
    const r = await connectRoute(new Request("http://localhost/api/social/connect?platform=tiktok"));
    expect(r.status).toBe(402);
    expect((await r.json()).code).toBe("limit");
  });

  it("uma conta conectada além do limite não publica, e nada é enviado", async () => {
    const r = await publish(["acc_1", "acc_3"]);
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/em 1 conta conectada/);
    expect(sent).toHaveLength(0);
  });

  it("dentro do limite publica normalmente", async () => {
    expect((await publish(["acc_1"])).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("administrador não tem limite de contas", async () => {
    vi.mocked(getSession).mockResolvedValue({ ...ana, role: "admin" });
    expect((await publish(["acc_1", "acc_2", "acc_3"])).status).toBe(200);
  });
});

describe("publicação de vídeo privado do R2", () => {
  async function stored(owner: Session) {
    const key = `${ownKeyPrefix(owner.uid)}exports/abcd1234-corte.mp4`;
    await db.put("r2-objects", key, { key, uid: owner.uid, size: 10, kind: "exports", type: "video/mp4", createdAt: new Date().toISOString() });
    return `r2://${key}`;
  }

  it("o Zernio recebe um link assinado (7 dias), nunca a chave nem o segredo", async () => {
    const ref = await stored(ana);
    expect((await publish(["acc_1"], ref)).status).toBe(200);
    const media = (sent[0].mediaItems as { url: string }[])[0].url;
    expect(media).toMatch(/^https:\/\/acc\.r2\.cloudflarestorage\.com\/clipo\/u\//);
    expect(new URL(media).searchParams.get("X-Amz-Expires")).toBe("604800");
    expect(media).not.toContain(R2.R2_SECRET_ACCESS_KEY);
  });

  it("não publica o vídeo de outro usuário", async () => {
    const ref = await stored(bia);
    const r = await publish(["acc_1"], ref);
    expect(r.status).toBe(404);
    expect(sent).toHaveLength(0);
  });

  it("agendamento além de 6 dias com vídeo privado é recusado com explicação", async () => {
    const ref = await stored(ana);
    const r = await publish(["acc_1"], ref, { scheduledFor: new Date(Date.now() + 10 * 86400_000).toISOString() });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/6 dias/);
  });
});
