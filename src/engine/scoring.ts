import type { HookType } from "@/lib/social";
import { antiPatterns, ANTI_LABEL, CRITERIA_LABEL, hookCriteria, MECHANISM_LABEL, mechanisms, promiseKept, weakEnd, weakOpener, type AntiKind, type HookLang, type Mechanism } from "./hookLang";
import type { ClipScore, Range, ScoreBreakdown } from "./types";

// Absolute, explainable scoring. Every number comes from something you can
// point at in the transcript or the audio — and the best clip of a weak video
// gets a weak score. Nothing is normalised against the other clips.

type Pattern = { re: RegExp; w: number; hook?: HookType; why: string };

export const HOOK_PATTERNS: Pattern[] = [
  { re: /\?\s*$/, w: 1.3, hook: "pergunta", why: "abre com uma pergunta" },
  { re: /^(você|vc|tu) (sabia|já|sabe|tem|precisa|está|tá|quer|conhece|consegue)/i, w: 1.3, hook: "pergunta", why: "fala direto com quem assiste" },
  { re: /^(por ?que|como|quanto|qual|o que|quem|será que|cadê)\b/i, w: 0.9, hook: "pergunta", why: "desperta curiosidade" },
  { re: /ningu[eé]m (te )?(conta|fala|sabe|percebe|avisa|ensina)/i, w: 1.6, hook: "segredo", why: "promete um segredo" },
  { re: /\b(segredo|truque|macete|hack|o que (eles|ninguém) não)\b/i, w: 1.2, hook: "segredo", why: "promete um segredo" },
  { re: /\b(erro|errado|errando|erros|cuidado|armadilha|golpe)\b/i, w: 1.25, hook: "erro", why: "aponta um erro comum" },
  { re: /^(pare|para) de\b|\bnunca (mais )?(faça|faz|use|compre|diga)|\b(evite|não faça)\b/i, w: 1.45, hook: "erro", why: "quebra de padrão (ordem direta)" },
  { re: /\b(\d+|dois|duas|três|quatro|cinco|seis|sete|dez) (coisas|dicas|passos|hábitos|erros|motivos|formas|apps|sinais|regras|perguntas|segredos|jeitos|maneiras)/i, w: 1.3, hook: "lista", why: "promete uma lista" },
  { re: /\b(verdade|mentira|polêmic|odeio|discordo|ninguém tem coragem|vou falar o que|impopular)\b/i, w: 1.15, hook: "polemica", why: "tom polêmico" },
  { re: /^(quando eu|eu (era|tinha|estava|quase|perdi|ganhei|descobri)|um dia|minha história|lembro|em \d{4})/i, w: 1.0, hook: "historia", why: "começa uma história pessoal" },
  { re: /\b(mudou (minha|a minha) vida|mudou tudo|virou o jogo|explodiu|viralizou|deu certo|funcionou)\b/i, w: 1.0, why: "promete transformação" },
  { re: /\b(R\$ ?\d|mil reais|milhão|milhões|dinheiro|salário|grana|lucro|faturei|ganhei)\b/i, w: 0.75, why: "fala de dinheiro" },
  { re: /\b(melhor|pior|maior|menor|único|mais rápido|mais fácil|absurdo|insano|bizarro|incrível)\b/i, w: 0.55, why: "superlativo" },
  { re: /\b(imagina|olha só|presta atenção|escuta|atenção|repara)\b/i, w: 0.6, why: "chama atenção" },
  // mechanisms seen in the 53-video analysis and the hook-writer skill
  { re: /\b(consegue|d[áa] pra|[ée] poss[íi]vel|ser[áa] que)\b[^?]*\bou\b[^?]*\?/i, w: 1.3, hook: "pergunta", why: "pergunta que parece impossível" },
  { re: /\b\d+\s?(x|vezes)\b|\b(o dobro|o triplo|mais de \d+|\d{3,} (vezes|mil|pessoas|reais))\b/i, w: 1.1, why: "número que surpreende" },
  { re: /^(se voc[êe] (tem|tiver|[ée]|faz|já)|quem (tem|[ée]|já)|voc[êe] que)\b/i, w: 1.1, hook: "pergunta", why: "fala com quem se identifica" },
  { re: /^(a[íi],? )?(eu )?(falei|falou|disse|chegou|cheguei|olhei|peguei|veio|vieram|tava|estava|entrei|bateu)\b/i, w: 0.9, hook: "historia", why: "começa no meio da ação" },
];

