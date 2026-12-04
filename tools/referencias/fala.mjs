#!/usr/bin/env node
// Speech, hook and narrative features of each reference video, from the LOCAL transcripts
// (data/referencias/transcricoes/, git-ignored). Writes only derived numbers and labels to
// data/referencias/fala/<id>.json — never the transcript text.
//
//   node tools/referencias/fala.mjs
//
// Origin of every value:
//   estimado — Whisper (small, local) words and word timestamps; Whisper drops many fillers
//              and is less accurate with overlapping speakers, music and singing
//   inferido — rule-based reading of the transcript (language, hook mechanisms, payoff, loop, CTA)

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const T = resolve("data/referencias/transcricoes");
const V = resolve("data/referencias/videos");
const OUT = resolve("data/referencias/fala");
mkdirSync(OUT, { recursive: true });

const r2 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 100) / 100);
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9?!.,' ]/g, " ");

const STOP = {
  pt: "o a os as de do da dos das que e um uma para com nao no na nos nas por mais se ele ela eu voce isso esse essa ta tem foi era muito mas como ja so ai entao pra cara".split(" "),
  en: "the a an of to and is in it that you he she i this was for on are with they be at have not but what so just like my your we me do".split(" "),
  es: "el la los las de que y en un una por con no es se lo para su al del como mas pero muy yo tu esto eso este esta pues entonces".split(" "),
};
const ALLSTOP = new Set([...STOP.pt, ...STOP.en, ...STOP.es]);

function language(text) {
  const w = norm(text).split(/\s+/);
  const score = Object.fromEntries(Object.entries(STOP).map(([k, list]) => [k, w.filter((x) => list.includes(x)).length]));
  const [best, n] = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return n >= 3 ? best : null;
}

