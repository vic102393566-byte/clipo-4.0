import { describe, expect, it } from "vitest";
import { markRendered, publicationFromSend, setPublication, setReview } from "@/engine/clipState";
import { defaultEdits } from "@/engine/presets";
import { canDropRender, renderIsCurrent, renderSignature, stableJson } from "@/engine/renderCache";
import type { Clip, Project, ProjectSettings } from "@/engine/types";

const settings: ProjectSettings = {
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: true, removeFillers: true, removeRetakes: true, keywords: "", maxClips: 5,
};

function fixture(): { project: Project; clip: Clip } {
  const clip: Clip = { id: "c1", start: 2, end: 30, title: "Corte", hook: "pergunta", score: 80, reasons: [], status: "pending", edits: defaultEdits(settings, "Corte") };
  const project: Project = {
    id: "p1", name: "Projeto", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
    file: { name: "v.mp4", size: 1000, type: "video/mp4", duration: 60, width: 1920, height: 1080 },
    status: "ready", settings, words: [{ w: "oi", s: 2.1, e: 2.4 }], silences: [], energy: [], faces: [], fillers: [], retakes: [], clips: [clip], transcriptSource: "local",
  };
  return { project, clip };
}

describe("reaproveitar o vídeo já renderizado", () => {
  it("mesma edição e qualidade: mesma assinatura (a ordem das chaves não importa)", async () => {
    const { project, clip } = fixture();
    const a = await renderSignature(project, clip, "1080");
    const b = await renderSignature({ ...project }, { ...clip, edits: { ...clip.edits } }, "1080");
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
    expect(stableJson({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(stableJson({ a: [1, { c: 3, d: 2 }], b: 1 }));
  });

  it("aprovar, agendar, dar nota ou renomear o projeto não força renderizar de novo", async () => {
    const { project, clip } = fixture();
    const before = await renderSignature(project, clip, "1080");
    const c2 = structuredClone(clip);
    setReview(c2, "approved");
    setPublication(c2, publicationFromSend("2026-12-24T12:00:00Z", ["youtube"], { postId: "x" }));
    c2.feedback = "up";
    c2.score = 12;
    expect(await renderSignature({ ...project, name: "Outro nome", updatedAt: "2026-12-05T00:00:00Z" }, c2, "1080")).toBe(before);
  });

  it("mudar a legenda, o trecho, as palavras ou a qualidade gera um vídeo novo", async () => {
    const { project, clip } = fixture();
    const base = await renderSignature(project, clip, "1080");
    expect(await renderSignature(project, { ...clip, edits: { ...clip.edits, captions: false } }, "1080")).not.toBe(base);
    expect(await renderSignature(project, { ...clip, edits: { ...clip.edits, trimEnd: -2 } }, "1080")).not.toBe(base);
    expect(await renderSignature({ ...project, words: [{ w: "olá", s: 2.1, e: 2.4 }] }, clip, "1080")).not.toBe(base);
    expect(await renderSignature(project, clip, "720")).not.toBe(base);
  });

  it("o arquivo salvo só vale para a assinatura com que foi feito", async () => {
    const { project, clip } = fixture();
    const sig = await renderSignature(project, clip, "1080");
    expect(renderIsCurrent(clip, sig)).toBe(false);
    markRendered(clip, { url: "r2://u/0123456789abcdef/exports/a.mp4", sig, quality: "1080" });
    expect(renderIsCurrent(clip, sig)).toBe(true);
    expect(clip.exportedAt).toBeTruthy();
    const edited = { ...clip, edits: { ...clip.edits, captionY: 0.5 } };
    expect(renderIsCurrent(edited, await renderSignature(project, edited, "1080"))).toBe(false);
  });

  it("o arquivo antigo só é apagado se nenhum post agendado ou em processamento depende dele", () => {
    const { clip } = fixture();
    expect(canDropRender(clip)).toBe(true);
    setPublication(clip, publicationFromSend("2026-12-24T12:00:00Z", ["tiktok"]));
    expect(canDropRender(clip)).toBe(false);
    setPublication(clip, publicationFromSend(null, ["tiktok"])); // publicando agora: processando
    expect(canDropRender(clip)).toBe(false);
    setPublication(clip, { ...publicationFromSend(null, ["tiktok"]), status: "published" });
    expect(canDropRender(clip)).toBe(true);
  });
});
