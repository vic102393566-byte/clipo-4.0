import type { Page } from "@playwright/test";

// Realistic local projects (IndexedDB "clipo", as the app saves them): long names without spaces,
// several cuts in every format, approved/rejected/published states. No video file: posters fall back
// to the skeleton, which keeps the real card sizes.
const LONG = "VID_20261210_WA0012_entrevista_completa_podcast_episodio_45_versao_final_editada";
const formats = ["9:16", "9:16", "1:1", "4:5", "16:9", "9:16"] as const;

function clip(i: number, review: string) {
  return {
    id: `c${i}`,
    start: i * 40,
    end: i * 40 + 35,
    title: i === 0 ? "Comoeuganheimeuprimeiromilhãodereaissemprecisardeinvestimentoinicial" : `Corte ${i + 1}: o momento em que ele conta como tudo mudou depois da primeira venda`,
    hook: "pergunta",
    score: 92 - i * 7,
    reasons: ["Gancho forte nos primeiros segundos"],
    status: review === "approved" ? "approved" : "pending",
    review,
    publication: i === 2 ? { status: "failed", error: "A rede recusou a publicação: vídeo acima do limite de duração para esta conta ainda não verificada.", platforms: ["youtube"] } : null,
    edits: { format: formats[i % formats.length] },
  };
}

function project(id: string, name: string, n: number) {
  const words = Array.from({ length: 400 }, (_, i) => ({ w: i % 9 === 0 ? "empreendedorismo" : "palavra", s: i * 0.5, e: i * 0.5 + 0.4 }));
  return {
    id,
    name,
    createdAt: new Date(Date.now() - n * 3600_000).toISOString(),
    updatedAt: new Date().toISOString(),
    file: { name: `${name}.mp4`, size: 734_003_200, type: "video/mp4", duration: 2712, width: 1080, height: 1920 },
    status: "ready",
    settings: { language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true, removeSilence: true, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 10 },
    words,
    silences: [],
    energy: [],
    faces: [],
    fillers: [],
    retakes: [],
    notices: ["O áudio está em espanhol, mas o projeto foi criado em português: confira o idioma das legendas antes de publicar https://exemplo.com/um-link-bem-comprido-sem-espacos-para-quebrar"],
    clips: Array.from({ length: n }, (_, i) => clip(i, i === 1 ? "approved" : i === 3 ? "rejected" : "pending")),
    transcriptSource: "local",
    detectedLanguage: "pt",
  };
}

export const SEEDED = [project("e2e-p1", LONG, 6), project("e2e-p2", "Live de sexta com convidados", 3), project("e2e-p3", "Aula 3", 1)];

/** Writes the projects into this origin's IndexedDB (call after any page of the app has loaded). */
export async function seedProjects(page: Page) {
  await page.evaluate(async (projects) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("clipo", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      };
      req.onsuccess = () => {
        const t = req.result.transaction("projects", "readwrite");
        for (const p of projects) t.objectStore("projects").put(p);
        t.oncomplete = () => {
          req.result.close();
          resolve();
        };
        t.onerror = () => reject(t.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, SEEDED);
}