// the 11 hook mechanisms of hook-writer/references/mechanisms.md, PT/EN/ES
const MECH = {
  curiosidade: /\b(segredo|ninguem (sabe|te conta|fala)|o que (acontece|aconteceu|ninguem)|descobri|a verdade|voce nao sabia|por que|porque sera|secret|nobody (tells|knows)|what happens|the truth|why|turns out|nadie (sabe|te dice)|la verdad|por que)\b/,
  contraintuitivo: /\b(pare de|para de|nao (e|faca)|errado|mito|na verdade|esqueca|stop|wrong|myth|actually|forget|don'?t|deja de|no es|mentira)\b/,
  risco_custo: /\b(perde[ru]?|perdendo|preju[ij]zo|custa|custou|dinheiro|divida|imposto|morr\w+|risco|lose|losing|cost|money|debt|tax|die[ds]?|risk|perder|dinero|deuda|morir)\b/,
  especificidade: /(\b\d+[\d.,]*\b|\b(dois|tres|quatro|cinco|seis|sete|oito|nove|dez|cem|mil|milhao|milhoes|two|three|four|five|ten|hundred|thousand|million|dos|tres|cuatro|cinco|diez|cien|millon)\b)/,
  identidade: /\b(se voce (e|tem|ja|tiver|for|quer)|quem (e|tem|ja)|todo (mundo|brasileiro)|if you('re| are| have)|anyone who|si (eres|tienes)|quien (tenga|sea))\b/,
  in_media_res: /^(e |ai |entao |so |and |then |y |entonces |pa |cara,|mano,|mae,|"|')/,
  erro: /\b(erro|errei|nunca (faca|faz)|evite|cuidado|mistake|never|avoid|error|nunca hagas|evita)\b/,
  transformacao: /\b(antes|depois|virou|mudou|de \w+ (pra|para) \w+|before|after|went from|became|despues|paso de)\b/,
  pergunta: /(\?|^(voce|sera|como|quanto|qual|quem|o que|por que|what|why|how|who|did you|have you|que|como|cuanto|cual|quien)\b)/,
  urgencia: /\b(agora|hoje|acabou de|essa semana|2026|now|today|this week|ahora|hoy)\b/,
  // two patterns seen repeatedly in the reference videos (not in hook-writer's list)
  superlativo: /\b(o mais|a mais|os mais|as mais|maior(es)?|melhor(es)?|pior(es)?|da historia|do mundo|the (most|biggest|best|worst)|ever|el mas|la mas|mayor(es)?|de la historia|del mundo)\b/,
  apresenta_personagem: /(^|[.!?,] )(esse|essa|esses|essas|este|esta|this|these|meet) (e |foi |is |was |cara|mulher|homem|empresario|nadador|jogador|menino|menina|tiktoker|tik toker|rapaz|senhor|guy|man|woman|kid|player|hombre|chico|\w+ (foi|e|estava|desafiou|quebrou|tentou|is|was))/,
  autoridade: /\b(anos (de|como|na|no)|como (policial|medico|advogado|especialista)|eu (fui|trabalhei|era)|years (of|as)|as a (doctor|cop|lawyer)|i (was|worked)|anos de|como (medico|abogado))\b/,
};
const ANTI = {
  saudacao: /^(fala (galera|pessoal|ai)|e ai (galera|pessoal)|ola|oi (gente|pessoal)|bom dia|boa (tarde|noite)|hey (guys|everyone)|hi (guys|everyone)|hello|hola|buenos dias)\b/,
  enrolacao: /\b(neste video|nesse video|hoje (eu )?vou|vamos falar|deixa eu te contar|in (this|today'?s) video|let'?s talk|today i'?m going|en este video|hoy vamos|vamos a hablar)\b/,
  provocacao_vaga: /\b(voce nao vai acreditar|olha isso|you won'?t believe|wait for it|watch (this|till)|no vas a creer|mira esto)\b/,
};
const CTA = /\b(se inscrev\w*|inscreva|segue|siga|me segue|comenta|comente|link|parte 2|deixa (o|seu) like|curte|compartilh\w*|subscribe|follow|comment|like and|share|part 2|suscri\w*|sigueme|comenta|comparte|parte 2)\b/;
const ASK_AUDIENCE = /\b(o que voce acha|voce (tem|ja|faria|concorda|sabia)|e voce|me diz|comenta ai|what do you think|would you|do you|have you|que opinas|y tu)\b/;
const FILLER =/\b(tipo|ne|eh|hum|uhm|um|uh|like|you know|o sea|este|pues|bueno)\b/g;

function sentences(words) {
  const out = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (/[.?!]$/.test(w.w)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out.map((ws) => ({ s: ws[0].s, e: ws[ws.length - 1].e, text: ws.map((w) => w.w).join(" ") }));
}

const hashOpening = (s) => createHash("sha1").update(s.replace(/[^a-z ]/g, "").trim()).digest("hex").slice(0, 8);
const content = (text) => new Set(norm(text).split(/\s+/).filter((w) => w.length >= 4 && !ALLSTOP.has(w)));

function features(tr, video) {
  const dur = video?.medido?.duracao_s ?? tr.duracao_audio_s;
  const words = tr.palavras.filter((w) => Number.isFinite(w.s));
  const lang = language(tr.texto);
  if (words.length < 8) return { id: tr.id, fala: false, palavras: words.length, idioma: { valor: lang, origem: "inferido" }, nota: "pouca ou nenhuma fala (música ou vídeo sem locução)" };
  const sent = sentences(words);
  const speechSpan = words.reduce((s, w) => s + Math.max(0, Math.min(w.e, w.s + 1.2) - w.s), 0);
  const hookWords = words.filter((w) => w.s < 3);
  const hookText = norm(hookWords.map((w) => w.w).join(" ")).trim();
  const firstSentence = norm(sent[0]?.text ?? "").trim();
  const opening5 = norm(words.filter((w) => w.s < 5).map((w) => w.w).join(" ")).trim();
  const opening = `${firstSentence} ${hookText} ${opening5}`;
  const mechanisms = Object.entries(MECH).filter(([, re]) => re.test(opening)).map(([k]) => k);
  const anti = Object.entries(ANTI).filter(([, re]) => re.test(opening)).map(([k]) => k);
  const firstPart = words.filter((w) => w.s < Math.max(5, dur * 0.15)).map((w) => w.w).join(" ");
  const lastPart = words.filter((w) => w.s >= dur * 0.75).map((w) => w.w).join(" ");
  const a = content(firstPart);
  const b = content(lastPart);
  const shared = [...a].filter((x) => b.has(x)).length;
  const lastSentence = sent[sent.length - 1];
  const loopOverlap = (() => {
    const x = content(sent[0]?.text ?? "");
    const y = content(lastSentence?.text ?? "");
    const inter = [...x].filter((k) => y.has(k)).length;
    return x.size + y.size ? inter / Math.min(x.size || 1, y.size || 1) : 0;
  })();
  const endsOpen = lastSentence ? !/[.?!]$/.test(lastSentence.text.trim()) || lastSentence.e > dur - 0.3 : false;
  const tailText = norm(words.filter((w) => w.s >= dur * 0.8).map((w) => w.w).join(" "));
  const allText = norm(tr.texto);
  const gaps = [];
  for (let i = 1; i < words.length; i++) gaps.push(words[i].s - words[i - 1].e);
  const capChanges = video?.estimado?.legendas?.legenda?.trocas_por_s ?? null;
  const wps = words.length / dur;
  return {
    id: tr.id,
    fala: true,
    origem: "estimado (Whisper small local) + inferido (regras PT/EN/ES)",
    idioma: { valor: lang, origem: "inferido" },
    palavras: words.length,
    palavras_por_min: r2((words.length / dur) * 60),
    palavras_por_min_falando: r2((words.length / Math.max(1, speechSpan)) * 60),
    cobertura_de_fala: r2(Math.min(1, speechSpan / dur)),
    primeira_palavra_s: r2(words[0].s),
    ultima_palavra_antes_do_fim_s: r2(dur - words[words.length - 1].e),
    frases: sent.length,
    palavras_por_frase: r2(words.length / sent.length),
    perguntas_por_min: r2((sent.filter((s) => /\?$/.test(s.text.trim())).length / dur) * 60),
    numeros_por_min: r2((((allText.match(/\b\d+[\d.,]*\b/g) ?? []).length) / dur) * 60),
    vicios_por_min: r2((((allText.match(FILLER) ?? []).length) / dur) * 60),
    gancho: {
      palavras_ate_3s: hookWords.length,
      primeira_frase_palavras: sent[0] ? sent[0].text.split(/\s+/).length : 0,
      primeira_frase_s: sent[0] ? r2(sent[0].e - sent[0].s) : null,
      mecanismos: mechanisms,
      antipadroes: anti,
      abre_com_pergunta: mechanisms.includes("pergunta"),
      // first words, normalised, to find recurring series labels across videos (kept only as a
      // hash in the committed data; the words themselves stay in the local transcript)
      abertura_hash: hashOpening(hookText.split(" ").slice(0, 3).join(" ")),
    },
    narrativa: {
      promessa_retomada_no_fim: r2(a.size ? shared / a.size : 0),
      palavras_chave_do_inicio: a.size,
      possivel_loop_verbal: loopOverlap >= 0.34 || (endsOpen && /^(e|and|y|porque|because|que)\b/.test(firstSentence)),
      termina_no_meio_da_fala: endsOpen,
      cta_no_fim: CTA.test(tailText),
      cta_tipo: (tailText.match(CTA) ?? [null])[0],
      pergunta_ao_publico_no_fim: /\?\s*$/.test(lastSentence?.text ?? "") && ASK_AUDIENCE.test(norm(lastSentence?.text ?? "")),
      ultima_frase_palavras: lastSentence ? lastSentence.text.split(/\s+/).length : 0,
    },
    legenda_palavras_por_bloco: capChanges ? r2(wps / capChanges) : null,
    pausa_entre_palavras_p90_s: r2([...gaps].sort((x, y) => x - y)[Math.floor(gaps.length * 0.9)] ?? null),
  };
}

let n = 0;
for (const f of readdirSync(T).filter((x) => x.endsWith(".json"))) {
  const tr = JSON.parse(readFileSync(join(T, f), "utf8"));
  const vf = join(V, `${tr.id}.json`);
  const video = existsSync(vf) ? JSON.parse(readFileSync(vf, "utf8")) : null;
  writeFileSync(join(OUT, `${tr.id}.json`), JSON.stringify(features(tr, video), null, 2));
  n++;
}
console.log(`fala: ${n} vídeos`);
