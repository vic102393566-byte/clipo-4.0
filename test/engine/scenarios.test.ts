import { describe, expect, it } from "vitest";
import { detectFillers, detectSilences } from "@/engine/analysis";
import { findClips, selectClips } from "@/engine/hooks";
import { defaultEdits } from "@/engine/presets";
import { cutThroughWords, detectStutters } from "@/engine/speech";
import { buildTimeline } from "@/engine/timing";
import type { Category } from "@/engine/calibration";
import type { Clip, ProjectSettings, Word } from "@/engine/types";

// Synthetic, authorized-by-construction material: transcripts and energy curves generated here (no client media).
// Each scenario runs the same pipeline steps the browser runs (silences → clips → timeline) twice: as projects were
// cut before (no speech guard) and as new projects are cut now. Metrics are printed for the report.

type Scene = { name: string; text: string; category: string; bed?: boolean; soft?: number[]; stutter?: boolean };

const SCENARIOS: Scene[] = [
  { name: "podcast", category: "podcast", text: "Você sabia que a maioria das pessoas desiste no terceiro mês? Eu desisti duas vezes. Na terceira eu mudei uma coisa só. Eu parei de medir resultado e passei a medir constância. Constância é o que separa quem chega de quem para no meio. Hoje eu treino quatro vezes por semana sem pensar." },
  { name: "pregacao", category: "autoridade", stutter: true, text: "Diga comigo: eu não desisto. Escuta, escuta o que eu vou te falar. Não é sobre força, é sobre fé. Quem espera não fica parado, quem espera prepara o terreno. Ora, ora, você acha que a semente brota no mesmo dia? Ela brota no tempo certo. Amém." },
  { name: "gameplay", category: "gaming", bed: true, text: "Olha isso aqui, ninguém faz essa jogada. Eu pulo pela janela e caio atrás do time inteiro. Três abates em dois segundos. O segredo é ouvir os passos antes de ver o inimigo. Foi assim que eu ganhei o campeonato." },
  { name: "aula", category: "edutainment", soft: [9], text: "Existem três erros que todo iniciante comete em finanças. O primeiro é não ter reserva de emergência. O segundo é pagar juros do cartão. O terceiro é investir sem entender o produto. Corrija esses três e você já está na frente de noventa por cento das pessoas." },
  { name: "narrativa", category: "podcast", text: "Era meia-noite quando o telefone tocou. Do outro lado, uma voz que eu não ouvia há dez anos. Ela disse só uma frase. Você precisa voltar para casa. Eu larguei tudo e peguei o primeiro ônibus. O que eu encontrei lá mudou a minha vida para sempre." },
  { name: "varias-pessoas", category: "talkshow", text: "E aí, você acredita nisso? Eu não acreditava até ver. Sério? Sério, eu vi com meus próprios olhos. Então conta o que aconteceu. A gente estava gravando e a luz apagou sozinha. Ninguém explicou até hoje o que foi aquilo." },
];

const settings = (category: string, over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "short", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: true, removeFillers: true, removeRetakes: false, keywords: "", maxClips: 0, category: category as ProjectSettings["category"], ...over,
});

/** words with natural rhythm: longer pauses after punctuation, a few long hesitations; energy at 100 ms */
function synth(sc: Scene, repeat = 3) {
  const words: Word[] = [];
  let t = 0.6;
  let k = 0;
  const tokens = Array.from({ length: repeat }, () => sc.text).join(" ").split(" ");
  tokens.forEach((w, i) => {
    const dur = 0.18 + 0.03 * (w.length % 6);
    words.push({ w, s: t, e: t + dur });
    k++;
    const pause = /[.?!:]$/.test(w) ? 0.55 + (k % 3) * 0.2 : k % 11 === 0 ? 0.42 : 0.06;
    t += dur + pause;
    void i;
  });
  const duration = t + 0.8;
  const voice = -16;
  const floor = sc.bed ? -30 : -62;
  const energy = Array.from({ length: Math.ceil(duration * 10) }, (_, i) => floor + ((i * 7919) % 5) * 0.4);
  const softIdx = new Set((sc.soft ?? []).flatMap((n) => [n, n + tokens.length / repeat, n + (2 * tokens.length) / repeat]));
  words.forEach((w, i) => {
    // a soft word sits under the silence threshold (said almost whispering)
    const level = softIdx.has(i) ? floor + 4 : voice;
    for (let j = Math.floor(w.s * 10); j < Math.ceil(w.e * 10) && j < energy.length; j++) energy[j] = level + ((j * 31) % 3);
  });
  return { words, energy, duration };
}