/** Weight of each mechanism when the language has no hand-tuned pattern list (EN, ES) or a PT pattern misses it. */
const MECH_W: Record<Mechanism, { w: number; hook?: HookType }> = {
  curiosidade: { w: 1.4, hook: "segredo" },
  contraintuitivo: { w: 1.4, hook: "polemica" },
  risco: { w: 0.8, hook: "erro" },
  especificidade: { w: 0.9 },
  identidade: { w: 1.1, hook: "pergunta" },
  acao: { w: 0.9, hook: "historia" },
  erro: { w: 1.25, hook: "erro" },
  transformacao: { w: 1.0 },
  pergunta: { w: 1.3, hook: "pergunta" },
  urgencia: { w: 0.6 },
  autoridade: { w: 0.9 },
  superlativo: { w: 0.7 },
  personagem: { w: 1.0, hook: "historia" },
};
/** Anti-patterns cost points: the 53 reference videos had no greeting or throat-clearing at all. */
const ANTI_W: Record<AntiKind, number> = { saudacao: 2.5, enrolacao: 2, provocacao_vaga: 1, referencia_solta: 0.8 };

/** Openers that waste the first seconds ("oi gente, tudo bem?") — the reports found none in 53 videos. */
export const GREETING = /^(oi|ol[áa]|fala|e a[íi]|eai|bom dia|boa tarde|boa noite)\b[^.!?]{0,40}\b(gente|galera|pessoal|turma|fam[íi]lia|todo mundo|tudo bem|tudo certo)\b|^tudo (bem|certo)\b/i;

const VALUE_MARKERS: RegExp[] = [
  /\b(dica|faça|use|evite|aprenda|tente|comece|pare|passo|método|regra|fórmula|estratégia)\b/gi,
  /\b\d+([.,]\d+)?\b/g,
  /\b(R\$|reais|mil|milhões|por cento|%)\b/gi,
  /\b(mas|só que|porém|na verdade|o problema|o segredo)\b/gi,
  /\b(medo|amor|chorei|raiva|vergonha|orgulho|feliz|triste|absurdo|incrível|surreal)\b/gi,
  /\b(porque|por isso|então|ou seja|resultado|aprendi|descobri)\b/gi,
];

const WEAK_OPENER = /^(e|mas|então|aí|daí|tipo|né|porque|que|isso|esse|essa|aquilo|ele|ela|eles|elas|lá|também|só que|ou)\b[ ,]/i;
const DANGLING_REF = /\b(isso|esse|essa|aquele|aquela|ele|ela|lá)\b/i;
const WEAK_END = /\b(e|mas|então|porque|que|tipo|né|aí|daí|ou|com|de|para|pra|um|uma|o|a)\s*[,]?\s*$/i;
const TERMINAL = /[.!?…]["”]?$/;

const sat = (x: number, k: number) => 10 * (1 - Math.exp(-Math.max(0, x) / k));
const clamp10 = (x: number) => Math.max(0, Math.min(10, x));
const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * How strongly a sentence works as the opening of a clip. Portuguese keeps its
 * hand-tuned patterns; every language (PT, EN, ES) also gets the hook-writer
 * mechanisms and the anti-patterns. lang = null reads all three.
 */
export function hookFeatures(text: string, energyZ: number, lang: HookLang | null = null) {
  let ptRaw = 0;
  const reasons = new Set<string>();
  const votes: Partial<Record<HookType, number>> = {};
  if (lang === "pt" || lang === null) {
    for (const p of HOOK_PATTERNS) {
      if (p.re.test(text)) {
        ptRaw += p.w;
        reasons.add(p.why);
        if (p.hook) votes[p.hook] = (votes[p.hook] ?? 0) + p.w;
      }
    }
  }
  const mech = mechanisms(text, lang);
  let mechRaw = 0;
  for (const m of mech) {
    mechRaw += MECH_W[m].w;
    const h = MECH_W[m].hook;
    if (h) votes[h] = (votes[h] ?? 0) + MECH_W[m].w * 0.5;
  }
  // the two readings overlap: take the stronger, plus a little for what only one saw
  let raw = Math.max(ptRaw, mechRaw) + Math.min(ptRaw, mechRaw) * 0.25;
  if (!reasons.size || mechRaw > ptRaw) for (const m of mech.slice(0, 2)) reasons.add(MECHANISM_LABEL[m]);
  const anti = antiPatterns(text, lang);
  for (const a of anti) raw -= ANTI_W[a];
  const n = text.split(/\s+/).filter(Boolean).length;
  if (n <= 14) raw += 0.5;
  else if (n > 24) raw -= 0.5;
  // a loud voice only helps a line that stands on its own (the-clip-framework)
  const standsAlone = !weakOpener(text, lang) && !anti.includes("referencia_solta");
  if (standsAlone) raw += Math.min(2, Math.max(0, energyZ)) * 0.35;
  const hook = (Object.entries(votes).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))[0]?.[0] as HookType | undefined) ?? (/\?/.test(text) ? "pergunta" : "historia");
  return { raw, hook, reasons: [...reasons], mechanisms: mech, anti };
}

