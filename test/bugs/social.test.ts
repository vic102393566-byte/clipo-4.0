import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));

import { DELETE as deletePost, GET as getPosts } from "@/app/api/social/posts/route";
import { POST as publishRoute } from "@/app/api/social/publish/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { getSession } from "@/lib/session";
import { getUsage } from "@/lib/usage";
import { profileFor } from "@/lib/zernio";

const ana: Session = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member" };

/** Fake Zernio: records every request; nothing leaves the test. */
type Call = { method: string; path: string; body: Record<string, unknown> | null };
let calls: Call[] = [];
let postsResponse: () => Response;
function fakeZernio() {
  calls = [];
  postsResponse = () => Response.json({ posts: [] });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, path: url.pathname.replace("/api/v1", "") + url.search, body });
    await new Promise((r) => setTimeout(r, 5));
    if (url.pathname.endsWith("/profiles") && method === "GET") return Response.json({ profiles: [] });
    if (url.pathname.endsWith("/profiles") && method === "POST") return Response.json({ profile: { _id: `prof_${calls.length}`, name: "x" } });
    if (url.pathname.endsWith("/accounts"))
      return Response.json({ accounts: [{ _id: "acc_tt", platform: "tiktok", username: "ana" }, { _id: "acc_yt", platform: "youtube", username: "ana" }] });
    if (url.pathname.endsWith("/posts") && method === "POST") return Response.json({ post: { _id: "post_1", status: "scheduled" } }, { status: 201 });
    if (url.pathname.endsWith("/posts") && method === "GET") return postsResponse();
    if (url.pathname.includes("/posts/") && method === "DELETE") return Response.json({ error: "Post not found" }, { status: 404 });
    return Response.json({}, { status: 404 });
  });
}

const publishReq = (extra: Record<string, unknown> = {}) =>
  new Request("http://localhost/api/social/publish", {
    method: "POST",
    body: JSON.stringify({
      caption: "Legenda",
      tiktokPrivacy: "PUBLIC_TO_EVERYONE",
      // the creator's YouTube choices (required when YouTube is a target)
      youtubePrivacy: "public",
      youtubeMadeForKids: false,
      title: "Corte",
      videoUrl: "https://store.public.blob.vercel-storage.com/u/x/exports/c1.mp4",
      projectId: "p_proj00001",
      clipId: "c1",
      targets: [
        { platform: "tiktok", accountId: "acc_tt" },
        { platform: "youtube", accountId: "acc_yt" },
      ],
      ...extra,
    }),
  });

beforeEach(async () => {
  (db as unknown as { reset(): void }).reset();
  // members who already have accounts on Zernio have a profile there (reading no longer creates one)
  await db.put("social", "ana@x.com", { profileId: "prof", uid: "ana@x.com" });
  env.zernioKey = "zk_test";
  await setMemberStatus("ana@x.com", "active", "purchase_approved", { plan: "Plano Pro" });
  vi.mocked(getSession).mockResolvedValue(ana);
  fakeZernio();
});

