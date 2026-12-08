// Titles, descriptions and hashtags for a post. Two sources, clearly labelled:
// the AI (free Groq tier when configured) and a free rule-based fallback that
// only uses what was actually said in the clip. Both go through the same guard:
// no virality promises and no hashtags unrelated to the content.

export type CopyPlatform = "tiktok" | "instagram" | "youtube" | "facebook";
export const COPY_PLATFORMS: CopyPlatform[] = ["youtube", "tiktok", "instagram", "facebook"];
/** ISO 639-1 of the text ("pt", "en", "es"…); the rule-based CTA exists in pt/en/es. */
export type CopyLang = string;

export type PlatformCopy = { title: string; caption: string; hashtags: string[] };
/** What the clip is about, read from its own words (never invented). */
export type Subject = { topic: string | null; entities: string[]; keywords: string[] };
export type PostCopy = {
  source: "ia" | "regras";
  provider?: string;
  language: CopyLang;
  subject: Subject;
  title: string;
  caption: string;
  hashtags: string[];
  cta: string;
  titles: string[];
  variants: Record<CopyPlatform, PlatformCopy>;
};

const STOP = new Set(
  (
    // pt
    "a o as os um uma uns umas de da do das dos em na no nas nos por pra para pelo pela com sem sob sobre entre que quem qual quais quando onde como porque porquê pois mas mais menos muito muita muitos muitas pouco pouca isso isto esse essa esses essas este esta estes estas aquele aquela aqueles aquelas ele ela eles elas eu tu você vocês voce voces nós nos vós me te se lhe lhes meu minha meus minhas seu sua seus suas nosso nossa dele dela deles delas já ja não nao sim só so também tambem então entao aí ai daí lá la aqui ali agora depois antes ainda sempre nunca tudo todo toda todos todas nada algo alguém alguem cada outro outra outros outras mesmo mesma tão tao tipo né ne tá ta tô to vai vou foi era ser estar ter tem tinha fazer faz fez pode podia posso quer queria sabe sei ver vê ficar fica gente coisa coisas cara assim bem bom boa dia vez vezes ano anos estava estão estou vamos falar falou disse dizer acho achei porra caralho logo cedo tarde quase hoje ontem amanhã amanha primeiro primeira segundo segunda demais realmente bastante enquanto apenas somente talvez certo certeza verdade olha mano velho galera pessoal " +
    // en
    "the a an and or but if then so of to in on at by for with from up down out over under is are was were be been being have has had do does did not no yes this that these those it its i you he she we they me him her us them my your his our their what which who whom when where why how all any both each few more most other some such only own same than too very can will just don should now here there about into through again once really like get got gonna going know think thing things yeah okay right well even want wanna said says " +
    // es
    "el la los las un una unos unas y o pero si de del al en con sin por para que qué como cuando donde quien muy más menos este esta estos estas ese esa eso esto aquí allí ya no sí también entonces porque pues yo tú usted ustedes nosotros ellos ellas mi mis tu tus su sus es son era fue ser estar tiene tener hacer hay"
  ).split(/\s+/),
);

/** Generic tags that say nothing about the content, or promise reach. */
const BANNED_TAGS = new Set(["viral", "virais", "viralizar", "viralizou", "fyp", "foryou", "foryoupage", "fy", "paravoce", "pravoce", "explore", "explorar", "trending", "trend", "xyzbca", "tiktokviral", "reelsviral", "viralvideo", "shortsviral", "followme", "sigam", "segueai", "seguidores", "likes", "curtidas", "shorts", "reels", "tiktok", "instagram", "youtube", "facebook", "video", "videos"]);

/** Promises the creator can't keep: never in a description. */
const FALSE_PROMISE = /\b(vai viralizar|viraliza(r|ção)? garantid|garantid[oa]s?|100% (garantido|certeza)|milh(ão|ões) de views garantid|guaranteed|go viral|will go viral|viral garantizado)\b/i;

const deaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const flat = (s: string) => deaccent(s.toLowerCase()).replace(/[^a-z0-9]/g, "");

/**
 * Names that carry a subject on their own (games, apps, brands, clubs, topics).
 * Matched case-insensitively in the clip's words; the tag is the usual spelling.
 */
const KNOWN: { name: string; tag: string; re: RegExp }[] = [
  // games
  { name: "Minecraft", tag: "minecraft", re: /\bminecraft\b/i },
  { name: "Fortnite", tag: "fortnite", re: /\bfortnite\b/i },
  { name: "Roblox", tag: "roblox", re: /\broblox\b/i },
  { name: "GTA", tag: "gta", re: /\bgta\b|grand theft auto/i },
  { name: "Free Fire", tag: "freefire", re: /\bfree ?fire\b/i },
  { name: "Valorant", tag: "valorant", re: /\bvalorant\b/i },
  { name: "League of Legends", tag: "leagueoflegends", re: /\bleague of legends\b/i },
  { name: "Counter-Strike", tag: "counterstrike", re: /\bcounter[- ]?strike\b|\bcs ?2\b|\bcsgo\b/i },
  { name: "EA FC", tag: "eafc", re: /\bea ?(sports )?fc\b/i },
  { name: "FIFA", tag: "fifa", re: /\bfifa\b/i },
  { name: "Call of Duty", tag: "callofduty", re: /\bcall of duty\b|\bwarzone\b/i },
  { name: "Pokémon", tag: "pokemon", re: /\bpok[eé]mon\b/i },
  { name: "Among Us", tag: "amongus", re: /\bamong us\b/i },
  { name: "Clash Royale", tag: "clashroyale", re: /\bclash royale\b/i },
  { name: "Brawl Stars", tag: "brawlstars", re: /\bbrawl stars\b/i },
  { name: "Genshin Impact", tag: "genshinimpact", re: /\bgenshin\b/i },
  { name: "Zelda", tag: "zelda", re: /\bzelda\b/i },
  { name: "Mario", tag: "mario", re: /\bsuper mario\b|\bmario kart\b/i },
  { name: "Elden Ring", tag: "eldenring", re: /\belden ring\b/i },
  { name: "Dota", tag: "dota2", re: /\bdota\b/i },
  { name: "Stumble Guys", tag: "stumbleguys", re: /\bstumble guys\b/i },
  { name: "The Sims", tag: "thesims", re: /\bthe sims\b/i },
  { name: "PlayStation", tag: "playstation", re: /\bplaystation\b|\bps5\b/i },
  { name: "Xbox", tag: "xbox", re: /\bxbox\b/i },
  { name: "Nintendo", tag: "nintendo", re: /\bnintendo\b/i },
  // tech and apps
  { name: "ChatGPT", tag: "chatgpt", re: /\bchat ?gpt\b/i },
  { name: "Inteligência Artificial", tag: "inteligenciaartificial", re: /\bintelig[eê]ncia artificial\b/i },
  { name: "iPhone", tag: "iphone", re: /\biphone\b/i },
  { name: "Android", tag: "android", re: /\bandroid\b/i },
  { name: "Twitch", tag: "twitch", re: /\btwitch\b/i },
  { name: "Discord", tag: "discord", re: /\bdiscord\b/i },
  // money
  { name: "Bitcoin", tag: "bitcoin", re: /\bbitcoin\b/i },
  { name: "Tesouro Direto", tag: "tesourodireto", re: /\btesouro direto\b/i },
  { name: "Tesouro Selic", tag: "tesouroselic", re: /\btesouro selic\b/i },
  { name: "MEI", tag: "mei", re: /\bMEI\b/ },
  { name: "Imposto de Renda", tag: "impostoderenda", re: /\bimposto de renda\b/i },
  { name: "Pix", tag: "pix", re: /\bpix\b/i },
  // sports
  { name: "Copa do Mundo", tag: "copadomundo", re: /\bcopa do mundo\b|\bworld cup\b/i },
  { name: "Champions League", tag: "championsleague", re: /\bchampions league\b/i },
  { name: "Libertadores", tag: "libertadores", re: /\blibertadores\b/i },
  { name: "Brasileirão", tag: "brasileirao", re: /\bbrasileir[aã]o\b/i },
  { name: "Flamengo", tag: "flamengo", re: /\bflamengo\b/i },
  { name: "Corinthians", tag: "corinthians", re: /\bcorinthians\b/i },
  { name: "Palmeiras", tag: "palmeiras", re: /\bpalmeiras\b/i },
  { name: "Vasco", tag: "vasco", re: /\bvasco\b/i },
  { name: "UFC", tag: "ufc", re: /\bufc\b/i },
  { name: "Fórmula 1", tag: "formula1", re: /\bf[óo]rmula ?1\b|\bformula one\b/i },
];