export type SpanInput = {
  firstText: string;
  lastText: string;
  fullText: string;
  start: number;
  end: number;
  wordCount: number;
  firstEnergyZ: number;
  energyStd: number;
  silences: Range[];
  ideal: number;
  min: number;
  max: number;
  /** length of the final clip (after the automatic cuts); defaults to end − start */
  finalLength?: number;
  /** spoken language of the video; null reads PT, EN and ES */
  lang?: HookLang | null;
};

export function scoreSpan(x: SpanInput): ClipScore {
  const dur = Math.max(1, x.end - x.start);
  const strengths: string[] = [];
  const weaknesses: string[] = [];

  // 1. hook — the first sentence carries the clip
  const lang = x.lang ?? null;
  const pt = lang === null || lang === "pt";
  const hf = hookFeatures(x.firstText, x.firstEnergyZ, lang);
  const hook = clamp10(sat(hf.raw, 2.1));
  if (hook >= 7) strengths.push(`gancho forte: ${hf.reasons[0] ?? "abre direto ao ponto"}`);
  else if (hook < 4) weaknesses.push("a primeira frase não prende — considere um gancho na tela");
  if (hf.anti.length) weaknesses.push(`o início ${ANTI_LABEL[hf.anti[0]]}`);
  // hook-writer rubric, 0–2 per criterion; "verdade" = the ending comes back to the promise
  const ending = x.fullText.split(/\s+/).slice(-Math.max(12, Math.round(x.wordCount / 4))).join(" ");
  const rubric = hookCriteria(x.firstText, ending, lang);

  // 2. clarity — makes sense on its own, ends on a full thought
  let clarity = 10;
  if (weakOpener(x.firstText, lang) || (pt && WEAK_OPENER.test(x.firstText))) {
    clarity -= 3;
    weaknesses.push(`começa com "${x.firstText.split(/\s+/)[0]}" — pode depender do contexto anterior`);
  } else if (hf.anti.includes("referencia_solta") || (pt && DANGLING_REF.test(x.firstText.split(/\s+/).slice(0, 4).join(" ")))) {
    clarity -= 1.5;
  }
  if (!TERMINAL.test(x.lastText.trim())) clarity -= 2;
  if (weakEnd(x.lastText.trim(), lang) || (pt && WEAK_END.test(x.lastText.trim()))) {
    clarity -= 2.5;
    weaknesses.push("termina no meio de uma ideia");
  }
  clarity = clamp10(clarity);
  if (clarity >= 9) strengths.push("faz sentido sozinho e fecha a ideia");

  // 3. value — density of useful/emotional content
  let markers = 0;
  for (const re of VALUE_MARKERS) markers += (x.fullText.match(re) ?? []).length;
  const density = markers / (dur / 30);
  const value = clamp10(sat(density, 3));
  if (value >= 7) strengths.push("denso: dica, número ou emoção a cada poucos segundos");
  else if (value < 3.5) weaknesses.push("pouco conteúdo concreto para o tamanho");

  // 4. pace — speech rate, dead air and vocal energy
  const wps = x.wordCount / dur;
  let pace = wps >= 2.3 && wps <= 3.4 ? 10 : wps < 2.3 ? 10 - (2.3 - wps) * 6 : 10 - (wps - 3.4) * 3;
  // dead air = real pauses (≥ 0.3 s); breaths and micro-pauses are normal speech
  const silent = x.silences.filter((r) => r.e - r.s >= 0.3).reduce((s, r) => s + Math.max(0, Math.min(r.e, x.end) - Math.max(r.s, x.start)), 0);
  pace -= (silent / dur) * 8; // dead air (cut automatically, but it signals hesitation)
  if (x.energyStd > 4.5) pace += 0.8; // expressive voice
  pace = clamp10(pace);
  if (pace >= 8) strengths.push("ritmo de fala bom para vídeo curto");
  else if (pace < 5) weaknesses.push("fala lenta ou com muitas pausas");

  // 5. fit — duration of the final clip close to the target for the chosen format
  const len = x.finalLength && x.finalLength > 0 ? x.finalLength : dur;
  let fit: number;
  if (len >= x.ideal * 0.75 && len <= x.ideal * 1.25) fit = 10;
  else if (len < x.min || len > x.max) fit = 2;
  else if (len < x.ideal) fit = 4 + 6 * ((len - x.min) / Math.max(1, x.ideal * 0.75 - x.min));
  else fit = 4 + 6 * ((x.max - len) / Math.max(1, x.max - x.ideal * 1.25));
  fit = clamp10(fit);

  // a promise the clip never comes back to is a warning, never a rejection (word overlap is only a floor)
  if (rubric.promise.kept === false) weaknesses.push("o fim não volta ao que o gancho promete — confira se o corte entrega");
  // the last line picks up the first one: the clip can loop back to its start
  if (promiseKept(x.firstText, x.lastText).shared >= 2) strengths.push("o final retoma o início: dá para emendar em loop");

  const breakdown: ScoreBreakdown = { hook: round1(hook), clarity: round1(clarity), value: round1(value), pace: round1(pace), fit: round1(fit) };
  const hookRubric = (Object.keys(rubric.criteria) as (keyof typeof rubric.criteria)[]).map((k) => ({ key: k, label: CRITERIA_LABEL[k], score: rubric.criteria[k] }));
  return { total: totalOf(breakdown), breakdown, source: "regras", strengths: strengths.slice(0, 3), weaknesses: weaknesses.slice(0, 3), hookRubric };
}

