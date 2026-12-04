#!/usr/bin/env node
// Aggregates data/referencias/videos/*.json into per-category calibration numbers.
//
//   node tools/referencias/agregar.mjs
//
// Only the CALIBRATION split is aggregated; the validation split (divisao.json) is kept
// out so it can later check the engine without having shaped it.
// Output: data/referencias/calibracao.json and docs/motor-de-edicao/analise-53-videos.md

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve("data/referencias");
const videos = readdirSync(join(ROOT, "videos")).map((f) => {
  const v = JSON.parse(readFileSync(join(ROOT, "videos", f), "utf8"));
  const fp = join(ROOT, "fala", f);
  return { ...v, fala: existsSync(fp) ? JSON.parse(readFileSync(fp, "utf8")) : null };
});
const F = (v) => (v.fala?.fala ? v.fala : null);
const split = JSON.parse(readFileSync(join(ROOT, "divisao.json"), "utf8"));
const calib = videos.filter((v) => split.calibracao.includes(v.id));

const q = (xs, p) => {
  const s = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return Math.round((s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)) * 100) / 100;
};
const share = (xs) => {
  const k = xs.filter((x) => x !== null && x !== undefined);
  return k.length ? Math.round((k.filter(Boolean).length / k.length) * 100) / 100 : null;
};

// metric: [label, origin, getter]
const METRICS = [
  ["duracao_s", "medido", (v) => v.medido.duracao_s],
  ["cortes_por_min", "medido", (v) => v.medido.cortes.por_minuto],
  ["plano_mediano_s", "medido", (v) => v.medido.cortes.plano_mediano_s],
  ["maior_plano_s", "medido", (v) => v.medido.cortes.maior_plano_s],
  ["primeiro_corte_s", "medido", (v) => v.medido.cortes.primeiro_corte_s],
  ["lufs_integrado", "medido", (v) => v.medido.audio.integrado_lufs],
  ["lra_lu", "medido", (v) => v.medido.audio.faixa_lra_lu],
  ["pico_real_dbtp", "medido", (v) => v.medido.audio.pico_real_dbtp],
  ["abertura_vs_media_lu", "medido", (v) => v.medido.audio.primeiros_2s_vs_integrado_lu],
  ["silencio_profundo_s", "medido", (v) => v.medido.silencio_absoluto.silencio_profundo_s],
  ["pausas_por_min", "estimado", (v) => v.estimado.pausas_de_fala.por_minuto],
  ["pausa_mediana_s", "estimado", (v) => v.estimado.pausas_de_fala.mediana_s],
  ["pausa_p90_s", "estimado", (v) => v.estimado.pausas_de_fala.p90_s],
  ["maior_pausa_s", "estimado", (v) => v.estimado.pausas_de_fala.maior_s],
  ["fracao_em_pausa", "estimado", (v) => v.estimado.pausas_de_fala.fracao_do_tempo],
  ["cortes_em_pausa", "estimado", (v) => v.estimado.pausas_de_fala.cortes_em_pausa],
  ["trocas_de_cena_por_min", "estimado", (v) => v.estimado.zoom.trocas_de_cena_por_minuto],
  ["jump_cuts_por_min", "estimado", (v) => v.estimado.zoom.cortes_mesmo_cenario_sem_zoom_por_minuto],
  ["punch_ins_por_min", "estimado", (v) => v.estimado.zoom.punch_ins_por_minuto],
  ["escala_punch", "estimado", (v) => v.estimado.zoom.escala_mediana_punch],
  ["planos_com_zoom_continuo", "estimado", (v) => v.estimado.zoom.planos_com_zoom_continuo],
  ["planos_com_pan", "estimado", (v) => v.estimado.zoom.planos_com_pan],
  ["flashes_por_min", "estimado", (v) => v.estimado.efeitos.flashes_por_minuto],
  ["eventos_sonoros_por_min", "estimado", (v) => v.estimado.efeitos.eventos_sonoros_subitos_por_min],
  ["legenda_y", "estimado", (v) => v.estimado.legendas.legenda?.y_centro],
  ["legenda_presenca", "estimado", (v) => v.estimado.legendas.legenda?.presenca],
  ["legenda_trocas_por_s", "estimado", (v) => v.estimado.legendas.legenda?.trocas_por_s],
  ["legenda_bloco_s", "estimado", (v) => v.estimado.legendas.legenda?.bloco_mediano_s],
  ["legenda_largura", "estimado", (v) => v.estimado.legendas.legenda?.largura_mediana],
  ["palavras_por_min", "estimado", (v) => F(v)?.palavras_por_min],
  ["cobertura_de_fala", "estimado", (v) => F(v)?.cobertura_de_fala],
  ["primeira_palavra_s", "estimado", (v) => F(v)?.primeira_palavra_s],
  ["palavras_por_frase", "estimado", (v) => F(v)?.palavras_por_frase],
  ["perguntas_por_min", "inferido", (v) => F(v)?.perguntas_por_min],
  ["gancho_palavras_ate_3s", "estimado", (v) => F(v)?.gancho.palavras_ate_3s],
  ["gancho_primeira_frase_s", "estimado", (v) => F(v)?.gancho.primeira_frase_s],
  ["promessa_retomada_no_fim", "inferido", (v) => F(v)?.narrativa.promessa_retomada_no_fim],
  ["fala_termina_antes_do_fim_s", "estimado", (v) => F(v)?.ultima_palavra_antes_do_fim_s],
  ["legenda_palavras_por_bloco", "inferido", (v) => F(v)?.legenda_palavras_por_bloco],
];
const MECHS = ["curiosidade", "contraintuitivo", "risco_custo", "especificidade", "identidade", "in_media_res", "erro", "transformacao", "pergunta", "urgencia", "autoridade", "superlativo", "apresenta_personagem"];
const openings = {};
for (const v of videos) if (F(v)) (openings[F(v).gancho.abertura_hash] ??= []).push(v.id);
const SERIES = new Set(Object.entries(openings).filter(([, ids]) => ids.length > 1).map(([h]) => h));
const FLAGS = [
  ["tem_legenda_dinamica", (v) => !!v.estimado.legendas.legenda],
  ["legenda_com_caixa", (v) => (v.estimado.legendas.legenda?.caixa_escura ?? 0) >= 0.5],
  ["legenda_com_cor_de_destaque", (v) => (v.estimado.legendas.legenda?.quadros_com_cor ?? 0) >= 0.2],
  ["titulo_fixo_na_tela", (v) => v.estimado.legendas.titulos_fixos.length > 0],
  ["tela_dividida", (v) => v.estimado.layout.linhas_horizontais.some((l) => l.y > 0.25 && l.y < 0.75 && l.presenca >= 0.3 && Math.abs(l.y - (v.estimado.legendas.legenda?.y_centro ?? -1)) > 0.07)],
  ["trechos_pb", (v) => (v.estimado.efeitos.quadros_pb ?? 0) >= 0.03],
  ["congelamento", (v) => v.estimado.efeitos.congelamentos > 0],
  ["possivel_loop_visual", (v) => v.estimado.final.possivel_loop_visual],
  ["cartela_final", (v) => !!v.estimado.final.cartela_final],
  ["tem_locucao", (v) => !!F(v)],
  ["fala_comeca_em_0_5s", (v) => F(v) ? F(v).primeira_palavra_s <= 0.5 : null],
  ["gancho_sem_mecanismo_detectado", (v) => F(v) ? F(v).gancho.mecanismos.length === 0 : null],
  ["gancho_com_saudacao_ou_enrolacao", (v) => F(v) ? F(v).gancho.antipadroes.length > 0 : null],
  ["rotulo_de_serie_repetido", (v) => F(v) ? SERIES.has(F(v).gancho.abertura_hash) : null],
  ["cta_falado_no_fim", (v) => F(v) ? F(v).narrativa.cta_no_fim : null],
  ["pergunta_ao_publico_no_fim", (v) => F(v) ? F(v).narrativa.pergunta_ao_publico_no_fim : null],
  ["possivel_loop_verbal", (v) => F(v) ? F(v).narrativa.possivel_loop_verbal : null],
  ...MECHS.map((m) => [`gancho_${m}`, (v) => (F(v) ? F(v).gancho.mecanismos.includes(m) : null)]),
];

