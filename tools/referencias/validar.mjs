// Validation on the 10 held-out videos (data/referencias/divisao.json → validacao).
// Compares, per video, the measured value with (a) the engine's previous default
// (PRIOR) and (b) the new blended calibration, for the parameters the engine
// actually uses. Reads only derived numbers; never the videos or transcripts.
// Usage: node tools/referencias/validar.mjs   (writes docs/motor-de-edicao/validacao.md)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { categoriaDe } from "./categorias.mjs";

const PRIOR = {
  curiosidade: { captionY: 0.64, maxPause: 0.18, ideal: 40, shot: 2.0, maxStatic: 8 },
  edutainment: { captionY: 0.62, maxPause: 0.45, ideal: 90, shot: 2.0, maxStatic: 8 },
  podcast: { captionY: 0.72, maxPause: 0.4, ideal: 75, shot: 3.2, maxStatic: 8 },
  talkshow: { captionY: 0.76, maxPause: 0.6, ideal: 48, shot: 2.0, maxStatic: 8 },
  react: { captionY: 0.5, maxPause: 1.0, ideal: 30, shot: 3.2, maxStatic: 8 },
  gaming: { captionY: 0.6, maxPause: 0.6, ideal: 100, shot: 1.4, maxStatic: 8 },
  autoridade: { captionY: 0.7, maxPause: 0.9, ideal: 60, shot: 3.2, maxStatic: 8 },
  motion: { captionY: 0.56, maxPause: 0.2, ideal: 45, shot: 2.0, maxStatic: 8 },
};
// new values, copied from src/engine/calibration.ts output (CALIBRATION[c])
const NEW = JSON.parse(readFileSync(new URL("./calibracao-motor.json", import.meta.url), "utf8"));

const split = JSON.parse(readFileSync("data/referencias/divisao.json", "utf8"));
const rows = [];
for (const id of split.validacao) {
  const p = `data/referencias/videos/${id}.json`;
  if (!existsSync(p)) continue;
  const v = JSON.parse(readFileSync(p, "utf8"));
  const cat = categoriaDe(id);
  rows.push({
    id, cat,
    captionY: v.estimado.legendas.legenda?.y_centro ?? null,
    maxPause: v.estimado.pausas_de_fala.maior_s ?? null,
    duration: v.medido.duracao_s,
    shot: v.medido.cortes.plano_mediano_s ?? null,
    maxStatic: v.medido.cortes.maior_plano_s ?? null,
  });
}
const PARAMS = [
  ["captionY", "posição da legenda", (c) => c.captionY, (p) => p.captionY],
  ["maxPause", "maior pausa mantida", (c) => c.silence.min, (p) => p.maxPause],
  ["duration", "duração ideal", (c) => c.length.ideal, (p) => p.ideal],
  ["shot", "plano típico (s)", (c) => c.rhythm.shotMedian, (p) => p.shot],
  ["maxStatic", "maior trecho sem mudança (s)", (c) => c.rhythm.maxStatic, (p) => p.maxStatic],
];
const lines = [];
lines.push("# Validação nos 10 vídeos separados", "");
lines.push("Os 10 vídeos de validação **não** entraram na calibração. Para cada parâmetro que o motor usa, comparamos o valor medido em cada vídeo com o padrão antigo do motor e com a calibração nova (erro absoluto mediano; menor é melhor).", "");
lines.push("Os números descrevem como esses vídeos foram editados, não desempenho. Com 10 vídeos espalhados por 8 categorias, o resultado indica tendência, não prova.", "");
lines.push("| Parâmetro | Vídeos com medição | Erro do padrão antigo | Erro da calibração nova | Melhor |", "|---|---|---|---|---|");
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
for (const [k, label, getNew, getOld] of PARAMS) {
  const pairs = rows.filter((r) => typeof r[k] === "number").map((r) => ({ old: Math.abs(getOld(PRIOR[r.cat]) - r[k]), neu: Math.abs(getNew(NEW[r.cat]) - r[k]) }));
  const eo = med(pairs.map((p) => p.old));
  const en = med(pairs.map((p) => p.neu));
  const fx = (x) => (x === null ? "—" : x.toFixed(2));
  lines.push(`| ${label} | ${pairs.length} | ${fx(eo)} | ${fx(en)} | ${eo === null ? "—" : en < eo - 1e-9 ? "nova" : en > eo + 1e-9 ? "antiga" : "empate"} |`);
}
lines.push("", "## Por vídeo", "", "| Vídeo | Categoria | Legenda y | Maior pausa | Duração | Plano típico | Maior plano |", "|---|---|---|---|---|---|---|");
for (const r of rows) lines.push(`| ${r.id} | ${r.cat} | ${r.captionY ?? "—"} | ${r.maxPause ?? "—"} | ${r.duration} | ${r.shot ?? "—"} | ${r.maxStatic ?? "—"} |`);
writeFileSync("docs/motor-de-edicao/validacao.md", lines.join("\n") + "\n");
console.log(lines.slice(0, 13).join("\n"));