/** Category tag: true for the whole category (a podcast clip is a podcast), in the text's language. */
const CATEGORY_TAG: Record<string, Partial<Record<string, string>>> = {
  podcast: { pt: "podcast", en: "podcast", es: "podcast" },
  gaming: { pt: "games", en: "gaming", es: "videojuegos" },
  curiosidade: { pt: "curiosidades", en: "facts", es: "curiosidades" },
  react: { pt: "react", en: "reaction", es: "reaccion" },
  talkshow: { pt: "humor", en: "comedy", es: "humor" },
};

/** Words said in the clip that carry its subject (frequency × length, no stopwords). */
export function keywordsOf(text: string, n = 6): string[] {
  const counts = new Map<string, { n: number; form: string }>();
  for (const raw of text.split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 4 || /^\d+$/.test(raw)) continue;
    const key = deaccent(raw.toLowerCase());
    if (STOP.has(raw.toLowerCase()) || STOP.has(key)) continue;
    const cur = counts.get(key);
    counts.set(key, { n: (cur?.n ?? 0) + 1, form: cur?.form ?? raw.toLowerCase() });
  }
  return [...counts.values()]
    .sort((a, b) => b.n * Math.min(10, b.form.length) - a.n * Math.min(10, a.form.length))
    .slice(0, n)
    .map((x) => x.form);
}

/**
 * Names the clip mentions: the known list first, then capitalised words in the
 * middle of a sentence that come back at least twice (people, places, channels).
 */
