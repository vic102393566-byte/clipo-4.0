// Hook reading in Portuguese, English and Spanish.
//
// Mechanisms: the 11 of the hook-writer skill (docs/skills-referencias/hook-writer/
// references/mechanisms.md) plus two seen repeatedly in the 53 reference videos
// (superlative, introducing a character). Anti-patterns and the 0–2 criteria come
// from hook-writer/references/scoring.md. Everything is plain rules: no AI call,
// no network, works offline.

export type HookLang = "pt" | "en" | "es";

export type Mechanism =
  | "curiosidade"
  | "contraintuitivo"
  | "risco"
  | "especificidade"
  | "identidade"
  | "acao"
  | "erro"
  | "transformacao"
  | "pergunta"
  | "urgencia"
  | "autoridade"
  | "superlativo"
  | "personagem";

export const MECHANISM_LABEL: Record<Mechanism, string> = {
  curiosidade: "abre uma curiosidade",
  contraintuitivo: "contraria o senso comum",
  risco: "mostra o que está em jogo",
  especificidade: "traz um número concreto",
  identidade: "fala com quem se identifica",
  acao: "começa no meio da ação",
  erro: "aponta um erro",
  transformacao: "promete uma transformação",
  pergunta: "faz uma pergunta",
  urgencia: "é sobre algo de agora",
  autoridade: "mostra experiência de quem fala",
  superlativo: "usa um superlativo",
  personagem: "apresenta um personagem",
};

/** lower case, no accents, single spaces — every rule below works on this form */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[“”"«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const NUM_WORDS = {
  pt: "dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|doze|quinze|vinte|trinta|cem|cento|mil|milhao|milhoes|bilhao|bilhoes",
  en: "two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|hundred|thousand|million|billion",
  es: "dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|treinta|cien|mil|millon|millones",
};

