import { describe, expect, it } from "vitest";
import { deleteClip, headline, inTab, markExported, publicationFromPost, readyToSchedule, reconcile, reviewOf, setPublication, setReview, toggleApprove } from "@/engine/clipState";
import type { Clip, Project } from "@/engine/types";
import { aggregateStatus, friendlyError, normalizeStatus } from "@/lib/publish-status";

const clip = (extra: Partial<Clip> = {}): Clip => ({ id: "c1", start: 0, end: 30, title: "T", hook: "pergunta", score: 70, reasons: [], status: "pending", edits: {} as Clip["edits"], ...extra });
const project = (clips: Clip[]): Project => ({ id: "p1", clips }) as unknown as Project;
const post = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "post_1",
  status,
  scheduledFor: "2030-01-01T12:00:00.000Z",
  platforms: [{ platform: "tiktok", status, url: null }],
  clipo: { projectId: "p1", clipId: "c1" },
  ...extra,
});

describe("aprovar, rejeitar, recuperar e excluir são ações separadas", () => {
  it("exportar um corte rejeitado não o tira dos rejeitados (antes ele voltava para 'Exportados')", () => {
    const c = setReview(clip(), "rejected");
    markExported(c, "https://blob/x.mp4");
    expect(c.status).toBe("rejected");
    expect(inTab(c, "rejected")).toBe(true);
    expect(inTab(c, "exported")).toBe(false);
    expect(inTab(c, "all")).toBe(false);
    expect(c.exportUrl).toBe("https://blob/x.mp4"); // the export is kept, ready if recovered
  });

  it("aprovar um corte exportado não apaga a exportação (antes virava só 'aprovado')", () => {
    const c = markExported(clip(), "https://blob/x.mp4");
    toggleApprove(c);
    expect(reviewOf(c)).toBe("approved");
    expect(inTab(c, "exported")).toBe(true);
    expect(inTab(c, "approved")).toBe(true);
  });

  it("aprovar de novo desfaz a aprovação, sem mexer no resto", () => {
    const c = toggleApprove(toggleApprove(clip()));
    expect(reviewOf(c)).toBe("pending");
  });

  it("recuperar devolve o corte para a revisão com a exportação intacta", () => {
    const c = markExported(setReview(clip(), "rejected"), "https://blob/x.mp4");
    setReview(c, "pending");
    expect(inTab(c, "all")).toBe(true);
    expect(inTab(c, "exported")).toBe(true);
    expect(headline(c)).toBe("exported");
  });

  it("excluir definitivamente remove o corte; agendado precisa ser cancelado antes", () => {
    const scheduled = setPublication(clip({ id: "c2" }), { postId: "x", status: "scheduled", scheduledFor: "2030-01-01T00:00:00Z", platforms: ["tiktok"], updatedAt: "" });
    const p = project([clip(), scheduled]);
    expect(deleteClip(p, "c1")).toEqual({ ok: true });
    expect(p.clips.map((c) => c.id)).toEqual(["c2"]);
    const r = deleteClip(p, "c2");
    expect(r.ok).toBe(false);
    expect(p.clips).toHaveLength(1);
  });

  it("projetos antigos (só com status) continuam corretos", () => {
    expect(reviewOf(clip({ status: "exported" }))).toBe("approved");
    expect(inTab(clip({ status: "scheduled", scheduledAt: "2030-01-01T00:00:00Z" }), "scheduled")).toBe(true);
    expect(inTab(clip({ status: "rejected" }), "rejected")).toBe(true);
  });

  it("fila de agendamento: só aprovados/exportados que ainda não foram agendados", () => {
    expect(readyToSchedule(toggleApprove(clip()))).toBe(true);
    expect(readyToSchedule(clip())).toBe(false);
    expect(readyToSchedule(markExported(setReview(clip(), "rejected"), "u"))).toBe(false);
    const sch = setPublication(toggleApprove(clip()), { postId: "x", status: "scheduled", scheduledFor: null, platforms: [], updatedAt: "" });
    expect(readyToSchedule(sch)).toBe(false);
    const failed = setPublication(toggleApprove(clip()), { postId: "x", status: "failed", scheduledFor: null, platforms: [], updatedAt: "" });
    expect(readyToSchedule(failed)).toBe(true); // can be retried
  });
});