export function entitiesOf(text: string, max = 5): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const k = flat(name);
    if (k.length < 2 || seen.has(k)) return;
    seen.add(k);
    out.push(name);
  };
  const known = KNOWN.map((k) => ({ k, n: (text.match(new RegExp(k.re.source, `${k.re.flags.replace("g", "")}g`)) ?? []).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  for (const { k } of known) add(k.name);
  const counts = new Map<string, { n: number; form: string }>();
  for (const sentence of text.split(/(?<=[.!?…])\s+|\n/)) {
    const words = sentence.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
    for (let i = 1; i < words.length; i++) {
      const w = words[i];
      if (w.length < 3 || !/^\p{Lu}[\p{Ll}\p{N}]+$/u.test(w)) continue;
      const lower = w.toLowerCase();
      if (STOP.has(lower) || STOP.has(deaccent(lower))) continue;
      const cur = counts.get(lower);
      counts.set(lower, { n: (cur?.n ?? 0) + 1, form: w });
    }
  }
  for (const v of [...counts.values()].filter((v) => v.n >= 2).sort((a, b) => b.n - a.n)) add(v.form);
  return out.slice(0, max);
}

/** Topic, names and keywords of the clip, from its title and its own words. */
export function subjectOf(title: string, text: string): Subject {
  const all = `${title}. ${text}`;
  const entities = entitiesOf(all);
  const ent = entities.map(flat);
  const keywords = keywordsOf(all, 8).filter((k) => !ent.some((e) => e.includes(flat(k)) || flat(k).includes(e)));
  return { topic: entities[0] ?? keywords[0] ?? null, entities, keywords };
}

const tagOfEntity = (name: string) => KNOWN.find((k) => k.name === name)?.tag ?? flat(name);

/** "#Dicas de Dinheiro" → "dicasdedinheiro"; drops banned and repeated tags. */
export function cleanHashtags(tags: string[], max: number): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const tag = deaccent(String(t).replace(/^#+/, ""))
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "");
    if (tag.length < 3 || tag.length > 30 || BANNED_TAGS.has(tag) || out.includes(tag)) continue;
    out.push(tag);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Keeps only tags tied to what the clip says: a name or keyword of the clip,
 * a word of its text, or a tag built on one of them ("minecraftsurvival").
 */
export function groundedTags(tags: string[], subject: Subject, text: string, extra: string[] = []): string[] {
  const corpus = flat(text);
  const roots = [...subject.entities.map(tagOfEntity), ...subject.keywords.map(flat), ...extra].filter((r) => r.length >= 4);
  return tags.filter((t) => extra.includes(t) || corpus.includes(t) || roots.some((r) => t.includes(r)));
}

/** Drops sentences that promise results, and trims to the network's limit. */
export function cleanText(s: string, max: number): string {
  return String(s ?? "")
    .split(/(?<=[.!?])\s+|\n/)
    .filter((part) => !FALSE_PROMISE.test(part))
    .join(" ")
    .replace(/[ \t]+/g, " ")
    .trim()
    .slice(0, max);
}

const CTA: Record<string, string> = {
  pt: "E você, o que acha? Conta nos comentários.",
  en: "What do you think? Tell me in the comments.",
  es: "¿Y tú qué opinas? Cuéntamelo en los comentarios.",
};

/**
 * What each network shows and accepts (hashtags go inside the text).
 * YouTube Shorts: title ≤ 100, few tags. TikTok: short text over the video.
 * Instagram: fuller caption. Facebook: short text, few tags.
 */
export const LIMITS: Record<CopyPlatform, { title: number; caption: number; tags: number; lead: number }> = {
  youtube: { title: 100, caption: 5000, tags: 3, lead: 300 },
  tiktok: { title: 90, caption: 2200, tags: 5, lead: 150 },
  instagram: { title: 90, caption: 2200, tags: 5, lead: 400 },
  facebook: { title: 90, caption: 2200, tags: 3, lead: 300 },
};

function firstSentence(text: string, max = 160) {
  const s = text.trim().split(/(?<=[.!?])\s+/)[0] ?? "";
  return s.length > max ? `${s.slice(0, max - 1).trim()}…` : s;
}

const withTags = (caption: string, tags: string[]) => (tags.length ? `${caption}\n\n${tags.map((t) => `#${t}`).join(" ")}` : caption);

/** Normalises the language to a short code ("pt-BR" → "pt"); unknown → pt. */
export const copyLang = (l: string | null | undefined): CopyLang => (l && /^[a-z]{2}/i.test(l) && l !== "auto" ? l.slice(0, 2).toLowerCase() : "pt");

/** Tags of the clip: names first, then keywords, then the category (always true for it). */
function tagsFor(subject: Subject, category: string | undefined, lang: CopyLang) {
  const cat = category ? (CATEGORY_TAG[category]?.[lang] ?? CATEGORY_TAG[category]?.en) : undefined;
  const own = cleanHashtags([...subject.entities.map(tagOfEntity), ...subject.keywords], 7);
  return { tags: cleanHashtags([...own, ...(cat ? [cat] : [])], 8), cat };
}

export type CopyInput = { title: string; text: string; language?: string | null; category?: string };

/** Free, deterministic copy built only from the clip's own words (also when there is no speech). */
export function ruleCopy(input: CopyInput): PostCopy {
  const lang = copyLang(input.language);
  const text = input.text.trim();
  const subject = subjectOf(input.title, text);
  const base = cleanText(input.title || firstSentence(text, 90), 100) || subject.topic || "";
  // the subject in the title when the title does not name it (only names said in the clip)
  const main = subject.entities[0];
  const title = main && !flat(base).includes(flat(main)) && base.length + main.length + 3 <= 100 ? `${base} | ${main}` : base;
  const { tags, cat } = tagsFor(subject, input.category, lang);
  const cta = CTA[lang] ?? "";
  const variant = (p: CopyPlatform): PlatformCopy => {
    const L = LIMITS[p];
    const lead = cleanText(firstSentence(text, L.lead), L.lead);
    const t = tags.slice(0, L.tags);
    if (cat && !t.includes(cat) && t.length === L.tags) t[t.length - 1] = cat;
    const extra = lead && flat(lead) !== flat(base) ? lead : "";
    const parts = p === "tiktok" ? [extra || title] : p === "youtube" ? [extra, cta] : [title, extra, cta];
    const body = parts.filter(Boolean).join("\n\n") || title;
    return { title: title.slice(0, L.title), caption: withTags(body, t).slice(0, L.caption), hashtags: t };
  };
  const variants = { youtube: variant("youtube"), tiktok: variant("tiktok"), instagram: variant("instagram"), facebook: variant("facebook") };
  return {
    source: "regras",
    language: lang,
    subject,
    title,
    caption: [title, cleanText(firstSentence(text), 300), cta].filter((x, i, a) => x && a.indexOf(x) === i).join("\n\n"),
    // the category tag keeps its place among the five (it is true for the whole clip)
    hashtags: cat && tags.includes(cat) ? [...tags.filter((t) => t !== cat).slice(0, 4), cat] : tags.slice(0, 5),
    cta,
    titles: [title],
    variants,
  };
}

type AiVariant = { title?: string; caption?: string; hashtags?: string[] };
export type AiCopyRaw = {
  titles?: string[];
  title?: string;
  caption?: string;
  hashtags?: string[];
  cta?: string;
  tiktok?: AiVariant;
  instagram?: AiVariant;
  youtube?: AiVariant;
  facebook?: AiVariant;
};

/** The AI answer, guarded and shaped exactly like the rule-based one; tags must be grounded in the clip. */
export function shapeAiCopy(raw: AiCopyRaw, fallback: PostCopy, provider?: string, text = ""): PostCopy {
  const grounded = (tags: string[] | undefined, max: number) => {
    const clean = cleanHashtags(tags ?? [], 10);
    const kept = groundedTags(clean, fallback.subject, `${fallback.title} ${text}`, fallback.hashtags);
    // the AI's own grounded tags first; the clip's names and keywords fill the rest
    return cleanHashtags([...kept, ...fallback.hashtags], max);
  };
  const title = cleanText(raw.title || fallback.title, 100) || fallback.title;
  const cta = cleanText(raw.cta || fallback.cta, 200) || fallback.cta;
  const hashtags = grounded(raw.hashtags, 5);
  const caption = cleanText(raw.caption || fallback.caption, 2000) || fallback.caption;
  const variant = (p: CopyPlatform, v: AiVariant | undefined): PlatformCopy => {
    const L = LIMITS[p];
    const tags = grounded(v?.hashtags?.length ? v.hashtags : raw.hashtags, L.tags);
    // hashtags written inside the text are removed: the grounded list is appended once
    const body = cleanText((v?.caption ?? "").replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, ""), L.caption - 200) || caption;
    return { title: cleanText(v?.title || title, L.title) || title.slice(0, L.title), caption: withTags(body, tags).slice(0, L.caption), hashtags: tags };
  };
  return {
    source: "ia",
    provider,
    language: fallback.language,
    subject: fallback.subject,
    title,
    caption,
    hashtags,
    cta,
    titles: (raw.titles ?? []).map((t) => cleanText(t, 70)).filter(Boolean).slice(0, 5),
    variants: {
      youtube: variant("youtube", raw.youtube),
      tiktok: variant("tiktok", raw.tiktok),
      instagram: variant("instagram", raw.instagram),
      facebook: variant("facebook", raw.facebook ?? raw.instagram),
    },
  };
}