const M: Record<Mechanism, Record<HookLang, RegExp>> = {
  curiosidade: {
    pt: /\b(segredo|ninguem (te )?(conta|fala|sabe|avisa|percebe)|o que (acontece|aconteceu|ninguem)|descobri|a verdade|voce nao sabia|por isso que|o motivo|o que eles nao)\b/,
    en: /\b(secret|nobody (tells|knows|talks)|no one (tells|knows)|what happens|the truth|turns out|here'?s why|the reason|what they don'?t)\b/,
    es: /\b(secreto|nadie (te )?(dice|sabe|cuenta)|lo que (pasa|paso)|la verdad|resulta que|el motivo|lo que no te)\b/,
  },
  contraintuitivo: {
    pt: /(^(pare|para) de\b|\b(na verdade|esqueca|mito|ao contrario|ninguem tem coragem|nao e (o que|bem assim)|impopular|discordo)\b)/,
    en: /(^stop\b|\b(actually|forget (about )?|myth|the opposite|unpopular opinion|you'?ve been told|isn'?t what)\b)/,
    es: /(^deja de\b|\b(en realidad|olvida|mito|al contrario|opinion impopular|no es (lo que|asi))\b)/,
  },
  risco: {
    pt: /\b(perde[rnu]?|perdendo|prejuizo|custa|custou|caro|divida|imposto|golpe|morr\w+|risco|multa|falencia)\b/,
    en: /\b(lose|losing|lost|cost|costs|expensive|debt|tax|scam|die[ds]?|risk|fine[ds]?|broke)\b/,
    es: /\b(perder|pierdes|perdio|cuesta|caro|deuda|impuesto|estafa|morir|murio|riesgo|multa)\b/,
  },
  especificidade: {
    pt: new RegExp(`(\\b\\d+[\\d.,]*\\s?(%|x|mil|reais|anos|dias|vezes|kg|km|metros)?\\b|r\\$\\s?\\d|\\b(${NUM_WORDS.pt})\\b)`),
    en: new RegExp(`(\\b\\d+[\\d.,]*\\s?(%|x|k|years|days|times|dollars)?\\b|\\$\\s?\\d|\\b(${NUM_WORDS.en})\\b)`),
    es: new RegExp(`(\\b\\d+[\\d.,]*\\s?(%|x|mil|anos|dias|veces|pesos|euros)?\\b|\\b(${NUM_WORDS.es})\\b)`),
  },
  identidade: {
    pt: /^(se voce (e|tem|tiver|ja|faz|quer|for)|quem (tem|e|ja|nunca|trabalha)|voce que|todo (brasileiro|mundo que))\b/,
    en: /^(if you('re| are| have| ever)?|anyone who|people who|for (everyone|anyone) who)\b/,
    es: /^(si (tu|eres|tienes|alguna vez)|quien (tenga|sea)|los que|para (todos )?los que)\b/,
  },
  acao: {
    pt: /^(ai,? |entao (ele|ela|eu)|eu (falei|cheguei|olhei|peguei|entrei|tava|estava)|ele (falou|chegou|virou|pegou)|ela (falou|chegou|virou)|cara,|mano,)/,
    en: /^(so (i|he|she|we) |and then |i (said|walked|looked|grabbed|was)|he (said|goes|walked)|she (said|goes|walked))/,
    es: /^(entonces (el|ella|yo)|y (el|ella|yo) |yo (dije|llegue|mire|estaba)|el (dijo|llego)|ella (dijo|llego))/,
  },
  erro: {
    pt: /\b(erro|erros|errado|errando|nunca (mais )?(faca|faz|use|compre|diga)|evite|cuidado|armadilha)\b/,
    en: /\b(mistake|mistakes|wrong way|doing it wrong|never (do|use|buy|say)|avoid|careful|trap)\b/,
    es: /\b(error|errores|equivocado|nunca (hagas|uses|compres|digas)|evita|cuidado|trampa)\b/,
  },
  transformacao: {
    pt: /\b(antes e depois|virou|mudou (minha|a minha|tudo|completamente)|de \w+ (pra|para) \w+ em|saiu do zero)\b/,
    en: /\b(before and after|went from|changed (my|everything)|turned into|from zero to)\b/,
    es: /\b(antes y despues|paso de|cambio (mi|todo)|se convirtio|de cero a)\b/,
  },
  pergunta: {
    pt: /(\?\s*$|^(voce|vc|sera que|como|quanto|qual|quem|o que|por que|porque sera|cade|ja pensou|consegue|da pra|e possivel)\b)/,
    en: /(\?\s*$|^(what|why|how|who|did you|have you|do you|would you|can you|is it|ever wonder)\b)/,
    es: /(\?\s*$|^(que|por que|como|cuanto|cual|quien|sabias|alguna vez|se puede|es posible)\b)/,
  },
  urgencia: {
    pt: /\b(agora|hoje|acabou de|essa semana|ultim[oa]s? (dias|horas)|ainda da tempo)\b/,
    en: /\b(right now|today|just (announced|happened|dropped|got)|this week|before it'?s too late)\b/,
    es: /\b(ahora mismo|hoy|acaba de|esta semana|antes de que sea tarde)\b/,
  },
  autoridade: {
    pt: /\b(\d+ anos (de|como|trabalhando|na|no)|como (policial|medico|advogado|especialista|engenheiro|professor|nutricionista|investidor)|eu (fui|trabalhei|treinei|atendi))\b/,
    en: /\b(\d+ years (of|as|in)|as a (doctor|cop|lawyer|teacher|engineer|nurse|investor)|i (spent|worked|trained|coached))\b/,
    es: /\b(\d+ anos (de|como)|como (medico|abogado|policia|profesor|ingeniero)|yo (fui|trabaje|entrene))\b/,
  },
  superlativo: {
    pt: /\b((o|a|os|as) (mais|maior(es)?|melhor(es)?|pior(es)?)|da historia|do mundo|recorde)\b/,
    en: /\b(the (most|biggest|best|worst|craziest)|ever|in history|record)\b/,
    es: /\b((el|la|los|las) (mas|mayor(es)?|mejor(es)?|peor(es)?)|de la historia|del mundo|record)\b/,
  },
  personagem: {
    pt: /(^|[.,!?] )(esse|essa|este|esta) (cara|homem|mulher|menino|menina|senhor|senhora|rapaz|jogador|empresario|nadador|\w+ (e|foi|estava|tentou|decidiu|quebrou|desafiou))\b/,
    en: /(^|[.,!?] )(this|meet this) (guy|man|woman|kid|player|ceo|\w+ (is|was|tried|decided|broke))\b/,
    es: /(^|[.,!?] )(este|esta) (tipo|hombre|mujer|chico|chica|jugador|\w+ (es|fue|intento|decidio|rompio))\b/,
  },
};

export type AntiKind = "saudacao" | "enrolacao" | "provocacao_vaga" | "referencia_solta";

export const ANTI_LABEL: Record<AntiKind, string> = {
  saudacao: "abre com saudação",
  enrolacao: "enrola antes de chegar ao assunto",
  provocacao_vaga: "provoca sem dizer o quê",
  referencia_solta: "começa com uma referência ao que veio antes",
};

const ANTI: Record<AntiKind, Record<HookLang, RegExp>> = {
  saudacao: {
    pt: /(^(oi|ola|fala|e ai|eai|bom dia|boa tarde|boa noite)\b.{0,40}\b(gente|galera|pessoal|turma|familia|todo mundo|tudo bem|tudo certo)\b|^tudo (bem|certo)\b)/,
    en: /(^(hi|hey|hello|what'?s up|good (morning|afternoon|evening))\b.{0,30}\b(guys|everyone|everybody|folks|y'?all|friends)\b|^(hi|hey|hello) there\b)/,
    es: /^(hola|buenas|buenos dias|que tal)\b.{0,40}\b(chicos|amigos|gente|a todos|todos|que tal)\b/,
  },
  enrolacao: {
    pt: /\b((neste|nesse|no) video( de hoje)?|hoje (eu )?vou (falar|mostrar|te contar)|vamos falar (sobre|de)|deixa eu (te )?(contar|explicar)|antes de (comecar|tudo)|nao esquece de (se inscrever|curtir))\b/,
    en: /\b(in (this|today'?s) video|today i'?m going to|let'?s talk about|before we (start|begin)|don'?t forget to (subscribe|like)|without further ado)\b/,
    es: /\b(en (este|el) video( de hoy)?|hoy (voy|vamos) a (hablar|mostrar)|vamos a hablar (de|sobre)|antes de empezar|no olvides (suscribirte|darle like))\b/,
  },
  provocacao_vaga: {
    pt: /\b(voce nao vai acreditar|olha so isso|olha isso|espera (ate|pra ver) o final|assiste ate o final)\b/,
    en: /\b(you won'?t believe|wait for it|wait (till|until) the end|watch (this|till the end))\b/,
    es: /\b(no vas a creer|mira esto|espera (al|hasta el) final)\b/,
  },
  referencia_solta: {
    pt: /^(isso|isto|aquilo|ele|ela|eles|elas|la|esse|essa|esses|essas)\b(?! (cara|homem|mulher|menino|menina|senhor|rapaz|e o|foi o))/,
    en: /^(it|that|this|he|she|they|those|these)\b(?! (guy|man|woman|kid|is the|is how|is why|is what))/,
    es: /^(eso|esto|ese|esa|el|ella|ellos|ellas)\b(?! (tipo|hombre|mujer|chico|es el))/,
  },
};

/** "pt-BR", "Portuguese", null… → the rule set to use (other languages fall back to all three). */
export function hookLang(code: string | null | undefined): HookLang | null {
  const c = String(code ?? "").toLowerCase().slice(0, 2);
  return c === "pt" || c === "en" || c === "es" ? c : null;
}

const langs = (lang: HookLang | null): HookLang[] => (lang ? [lang] : ["pt", "en", "es"]);

export function mechanisms(text: string, lang: HookLang | null): Mechanism[] {
  const t = norm(text);
  return (Object.keys(M) as Mechanism[]).filter((k) => langs(lang).some((l) => M[k][l].test(t)));
}

export function antiPatterns(text: string, lang: HookLang | null): AntiKind[] {
  const t = norm(text);
  const found = (Object.keys(ANTI) as AntiKind[]).filter((k) => langs(lang).some((l) => ANTI[k][l].test(t)));
  // "esse cara…", "this guy…" introduce a character: not a loose reference
  return mechanisms(text, lang).includes("personagem") ? found.filter((k) => k !== "referencia_solta") : found;
}

export const isGreeting = (text: string, lang: HookLang | null) => antiPatterns(text, lang).includes("saudacao");

/** a sentence that leans on the previous one (starts with "e", "but", "pero"…) */
const WEAK_OPENER: Record<HookLang, RegExp> = {
  pt: /^(e|mas|entao|ai|dai|tipo|ne|porque|que|tambem|so que|ou)\b[ ,]/,
  en: /^(and|but|so|because|also|or|like|anyway)\b[ ,]/,
  es: /^(y|pero|entonces|porque|que|tambien|o sea|o)\b[ ,]/,
};
/** an ending cut in the middle of a thought */
const WEAK_END: Record<HookLang, RegExp> = {
  pt: /\b(e|mas|entao|porque|que|tipo|ne|ai|dai|ou|com|de|para|pra|um|uma|o|a)\s*,?\s*$/,
  en: /\b(and|but|so|because|that|like|or|with|of|to|for|a|an|the)\s*,?\s*$/,
  es: /\b(y|pero|entonces|porque|que|o|con|de|para|un|una|el|la)\s*,?\s*$/,
};
export const weakOpener = (text: string, lang: HookLang | null) => langs(lang).some((l) => WEAK_OPENER[l].test(norm(text)));
export const weakEnd = (text: string, lang: HookLang | null) => langs(lang).some((l) => WEAK_END[l].test(norm(text)));

const STOP = new Set(
  (
    "o a os as um uma de do da dos das que e em no na nos nas por para pra com nao se ele ela eu voce isso esse essa este esta ta tem foi era muito mas como ja so ai entao cara gente ate quando onde porque mais menos ser estar ter fazer vai vou sao seu sua meu minha " +
    "the a an of to and is in it that you he she i this was for on are with they be at have not but what so just like my your we me do does did can will would there their about from them then than when where who why how all " +
    "el la los las un una de del que y en por con no es se lo para su al como mas pero muy yo tu esto eso este esta ese esa son fue ser hay tiene"
  ).split(" "),
);

/** content words (≥ 4 letters, no stop words), crudely stemmed so "investir/investimento" meet */
export function keywords(text: string): Set<string> {
  return new Set(
    norm(text)
      .replace(/[^a-z0-9 ]/g, " ")
      .split(" ")
      .filter((w) => w.length >= 4 && !STOP.has(w))
      .map((w) => w.slice(0, 6)),
  );
}

/**
 * Does the end of the clip come back to what the hook promised? Word overlap is a
 * floor (a payoff can use other words), so a miss is a warning, never a rejection.
 */
export function promiseKept(hook: string, ending: string): { kept: boolean | null; shared: number } {
  const a = keywords(hook);
  if (a.size < 2) return { kept: null, shared: 0 };
  const b = keywords(ending);
  const shared = [...a].filter((k) => b.has(k)).length;
  return { kept: shared > 0, shared };
}

export type HookCriteria = { lacuna: number; especificidade: number; verdade: number; encaixe: number; direto: number; pull: number };

export const CRITERIA_LABEL: Record<keyof HookCriteria, string> = {
  lacuna: "abre uma lacuna",
  especificidade: "é específico",
  verdade: "o corte entrega o prometido",
  encaixe: "cabe nos primeiros segundos",
  direto: "vai direto ao assunto",
  pull: "dá vontade de ver o resto",
};

/** The hook-writer rubric, 0–2 per criterion, read from the clip's first sentence and its ending. */
export function hookCriteria(first: string, ending: string, lang: HookLang | null) {
  const mech = mechanisms(first, lang);
  const anti = antiPatterns(first, lang);
  const n = norm(first).split(" ").filter(Boolean).length;
  const gap = mech.some((m) => ["curiosidade", "pergunta", "contraintuitivo", "personagem", "acao"].includes(m));
  const promise = promiseKept(first, ending);
  const criteria: HookCriteria = {
    lacuna: gap ? 2 : mech.some((m) => ["superlativo", "risco", "erro", "transformacao"].includes(m)) ? 1 : 0,
    especificidade: mech.includes("especificidade") || mech.includes("autoridade") ? 2 : /\b[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{2,}/.test(first.split(/\s+/).slice(1).join(" ")) ? 1 : 0,
    verdade: promise.kept === null ? 1 : promise.kept ? 2 : 0,
    encaixe: n <= 14 ? 2 : n <= 24 ? 1 : 0,
    direto: anti.length ? 0 : 2,
    pull: mech.length >= 2 || (gap && !/[.!]\s*$/.test(first.trim())) ? 2 : mech.length ? 1 : 0,
  };
  return { criteria, mechanisms: mech, anti, promise };
}