describe("estados de publicação", () => {
  const now = Date.parse("2029-06-01T00:00:00Z");
  it.each([
    ["scheduled", "scheduled"],
    ["publishing", "processing"],
    ["pending", "processing"],
    ["published", "published"],
    ["failed", "failed"],
    ["partial", "partial"],
    ["cancelled", "canceled"],
  ])("%s → %s", (raw, want) => expect(normalizeStatus(raw, "2030-01-01T00:00:00Z", now)).toBe(want));

  it("agendado com horário já passado aparece como processando (não como agendado no passado)", () => {
    expect(normalizeStatus("scheduled", "2029-05-31T23:00:00Z", now)).toBe("processing");
  });

  it("uma rede falhou e outra publicou = parcial", () => {
    expect(aggregateStatus([{ status: "published" }, { status: "failed" }], "processing")).toBe("partial");
  });

  it("a falha do TikTok vira uma mensagem clara, com o detalhe original", () => {
    const m = friendlyError("access_token_invalid: The access token is invalid or not found", "tiktok")!;
    expect(m).toMatch(/TikTok: a autorização expirou/);
    expect(m).toMatch(/Reconecte/);
    expect(m).toContain("access_token_invalid");
    expect(friendlyError("unaudited_client_can_only_post_to_private_accounts", "tiktok")).toMatch(/privad/);
    expect(friendlyError("spam_risk_too_many_posts", "tiktok")).toMatch(/limite/);
    expect(friendlyError("", "tiktok")).toBeNull();
    expect(friendlyError("algo estranho", "youtube")).toBe("YouTube: algo estranho");
  });

  it("post cancelado não volta a aparecer como agendado, mesmo se a rede ainda listar \"scheduled\"", () => {
    const pub = publicationFromPost({ ...post("cancelled"), scheduledFor: "2030-01-01T00:00:00Z", platforms: [{ platform: "youtube", status: "scheduled", url: null }] }, now);
    expect(pub.status).toBe("canceled");
  });

  it("publicationFromPost traduz a falha por rede", () => {
    const pub = publicationFromPost({ ...post("failed"), platforms: [{ platform: "tiktok", status: "failed", url: null, error: "token expired" }] }, now);
    expect(pub.status).toBe("failed");
    expect(pub.error).toMatch(/Reconecte/);
  });
});

describe("sincronização com as redes (aba Agendados)", () => {
  it("um corte agendado em outra tela aparece em Agendados ao ler os posts", () => {
    const p = project([toggleApprove(clip())]);
    expect(reconcile(p, [post("scheduled")], Date.parse("2029-06-01T00:00:00Z"))).toBe(true);
    expect(inTab(p.clips[0], "scheduled")).toBe(true);
    expect(p.clips[0].status).toBe("scheduled");
  });

  it("o horário passou e a rede publicou: o corte vai para Publicados", () => {
    const p = project([toggleApprove(clip())]);
    reconcile(p, [post("scheduled")], Date.parse("2029-06-01T00:00:00Z"));
    reconcile(p, [post("published")], Date.parse("2030-01-02T00:00:00Z"));
    expect(inTab(p.clips[0], "published")).toBe(true);
  });

  it("a rede recusou: o corte vai para Falhas com a mensagem", () => {
    const p = project([toggleApprove(clip())]);
    reconcile(p, [{ ...post("failed"), platforms: [{ platform: "tiktok", status: "failed", url: null, error: "spam_risk_too_many_posts" }] }]);
    expect(inTab(p.clips[0], "failed")).toBe(true);
    expect(p.clips[0].publication?.error).toMatch(/limite/);
  });

  it("nada mudou: não salva de novo", () => {
    const p = project([toggleApprove(clip())]);
    const now = Date.parse("2029-06-01T00:00:00Z");
    reconcile(p, [post("scheduled")], now);
    expect(reconcile(p, [post("scheduled")], now)).toBe(false);
  });

  it("posts de outro projeto ou corte são ignorados", () => {
    const p = project([toggleApprove(clip())]);
    expect(reconcile(p, [{ ...post("published"), clipo: { projectId: "outro", clipId: "c1" } }])).toBe(false);
  });

  it("rejeitado continua rejeitado mesmo com post publicado", () => {
    const p = project([setReview(clip(), "rejected")]);
    reconcile(p, [post("published")]);
    expect(p.clips[0].status).toBe("rejected");
    expect(inTab(p.clips[0], "rejected")).toBe(true);
  });
});
