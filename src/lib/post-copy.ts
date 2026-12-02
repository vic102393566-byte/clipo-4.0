// Titles, descriptions and hashtags for a post. Two sources, clearly labelled:
// the AI (when a key is configured) and a free rule-based fallback that only
// uses words actually said in the clip. Both go through the same guard:
// no virality promises and no hashtags unrelated to the content.

export type CopyPlatform = "tiktok" | "instagram" | "youtube" | "facebook";
export type CopyLang = "pt" | "en" | "es";

export type PlatformCopy = { title: string; caption: string; hashtags: string[] };
export type PostCopy = {
  source: "ia" | "regras";
  provider?: string;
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
    "a o as os um uma uns umas de da do das dos em na no nas nos por pra para pelo pela com sem sob sobre entre que quem qual quais quando onde como porque porquê pois mas mais menos muito muita muitos muitas pouco pouca isso isto esse essa esses essas este esta estes estas aquele aquela aqueles aquelas ele ela eles elas eu tu você vocês voce voces nós nos vós me te se lhe lhes meu minha meus minhas seu sua seus suas nosso nossa dele dela deles delas já ja não nao sim só so também tambem então entao aí ai daí lá la aqui ali agora depois antes ainda sempre nunca tudo todo toda todos todas nada algo alguém alguem cada outro outra outros outras mesmo mesma tão tao tipo né ne tá ta tô to vai vou foi era ser estar ter tem tinha fazer faz fez pode podia posso quer queria sabe sei ver vê ficar fica gente coisa coisas cara assim bem bom boa dia vez vezes ano anos " +
    // en
    "the a an and or but if then so of to in on at by for with from up down out over under is are was were be been being have has had do does did not no yes this that these those it its i you he she we they me him her us them my your his our their what which who whom when where why how all any both each few more most other some such only own same than too very can will just don should now here there about into through again once really like get got gonna going know think thing things yeah okay " +
    // es
    "el la los las un una unos unas y o pero si de del al en con sin por para que qué como cuando donde quien muy más menos este esta estos estas ese esa eso esto aquí allí ya no sí también entonces porque pues yo tú usted ustedes nosotros ellos ellas mi mis tu tus su sus es son era fue ser estar tiene tener hacer hay"
  ).split(/\s+/),
);

/** Generic tags that say nothing about the content, or promise reach. */
const BANNED_TAGS = new Set(["viral", "virais", "viralizar", "viralizou", "fyp", "foryou", "foryoupage", "fy", "paravoce", "pravoce", "explore", "explorar", "trending", "trend", "xyzbca", "tiktokviral", "reelsviral", "viralvideo", "shortsviral", "followme", "sigam", "segueaí", "seguidores", "likes", "curtidas"]);

/** Promises the creator can't keep: never in a description. */
const FALSE_PROMISE = /\b(vai viralizar|viraliza(r|ção)? garantid|garantid[oa]s?|100% (garantido|certeza)|milh(ão|ões) de views garantid|guaranteed|go viral|will go viral|viral garantizado)\b/i;

const deaccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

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

const CTA: Record<CopyLang, string> = {
  pt: "E você, o que acha? Conta nos comentários.",
  en: "What do you think? Tell me in the comments.",
  es: "¿Y tú qué opinas? Cuéntamelo en los comentarios.",
};

/** The networks show these lengths before cutting ("...mais"). */
export const LIMITS: Record<CopyPlatform, { title: number; caption: number; tags: number }> = {
  tiktok: { title: 90, caption: 2200, tags: 5 },
  instagram: { title: 90, caption: 2200, tags: 5 },
  youtube: { title: 100, caption: 5000, tags: 3 },
  facebook: { title: 90, caption: 2200, tags: 3 },
};

function firstSentence(text: string, max = 160) {
  const s = text.trim().split(/(?<=[.!?])\s+/)[0] ?? "";
  return s.length > max ? `${s.slice(0, max - 1).trim()}…` : s;
}

const withTags = (caption: string, tags: string[]) => (tags.length ? `${caption}\n\n${tags.map((t) => `#${t}`).join(" ")}` : caption);

/** Free, deterministic copy built only from the clip's own words. */
export function ruleCopy(input: { title: string; text: string; language?: string }): PostCopy {
  const lang: CopyLang = input.language === "en" || input.language === "es" ? input.language : "pt";
  const title = cleanText(input.title || firstSentence(input.text, 90), 100);
  const keys = keywordsOf(`${input.title} ${input.text}`, 8);
  const tags = cleanHashtags(keys, 5);
  const lead = cleanText(firstSentence(input.text), 300);
  const cta = CTA[lang];
  const caption = [lead && lead !== title ? `${title}\n\n${lead}` : title, cta].filter(Boolean).join("\n\n");
  const variant = (p: CopyPlatform): PlatformCopy => {
    const L = LIMITS[p];
    const t = tags.slice(0, L.tags);
    return { title: title.slice(0, L.title), caption: withTags(caption, t).slice(0, L.caption), hashtags: t };
  };
  return {
    source: "regras",
    title,
    caption,
    hashtags: tags,
    cta,
    titles: [title],
    variants: { tiktok: variant("tiktok"), instagram: variant("instagram"), youtube: variant("youtube"), facebook: variant("facebook") },
  };
}

type AiVariant = { title?: string; caption?: string; hashtags?: string[] };
export type AiCopyRaw = { titles?: string[]; title?: string; caption?: string; hashtags?: string[]; cta?: string; tiktok?: AiVariant; instagram?: AiVariant; youtube?: AiVariant };

/** The AI answer, guarded and shaped exactly like the rule-based one. */
export function shapeAiCopy(raw: AiCopyRaw, fallback: PostCopy, provider?: string): PostCopy {
  const title = cleanText(raw.title || fallback.title, 100) || fallback.title;
  const cta = cleanText(raw.cta || fallback.cta, 200) || fallback.cta;
  const hashtags = cleanHashtags(raw.hashtags?.length ? raw.hashtags : fallback.hashtags, 5);
  const caption = cleanText(raw.caption || fallback.caption, 2000) || fallback.caption;
  const variant = (p: CopyPlatform, v: AiVariant | undefined): PlatformCopy => {
    const L = LIMITS[p];
    const tags = cleanHashtags(v?.hashtags?.length ? v.hashtags : hashtags, L.tags);
    const body = cleanText(v?.caption || caption, L.caption - 200) || caption;
    return { title: cleanText(v?.title || title, L.title) || title, caption: withTags(body, tags).slice(0, L.caption), hashtags: tags };
  };
  return {
    source: "ia",
    provider,
    title,
    caption,
    hashtags,
    cta,
    titles: (raw.titles ?? []).map((t) => cleanText(t, 70)).filter(Boolean).slice(0, 5),
    variants: { tiktok: variant("tiktok", raw.tiktok), instagram: variant("instagram", raw.instagram), youtube: variant("youtube", raw.youtube), facebook: variant("facebook", raw.instagram) },
  };
}