function summarize(list) {
  const out = { n: list.length, ids: list.map((v) => v.id).sort(), metricas: {}, frequencias: {} };
  for (const [k, origem, get] of METRICS) {
    const xs = list.map(get);
    out.metricas[k] = { origem, mediana: q(xs, 0.5), p25: q(xs, 0.25), p75: q(xs, 0.75), min: q(xs, 0), max: q(xs, 1) };
  }
  for (const [k, get] of FLAGS) out.frequencias[k] = { origem: k.startsWith("gancho") || /cta|loop|pergunta|serie/.test(k) ? "inferido" : "estimado", fracao: share(list.map(get)) };
  return out;
}

const cats = [...new Set(videos.map((v) => v.categoria.valor))].sort();
const result = {
  gerado_em: new Date().toISOString().slice(0, 10),
  aviso: "Medições técnicas de Shorts já editados por terceiros. Não há dados de retenção/desempenho: nada aqui indica o que performa melhor, só como esses vídeos são editados.",
  divisao: { calibracao: split.calibracao.length, validacao: split.validacao },
  geral: summarize(calib),
  por_categoria: Object.fromEntries(cats.map((c) => [c, summarize(calib.filter((v) => v.categoria.valor === c))])),
};
writeFileSync(join(ROOT, "calibracao.json"), JSON.stringify(result, null, 2));