describe("agendamento e publicação (Zernio simulado)", () => {
  it("08/12 às 18:00 em São Paulo chega como 21:00 UTC; horário sem fuso e passado são recusados; publicar agora não agenda", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-08T13:00:00Z")); // 10:00 em São Paulo
    const ok = await publishRoute(publishReq({ scheduledFor: "2026-12-08T21:00:00.000Z", timezone: "America/Sao_Paulo" }));
    expect(ok.status).toBe(200);
    const bare = await publishRoute(publishReq({ scheduledFor: "2026-12-08T18:00", clipId: "c_bare" }));
    expect(bare.status).toBe(400);
    expect((await bare.json()).code).toBe("bad_date");
    const past = await publishRoute(publishReq({ scheduledFor: "2026-08-12T21:00:00.000Z", timezone: "America/Sao_Paulo", clipId: "c_past" }));
    expect(past.status).toBe(400);
    expect((await past.json()).error).toContain("12/08/2026 às 18:00");
    calls = [];
    const now = await publishRoute(publishReq({ scheduledFor: null, clipId: "c_now" }));
    expect(now.status).toBe(200);
    expect(calls.find((c) => c.method === "POST" && c.path === "/posts")!.body!.publishNow).toBe(true);
    vi.mocked(Date.now).mockRestore();
  });

  it("agenda com o instante exato e fuso UTC, sem deslocar o horário", async () => {
    const when = "2027-01-10T18:30:00.000Z"; // 15:30 em São Paulo
    const r = await publishRoute(publishReq({ scheduledFor: when }));
    expect(r.status).toBe(200);
    const sent = calls.find((c) => c.method === "POST" && c.path === "/posts")!.body!;
    expect(sent.scheduledFor).toBe(when);
    expect(sent.timezone).toBe("UTC");
    expect(sent.publishNow).toBeUndefined();
    expect((sent.platforms as { platform: string }[]).map((p) => p.platform)).toEqual(["tiktok", "youtube"]);
  });

  it("grava data, horário e redes do agendamento no registro do Clipo", async () => {
    await publishRoute(publishReq({ scheduledFor: "2027-01-10T18:30:00.000Z" }));
    const rec = await db.get<{ scheduledFor: string; targets: { platform: string }[] }>("posts:ana@x.com", "post_1");
    expect(rec?.scheduledFor).toBe("2027-01-10T18:30:00.000Z");
    expect(rec?.targets.map((t) => t.platform)).toEqual(["tiktok", "youtube"]);
  });

  it("a agenda mostra o agendamento mesmo quando a lista do Zernio ainda não o traz", async () => {
    await publishRoute(publishReq({ scheduledFor: "2027-01-10T18:30:00.000Z" }));
    const j = await (await getPosts()).json();
    expect(j.posts).toHaveLength(1);
    expect(j.posts[0]).toMatchObject({ id: "post_1", status: "scheduled", scheduledFor: "2027-01-10T18:30:00.000Z" });
    expect(j.posts[0].platforms.map((p: { platform: string }) => p.platform)).toEqual(["tiktok", "youtube"]);
  });

  it("a agenda continua mostrando o que foi agendado se o Zernio estiver fora do ar", async () => {
    await publishRoute(publishReq({ scheduledFor: "2027-01-10T18:30:00.000Z" }));
    postsResponse = () => Response.json({ error: "down" }, { status: 503 });
    const r = await getPosts();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.posts).toHaveLength(1);
    expect(j.warning).toBeTruthy();
  });

  it("completa data e redes quando a lista do Zernio vem sem elas", async () => {
    await publishRoute(publishReq({ scheduledFor: "2027-01-10T18:30:00.000Z" }));
    postsResponse = () => Response.json({ posts: [{ _id: "post_1", status: "scheduled", platforms: [] }] });
    const j = await (await getPosts()).json();
    expect(j.posts[0].scheduledFor).toBe("2027-01-10T18:30:00.000Z");
    expect(j.posts[0].platforms).toHaveLength(2);
  });

  it("cancelar um agendamento que o Zernio já não tem remove o registro", async () => {
    await publishRoute(publishReq({ scheduledFor: "2027-01-10T18:30:00.000Z" }));
    postsResponse = () => Response.json({ posts: [] });
    const r = await deletePost(new Request("http://localhost/api/social/posts?id=post_1", { method: "DELETE" }));
    expect(r.status).toBe(200);
    expect(await db.get("posts:ana@x.com", "post_1")).toBeNull();
  });

  it("recusa agendamento no passado", async () => {
    const r = await publishRoute(publishReq({ scheduledFor: "2020-01-01T00:00:00.000Z" }));
    expect(r.status).toBe(400);
    expect(calls.some((c) => c.method === "POST" && c.path === "/posts")).toBe(false);
  });

  it("requisições paralelas na primeira visita criam um único perfil no Zernio", async () => {
    await Promise.all([profileFor("nova@x.com"), profileFor("nova@x.com"), profileFor("nova@x.com")]);
    expect(calls.filter((c) => c.method === "POST" && c.path === "/profiles")).toHaveLength(1);
  });

  it("publicar um projeto sincronizado e não cobrado cobra as horas antes", async () => {
    await db.put("projects:ana@x.com", "p_proj00001", { id: "p_proj00001", createdAt: new Date().toISOString(), status: "ready", file: { duration: 900 }, clips: [] });
    await publishRoute(publishReq());
    expect((await getUsage("ana@x.com")).seconds).toBe(900);
  });
});

describe("texto de cada rede chega à Zernio", () => {
  it("customContent por rede e título do YouTube por plataforma", async () => {
    const r = await publishRoute(publishReq({ variants: { tiktok: { title: "TT", caption: "Texto do TikTok #minecraft" }, youtube: { title: "Título do Shorts", caption: "Descrição do YouTube" }, instagram: { title: "IG", caption: "não publicado" } } }));
    expect(r.status).toBe(200);
    const sent = calls.find((c) => c.method === "POST" && c.path === "/posts")!.body!;
    const p = sent.platforms as { platform: string; customContent?: string; platformSpecificData?: { title: string; visibility?: string; madeForKids?: boolean } }[];
    expect(p.find((x) => x.platform === "tiktok")!.customContent).toBe("Texto do TikTok #minecraft");
    expect(p.find((x) => x.platform === "youtube")!.customContent).toBe("Descrição do YouTube");
    expect(p.find((x) => x.platform === "youtube")!.platformSpecificData!.title).toBe("Título do Shorts");
    // the creator's choices reach YouTube through the partner too (never a fixed public / not-for-kids)
    expect(p.find((x) => x.platform === "youtube")!.platformSpecificData).toMatchObject({ visibility: "public", madeForKids: false });
    expect(p.some((x) => x.customContent === "não publicado")).toBe(false);
  });

  it("sem textos por rede, segue como antes (legenda única)", async () => {
    await publishRoute(publishReq());
    const sent = calls.find((c) => c.method === "POST" && c.path === "/posts")!.body!;
    expect(sent.content).toBe("Legenda");
    expect((sent.platforms as { customContent?: string }[]).every((x) => x.customContent === undefined)).toBe(true);
  });
});

describe("YouTube pela integração parceira: escolhas do criador", () => {
  it("visibilidade e conteúdo para crianças seguem o que o criador escolheu", async () => {
    const r = await publishRoute(publishReq({ youtubePrivacy: "unlisted", youtubeMadeForKids: true }));
    expect(r.status).toBe(200);
    const sent = calls.find((c) => c.method === "POST" && c.path === "/posts")!.body!;
    const yt = (sent.platforms as { platform: string; platformSpecificData?: Record<string, unknown> }[]).find((x) => x.platform === "youtube")!;
    expect(yt.platformSpecificData).toMatchObject({ visibility: "unlisted", madeForKids: true });
  });
  it("sem as escolhas do YouTube, nada é enviado à integração", async () => {
    const r = await publishRoute(publishReq({ youtubePrivacy: undefined, youtubeMadeForKids: undefined }));
    expect(r.status).toBe(400);
    expect(calls.some((c) => c.method === "POST" && c.path === "/posts")).toBe(false);
  });
});
