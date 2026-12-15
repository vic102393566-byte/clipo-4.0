import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { POST as publishRoute } from "@/app/api/social/publish/route";
import { GET as creatorRoute } from "@/app/api/social/tiktok/creator/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";

// TikTok through the partner (Zernio): the same Content Sharing Guidelines choices reach its API
// (docs.zernio.com/platforms/tiktok/fields) and the creator info comes from /accounts/{id}/tiktok/creator-info.

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };
const sent: Record<string, unknown>[] = [];
const asked: string[] = [];
let creator: Record<string, unknown> = {};

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  await db.put("social", "ana@x.com", { profileId: "prof", uid: "ana@x.com" });
  env.zernioKey = "zk_test";
  sent.length = 0;
  asked.length = 0;
  creator = {
    creator: { nickname: "Ana Criadora", canPostMore: true },
    privacyLevels: [{ value: "PUBLIC_TO_EVERYONE" }, { value: "SELF_ONLY" }],
    postingLimits: { maxVideoDurationSec: 180, interactionSettings: { allow_comment: { enabled: true }, allow_duet: { enabled: false }, allow_stitch: { enabled: true } } },
  };
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Criador" });
  vi.mocked(getSession).mockResolvedValue(ana);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname.endsWith("/accounts") && method === "GET") return Response.json({ accounts: [{ _id: "acc_tt", platform: "tiktok", username: "ana" }] });
    if (url.pathname.includes("/tiktok/creator-info")) {
      asked.push(url.pathname);
      return Response.json(creator);
    }
    if (url.pathname.endsWith("/posts") && method === "POST") {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ post: { _id: "post_1", status: "publishing" } }, { status: 201 });
    }
    return Response.json({}, { status: 404 });
  });
});

const publish = (extra: Record<string, unknown>) =>
  publishRoute(
    new Request("http://localhost/api/social/publish", {
      method: "POST",
      body: JSON.stringify({ caption: "Legenda", title: "Corte", videoUrl: "https://store.public.blob.vercel-storage.com/u/x/exports/c1.mp4", projectId: "p_proj00001", clipId: "c1", targets: [{ platform: "tiktok", accountId: "acc_tt" }], ...extra }),
    }),
  );

describe("TikTok pela integração parceira", () => {
  it("informações do criador: apelido, privacidade da conta, interação desativada e duração máxima", async () => {
    const r = await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=acc_tt"));
    expect(r.status).toBe(200);
    const [c] = (await r.json()).creators;
    expect(c).toMatchObject({ accountId: "acc_tt", nickname: "Ana Criadora", privacyOptions: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], comment: true, duet: false, stitch: true, maxDurationSec: 180, canPost: true });
    expect(asked).toEqual(["/api/v1/accounts/acc_tt/tiktok/creator-info"]);
  });

  it("conta que não é do cliente não é consultada no parceiro", async () => {
    const r = await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=acc_de_outro"));
    expect(r.status).toBe(404);
    expect(asked).toHaveLength(0);
  });

  it("criador sem permissão de postar agora aparece como bloqueado", async () => {
    creator = { ...creator, creator: { nickname: "Ana", canPostMore: false } };
    const [c] = (await (await creatorRoute(new Request("http://localhost/api/social/tiktok/creator?accountId=acc_tt"))).json()).creators;
    expect(c.canPost).toBe(false);
  });

  it("interações escolhidas e divulgação 'Sua marca' chegam ao parceiro; nada ligado por padrão", async () => {
    await publish({ tiktokPrivacy: "PUBLIC_TO_EVERYONE", tiktok: { comment: true, duet: false, stitch: false, yourBrand: true, branded: false } });
    expect(sent[0].tiktokSettings).toMatchObject({ privacy_level: "PUBLIC_TO_EVERYONE", allow_comment: true, allow_duet: false, allow_stitch: false, commercialContentType: "brand_organic", express_consent_given: true });
  });

  it("sem escolhas (cliente antigo): interações desligadas e sem divulgação", async () => {
    await publish({ tiktokPrivacy: "SELF_ONLY" });
    expect(sent[0].tiktokSettings).toMatchObject({ allow_comment: false, allow_duet: false, allow_stitch: false, commercialContentType: "none" });
  });

  it("as duas divulgações juntas: conteúdo de marca + sua marca", async () => {
    await publish({ tiktokPrivacy: "PUBLIC_TO_EVERYONE", tiktok: { comment: false, duet: false, stitch: false, yourBrand: true, branded: true } });
    expect(sent[0].tiktokSettings).toMatchObject({ commercialContentType: "brand_content", brandPartnerPromote: true, isBrandOrganicPost: true });
  });

  it("conteúdo de marca com 'Só eu' é recusado e nada é enviado", async () => {
    const r = await publish({ tiktokPrivacy: "SELF_ONLY", tiktok: { comment: false, duet: false, stitch: false, yourBrand: false, branded: true } });
    expect(r.status).toBe(400);
    expect(sent).toHaveLength(0);
  });
});