// ---------------------------------------------------------------- markdown report
const cell = (m) => (m.mediana === null ? "—" : m.p25 === m.p75 ? `${m.mediana}` : `${m.mediana} (${m.p25}–${m.p75})`);
const rowsFor = (keys) => {
  const head = `| Métrica | Origem | Geral (n=${result.geral.n}) | ${cats.map((c) => `${c} (n=${result.por_categoria[c].n})`).join(" | ")} |`;
  const sep = `|${"---|".repeat(3 + cats.length)}`;
  const lines = keys.map((k) => {
    const g = result.geral.metricas[k];
    return `| ${k} | ${g.origem} | ${cell(g)} | ${cats.map((c) => cell(result.por_categoria[c].metricas[k])).join(" | ")} |`;
  });
  return [head, sep, ...lines].join("\n");
};
const flagRows = (keys) => {
  const head = `| Característica (fração dos vídeos) | Geral | ${cats.join(" | ")} |`;
  const sep = `|${"---|".repeat(2 + cats.length)}`;
  return [head, sep, ...FLAGS.filter(([k]) => keys.includes(k)).map(([k]) => `| ${k} | ${result.geral.frequencias[k].fracao} | ${cats.map((c) => result.por_categoria[c].frequencias[k].fracao).join(" | ")} |`)].join("\n");
};

const md = `# Análise técnica dos 53 vídeos de referência

> Arquivo gerado por \`node tools/referencias/agregar.mjs\` (${result.gerado_em}). Não edite à mão.

${result.aviso}

- **Calibração:** ${split.calibracao.length} vídeos. **Validação (separados, não usados aqui):** ${split.validacao.join(", ")}.
- Formato das células: mediana (p25–p75) dos vídeos de calibração da categoria.
- Fala: ${videos.filter((v) => v.fala).length} de 53 vídeos transcritos${videos.filter((v) => v.fala).length < 53 ? " (os demais ficaram pendentes; veja limitações)" : ""}. Frações de fala/gancho contam só vídeos com locução.
- **Origem:**
  - **medido**: lido pelo FFmpeg/FFprobe (dados do arquivo, loudness EBU R128, silêncio absoluto, cortes \`scdet\`);
  - **estimado**: heurística do script em quadros reduzidos, aproximado (veja \`docs/motor-de-edicao/metodo-analise.md\`);
  - **inferido**: regra aplicada à transcrição (mecanismo de gancho, promessa retomada, CTA, loop) em PT/EN/ES;
  - **relatório**: a categoria de cada vídeo vem dos relatórios visuais e não foi medida.
- As categorias têm poucos vídeos (gaming, edutainment e autoridade têm 2–3). Nelas, a mediana é indicação, não regra.

## Ritmo, cortes e pausas
${rowsFor(["duracao_s", "cortes_por_min", "plano_mediano_s", "maior_plano_s", "primeiro_corte_s", "pausas_por_min", "pausa_mediana_s", "pausa_p90_s", "maior_pausa_s", "fracao_em_pausa", "cortes_em_pausa"])}

## Zoom, cena e efeitos
${rowsFor(["trocas_de_cena_por_min", "jump_cuts_por_min", "punch_ins_por_min", "escala_punch", "planos_com_zoom_continuo", "planos_com_pan", "flashes_por_min", "eventos_sonoros_por_min"])}

## Áudio
${rowsFor(["lufs_integrado", "lra_lu", "pico_real_dbtp", "abertura_vs_media_lu", "silencio_profundo_s"])}

## Legendas
${rowsFor(["legenda_y", "legenda_presenca", "legenda_trocas_por_s", "legenda_bloco_s", "legenda_largura"])}

## Fala (Whisper small local; transcrições guardadas só no computador)
${rowsFor(["palavras_por_min", "cobertura_de_fala", "primeira_palavra_s", "palavras_por_frase", "perguntas_por_min", "fala_termina_antes_do_fim_s", "legenda_palavras_por_bloco"])}

## Ganchos e narrativa
${rowsFor(["gancho_palavras_ate_3s", "gancho_primeira_frase_s", "promessa_retomada_no_fim"])}

${flagRows(FLAGS.map(([k]) => k).filter((k) => /^(tem_locucao|fala_comeca|gancho|rotulo|cta|pergunta|possivel_loop_verbal)/.test(k)))}

## Características visuais presentes
${flagRows(["tem_legenda_dinamica", "legenda_com_caixa", "legenda_com_cor_de_destaque", "titulo_fixo_na_tela", "tela_dividida", "trechos_pb", "congelamento", "possivel_loop_visual", "cartela_final"])}
`;
writeFileSync(resolve("docs/motor-de-edicao/analise-53-videos.md"), md);
console.log(`calibração: ${calib.length} vídeos, ${cats.length} categorias; validação: ${split.validacao.length}`);