export const SCORE_WEIGHTS: Record<keyof ScoreBreakdown, number> = { hook: 0.34, clarity: 0.2, value: 0.2, pace: 0.14, fit: 0.12 };

export function totalOf(b: ScoreBreakdown) {
  const t = (Object.keys(SCORE_WEIGHTS) as (keyof ScoreBreakdown)[]).reduce((s, k) => s + b[k] * SCORE_WEIGHTS[k], 0);
  return Math.round(t * 10);
}

export const SCORE_LABELS: Record<keyof ScoreBreakdown, { label: string; hint: string }> = {
  hook: { label: "Gancho", hint: "força da primeira frase" },
  clarity: { label: "Clareza", hint: "entende-se sem o resto do vídeo" },
  value: { label: "Conteúdo", hint: "dicas, números, emoção" },
  pace: { label: "Ritmo", hint: "velocidade da fala e pausas" },
  fit: { label: "Duração", hint: "perto do ideal para o formato" },
};

export function scoreLevel(total: number) {
  if (total >= 75) return { label: "Alto potencial", tone: "accent" as const };
  if (total >= 60) return { label: "Bom potencial", tone: "butter" as const };
  if (total >= 45) return { label: "Médio", tone: "ink" as const };
  return { label: "Baixo", tone: "muted" as const };
}