function run(sc: Scene, guard: boolean) {
  const { words, energy, duration } = synth(sc);
  const silences = detectSilences(energy, 0.1, 0.15);
  const st = settings(sc.category);
  const clips = findClips({ words, energy, silences, duration, length: "short", maxClips: 0, category: st.category as Category, language: "pt" });
  const picked = selectClips(clips, 0, duration);
  const fillers = [...new Set([...detectFillers(words), ...(guard ? detectStutters(words) : [])])];
  const project = { words, silences, retakes: [], fillers, settings: st };
  let clipped = 0;
  let total = 0;
  for (const c of picked) {
    const clip: Clip = { id: "c", start: c.start, end: c.end, title: c.title, hook: c.hook, score: c.score, reasons: [], status: "pending", edits: { ...defaultEdits(st, c.title), speechGuard: guard || undefined } };
    const tl = buildTimeline(project, clip);
    const keep = words.filter((_, i) => !fillers.includes(i));
    clipped += cutThroughWords(tl.ranges, keep).length;
    total += tl.duration;
  }
  return { clips: picked, clipped, total, words };
}

describe("cenários (antes × depois)", () => {
  for (const sc of SCENARIOS) {
    it(`${sc.name}: nenhuma palavra cortada nos projetos novos; cortes com começo e fim`, () => {
      const before = run(sc, false);
      const after = run(sc, true);
      console.log(`[cenario] ${sc.name}: cortes ${before.clips.length}→${after.clips.length} · palavras cortadas ${before.clipped}→${after.clipped} · duração ${before.total.toFixed(1)}s→${after.total.toFixed(1)}s`);
      expect(after.clips.length).toBeGreaterThan(0);
      expect(after.clipped).toBe(0);
      expect(after.clipped).toBeLessThanOrEqual(before.clipped);
      for (const c of after.clips) {
        // ends on a complete sentence, never opens on an audience prompt
        expect(c.text.trim()).toMatch(/[.?!]["”]?$/);
        expect(c.text.startsWith("Diga comigo")).toBe(false);
      }
    });
  }

  it("pregação: o gaguejo sai, o 'ora, ora' retórico fica", () => {
    const { words } = synth(SCENARIOS[1], 1);
    const st = detectStutters(words).map((i) => words[i].w);
    expect(st).toContain("Escuta,");
    expect(st).not.toContain("Ora,");
  });
});

describe("desempenho", () => {
  it("1 hora de fala: seleção de cortes e linhas do tempo em poucos segundos", () => {
    const sc = SCENARIOS[0];
    const { words, energy, duration } = synth(sc, 160); // ~1 h
    const silences = detectSilences(energy, 0.1, 0.15);
    const t0 = performance.now();
    const clips = findClips({ words, energy, silences, duration, length: "auto", maxClips: 0, category: "podcast", language: "pt" });
    const picked = selectClips(clips, 0, duration);
    const st = settings("podcast");
    for (const c of picked) {
      buildTimeline({ words, silences, retakes: [], fillers: detectStutters(words), settings: st }, { id: "c", start: c.start, end: c.end, title: "t", hook: "historia", score: 1, reasons: [], status: "pending", edits: { ...defaultEdits(st, "t"), speechGuard: true } });
    }
    const ms = performance.now() - t0;
    console.log(`[desempenho] ${(duration / 60).toFixed(0)} min de fala, ${words.length} palavras: ${picked.length} cortes em ${ms.toFixed(0)} ms`);
    expect(duration).toBeGreaterThan(3000);
    expect(ms).toBeLessThan(15000);
    // the same video gives one clip per subject: the repeated text does not become dozens of copies
    expect(picked.length).toBeLessThanOrEqual(30);
  });
});
