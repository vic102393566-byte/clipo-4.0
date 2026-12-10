import type { Word } from "./types";

export type CaptionFont =
  | "anton"
  | "montserrat"
  | "archivo"
  | "luckiest"
  | "bebas"
  | "poppins"
  | "bricolage"
  | "bangers"
  | "oswald"
  | "marker"
  | "rubik"
  | "lilita"
  | "titan"
  | "russo"
  | "teko"
  | "fredoka"
  | "blackops"
  | "kanit"
  | "playfair"
  | "caveat";

export type ActiveFx = "box" | "color" | "underline" | "none" | "glow" | "outline" | "marker" | "fill" | "pill" | "gradient" | "invert";
/** rise: each word comes up gray→white, 10 px and out of a blur (Clean); build: the phrase builds left→right, each word sliding in (Dynamic) */
export type Entrance = "none" | "pop" | "slide" | "fade" | "zoom" | "word" | "typewriter" | "drop" | "rise" | "build";
export type CaptionTag = "Viral" | "Karaokê" | "Clássico" | "Divertido" | "Elegante" | "Gamer" | "Story" | "Minimal";

export type CaptionStyle = {
  id: string;
  name: string;
  tag: CaptionTag;
  font: CaptionFont;
  weight: number;
  size: number; // fraction of the frame's short side
  uppercase: boolean;
  italic?: boolean;
  spacing?: number; // letter spacing in em
  color: string;
  dim?: string; // words not spoken yet
  stroke?: { color: string; width: number }; // width as fraction of font size
  shadow?: { color: string; blur: number; y: number; x?: number };
  glow?: string; // soft colored glow around all text
  active: { kind: ActiveFx; color: string; text?: string; scale: number; color2?: string; color3?: string };
  block?: { color: string; radius: number };
  entrance: Entrance;
  bounce?: boolean;
  shake?: boolean;
  rotate?: number; // degrees
  words: number;
  keyword?: string; // color for numbers, money and strong words
  isNew?: boolean;
  /** typographic highlight: key words in another font (e.g. serif italic), larger, with a soft glow */
  keyFont?: { font: CaptionFont; italic?: boolean; weight: number; scale: number; glow?: string };
  /** at most this many highlighted words per caption block (elegant styles keep it to one) */
  maxKeys?: number;
  /** small connectives ("de", "que", "o"…) at this fraction of the size */
  smallWords?: number;
  /** key words always in the style's keyword color (no red/green tones) */
  monoKeyword?: boolean;
  /** how the big word of an emphasis is drawn: in negative (difference blend), with an echo, or alternating */
  emphasisLook?: "negative" | "echo" | "mix";
};

const BLACK_STROKE = (w: number) => ({ color: "#000000", width: w });
const HARD_SHADOW = { color: "rgba(0,0,0,.55)", blur: 0, y: 0.07 };
const SOFT_SHADOW = { color: "rgba(0,0,0,.75)", blur: 0.3, y: 0.04 };

export const CAPTION_STYLES: CaptionStyle[] = [
  // ---------------- Viral ----------------
  { id: "marca-texto", name: "Marca-texto", tag: "Viral", font: "montserrat", weight: 900, size: 0.074, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.16), shadow: HARD_SHADOW, active: { kind: "box", color: "#FFD447", text: "#120d07", scale: 1.06 }, entrance: "pop", words: 3, keyword: "#FFD447" },
  { id: "tomate", name: "Tomate", tag: "Viral", font: "anton", weight: 400, size: 0.088, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.14), active: { kind: "box", color: "#FF5B3A", text: "#170804", scale: 1.05 }, entrance: "pop", words: 3 },
  { id: "impacto", name: "Impacto", tag: "Viral", font: "anton", weight: 400, size: 0.095, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.2), shadow: HARD_SHADOW, active: { kind: "color", color: "#FFE81A", scale: 1.12 }, entrance: "pop", words: 2 },
  { id: "bomba", name: "Bomba", tag: "Viral", font: "bangers", weight: 400, size: 0.1, uppercase: true, spacing: 0.02, color: "#ffffff", stroke: BLACK_STROKE(0.22), shadow: { color: "rgba(0,0,0,.7)", blur: 0, y: 0.09 }, active: { kind: "color", color: "#FF3B30", scale: 1.2 }, entrance: "drop", bounce: true, rotate: -2, words: 2, isNew: true },
  { id: "limao", name: "Limão", tag: "Viral", font: "montserrat", weight: 900, size: 0.074, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.16), active: { kind: "box", color: "#C6F432", text: "#0d1400", scale: 1.06 }, entrance: "pop", words: 3 },
  { id: "chiclete", name: "Chiclete", tag: "Viral", font: "montserrat", weight: 900, size: 0.074, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.16), active: { kind: "box", color: "#FF7AB6", text: "#2a0516", scale: 1.06 }, entrance: "pop", words: 3 },
  { id: "menta", name: "Menta", tag: "Viral", font: "poppins", weight: 800, size: 0.072, uppercase: true, color: "#ffffff", shadow: { color: "rgba(0,0,0,.7)", blur: 0.25, y: 0.04 }, active: { kind: "glow", color: "#5FE0A8", scale: 1.08 }, entrance: "pop", words: 3 },
  { id: "fogo", name: "Fogo", tag: "Viral", font: "oswald", weight: 700, size: 0.09, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.12), shadow: HARD_SHADOW, active: { kind: "gradient", color: "#FFD447", color2: "#FF3B30", scale: 1.1 }, entrance: "slide", words: 3, isNew: true },
  { id: "sombra-dura", name: "Sombra dura", tag: "Viral", font: "archivo", weight: 400, size: 0.078, uppercase: true, color: "#ffffff", shadow: { color: "#000000", blur: 0, y: 0.1, x: 0.06 }, active: { kind: "color", color: "#FFD447", scale: 1.06 }, entrance: "pop", words: 3 },
  { id: "contorno", name: "Contorno", tag: "Viral", font: "rubik", weight: 900, size: 0.08, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.12), active: { kind: "outline", color: "#FFD447", scale: 1.08 }, entrance: "pop", words: 3, isNew: true },
  { id: "faixa-preta", name: "Faixa preta", tag: "Viral", font: "kanit", weight: 800, size: 0.07, uppercase: true, color: "#ffffff", block: { color: "rgba(0,0,0,.82)", radius: 0.18 }, active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "slide", words: 4 },
  { id: "mega", name: "Mega", tag: "Viral", font: "titan", weight: 400, size: 0.1, uppercase: true, color: "#ffffff", stroke: { color: "#E1306C", width: 0.2 }, shadow: HARD_SHADOW, active: { kind: "color", color: "#FFE81A", scale: 1.2 }, entrance: "zoom", bounce: true, words: 2 },
  { id: "empresario", name: "Empresário", tag: "Viral", font: "montserrat", weight: 900, size: 0.074, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.16), shadow: HARD_SHADOW, active: { kind: "color", color: "#22C55E", scale: 1.08 }, entrance: "pop", words: 3, keyword: "#FFD447" },
  { id: "pastilha", name: "Pastilhas", tag: "Viral", font: "lilita", weight: 400, size: 0.08, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.1), active: { kind: "pill", color: "#FF5B3A", color2: "#FFD447", color3: "#5FE0A8", text: "#120d07", scale: 1.05 }, entrance: "pop", words: 3, isNew: true },
  { id: "invertido", name: "Invertido", tag: "Viral", font: "archivo", weight: 400, size: 0.076, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.12), active: { kind: "invert", color: "#ffffff", text: "#000000", scale: 1.04 }, entrance: "pop", words: 3 },
  { id: "laranja", name: "Laranja", tag: "Viral", font: "rubik", weight: 900, size: 0.078, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.14), shadow: HARD_SHADOW, active: { kind: "color", color: "#FF8A00", scale: 1.1 }, entrance: "pop", words: 3 },

  // ---------------- Karaokê ----------------
  { id: "karaoke", name: "Karaokê", tag: "Karaokê", font: "montserrat", weight: 900, size: 0.068, uppercase: true, color: "#ffffff", dim: "rgba(255,255,255,.45)", stroke: BLACK_STROKE(0.12), active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "none", words: 5 },
  { id: "karaoke-fill", name: "Karaokê preenche", tag: "Karaokê", font: "montserrat", weight: 900, size: 0.07, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.12), active: { kind: "fill", color: "#FFD447", scale: 1 }, entrance: "none", words: 4, isNew: true },
  { id: "karaoke-rosa", name: "Karaokê rosa", tag: "Karaokê", font: "poppins", weight: 800, size: 0.068, uppercase: true, color: "#ffffff", dim: "rgba(255,255,255,.5)", stroke: BLACK_STROKE(0.1), active: { kind: "fill", color: "#FF7AB6", scale: 1 }, entrance: "none", words: 4 },
  { id: "karaoke-neon", name: "Karaokê neon", tag: "Karaokê", font: "rubik", weight: 900, size: 0.07, uppercase: true, color: "#e6fbff", dim: "rgba(230,251,255,.4)", glow: "#22D3EE", active: { kind: "fill", color: "#22D3EE", scale: 1 }, entrance: "none", words: 4 },
  { id: "karaoke-tomate", name: "Karaokê tomate", tag: "Karaokê", font: "archivo", weight: 400, size: 0.068, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.12), active: { kind: "fill", color: "#FF5B3A", scale: 1 }, entrance: "none", words: 4 },
  { id: "palavra-a-palavra", name: "Palavra a palavra", tag: "Karaokê", font: "montserrat", weight: 900, size: 0.074, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.16), shadow: HARD_SHADOW, active: { kind: "color", color: "#FFD447", scale: 1.08 }, entrance: "word", words: 4 },
  { id: "sublinhado", name: "Sublinhado", tag: "Karaokê", font: "poppins", weight: 700, size: 0.066, uppercase: false, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "underline", color: "#FFD447", scale: 1 }, entrance: "fade", words: 4 },
  { id: "duas-linhas", name: "Duas linhas", tag: "Karaokê", font: "montserrat", weight: 800, size: 0.058, uppercase: true, color: "#ffffff", dim: "rgba(255,255,255,.5)", stroke: BLACK_STROKE(0.1), active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "fade", words: 7 },

  // ---------------- Clássico ----------------
  { id: "classico", name: "Clássico", tag: "Clássico", font: "archivo", weight: 400, size: 0.056, uppercase: false, color: "#ffffff", shadow: { color: "rgba(0,0,0,.85)", blur: 0.3, y: 0.05 }, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "none", words: 6 },
  { id: "filme", name: "Legenda de filme", tag: "Clássico", font: "rubik", weight: 500, size: 0.05, uppercase: false, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "fade", words: 7 },
  { id: "tv", name: "TV", tag: "Clássico", font: "oswald", weight: 500, size: 0.056, uppercase: true, spacing: 0.02, color: "#ffffff", block: { color: "rgba(0,0,0,.6)", radius: 0.08 }, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "none", words: 6 },
  { id: "documentario", name: "Documentário", tag: "Clássico", font: "playfair", weight: 700, size: 0.058, uppercase: false, italic: true, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "fade", words: 6 },
  { id: "caixa-alta", name: "Caixa alta limpa", tag: "Clássico", font: "bebas", weight: 400, size: 0.08, uppercase: true, spacing: 0.05, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "underline", color: "#ffffff", scale: 1 }, entrance: "fade", words: 4 },
  { id: "suave", name: "Suave", tag: "Clássico", font: "fredoka", weight: 600, size: 0.064, uppercase: false, color: "#ffffff", dim: "rgba(255,255,255,.6)", shadow: SOFT_SHADOW, active: { kind: "color", color: "#ffffff", scale: 1.04 }, entrance: "fade", words: 4 },
  { id: "jornal", name: "Telejornal", tag: "Clássico", font: "kanit", weight: 700, size: 0.058, uppercase: true, color: "#111111", block: { color: "#ffffff", radius: 0.06 }, active: { kind: "color", color: "#E11D48", scale: 1 }, entrance: "slide", words: 5 },
  { id: "amarelo-cinema", name: "Amarelo cinema", tag: "Clássico", font: "archivo", weight: 400, size: 0.054, uppercase: false, color: "#FFE81A", shadow: { color: "rgba(0,0,0,.9)", blur: 0.2, y: 0.05 }, active: { kind: "none", color: "#FFE81A", scale: 1 }, entrance: "none", words: 6 },

  // ---------------- Divertido ----------------
  { id: "pop", name: "Pop", tag: "Divertido", font: "luckiest", weight: 400, size: 0.082, uppercase: true, color: "#ffffff", stroke: { color: "#111111", width: 0.22 }, shadow: { color: "rgba(0,0,0,.55)", blur: 0, y: 0.08 }, active: { kind: "color", color: "#FF7AB6", scale: 1.16 }, entrance: "pop", words: 2 },
  { id: "desenho", name: "Desenho", tag: "Divertido", font: "titan", weight: 400, size: 0.084, uppercase: true, color: "#FFD447", stroke: BLACK_STROKE(0.22), active: { kind: "color", color: "#ffffff", scale: 1.14 }, entrance: "pop", bounce: true, words: 2 },
  { id: "bolha", name: "Bolha", tag: "Divertido", font: "fredoka", weight: 700, size: 0.068, uppercase: false, color: "#1b1033", block: { color: "#ffffff", radius: 0.5 }, active: { kind: "pill", color: "#FF7AB6", color2: "#B79DFF", color3: "#5FE0A8", text: "#1b1033", scale: 1.04 }, entrance: "pop", words: 3 },
  { id: "marcador", name: "Marcador", tag: "Divertido", font: "marker", weight: 400, size: 0.078, uppercase: false, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "marker", color: "#FFD447", text: "#120d07", scale: 1.04 }, entrance: "pop", words: 3, isNew: true },
  { id: "festa", name: "Festa", tag: "Divertido", font: "lilita", weight: 400, size: 0.082, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.14), active: { kind: "pill", color: "#FF3B30", color2: "#22C55E", color3: "#3B82F6", text: "#ffffff", scale: 1.1 }, entrance: "pop", bounce: true, words: 2 },
  { id: "gibi", name: "Gibi", tag: "Divertido", font: "bangers", weight: 400, size: 0.09, uppercase: true, spacing: 0.03, color: "#ffffff", stroke: BLACK_STROKE(0.2), active: { kind: "color", color: "#FFE81A", scale: 1.12 }, entrance: "drop", shake: true, rotate: -3, words: 3 },
  { id: "cartoon", name: "Cartoon", tag: "Divertido", font: "luckiest", weight: 400, size: 0.08, uppercase: true, color: "#FFD447", stroke: { color: "#7C3AED", width: 0.2 }, active: { kind: "color", color: "#ffffff", scale: 1.14 }, entrance: "pop", bounce: true, words: 2 },
  { id: "doce", name: "Doce", tag: "Divertido", font: "fredoka", weight: 700, size: 0.068, uppercase: false, color: "#FF4F9A", block: { color: "#ffffff", radius: 0.35 }, active: { kind: "color", color: "#7C3AED", scale: 1.04 }, entrance: "pop", words: 3 },

  // ---------------- Elegante ----------------
  { id: "cinema-serif", name: "Cinema", tag: "Elegante", font: "playfair", weight: 700, size: 0.064, uppercase: false, italic: true, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "fade", words: 5, isNew: true },
  { id: "editorial", name: "Editorial", tag: "Elegante", font: "playfair", weight: 900, size: 0.064, uppercase: true, spacing: 0.04, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "fade", words: 4 },
  { id: "luxo", name: "Luxo", tag: "Elegante", font: "playfair", weight: 700, size: 0.066, uppercase: false, color: "#E7C873", shadow: { color: "rgba(0,0,0,.8)", blur: 0.3, y: 0.04 }, active: { kind: "none", color: "#E7C873", scale: 1 }, entrance: "fade", words: 4 },
  { id: "manuscrito", name: "Manuscrito", tag: "Elegante", font: "caveat", weight: 700, size: 0.09, uppercase: false, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "fade", words: 4 },
  { id: "sereno", name: "Sereno", tag: "Elegante", font: "poppins", weight: 600, size: 0.058, uppercase: false, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "underline", color: "#ffffff", scale: 1 }, entrance: "fade", words: 5 },
  { id: "ouro", name: "Ouro", tag: "Elegante", font: "bebas", weight: 400, size: 0.084, uppercase: true, spacing: 0.08, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "gradient", color: "#F9E27D", color2: "#B8860B", scale: 1 }, entrance: "fade", words: 3 },

  // ---------------- Gamer ----------------
  { id: "gamer", name: "Gamer", tag: "Gamer", font: "bebas", weight: 400, size: 0.1, uppercase: true, color: "#ffffff", stroke: BLACK_STROKE(0.14), shadow: { color: "rgba(0,0,0,.6)", blur: 0, y: 0.06 }, active: { kind: "color", color: "#C6F432", scale: 1.12 }, entrance: "pop", words: 2 },
  { id: "gamer-neon", name: "Neon", tag: "Gamer", font: "russo", weight: 400, size: 0.074, uppercase: true, color: "#ffffff", glow: "#00F0FF", active: { kind: "glow", color: "#00F0FF", scale: 1.1 }, entrance: "pop", words: 3, isNew: true },
  { id: "arcade", name: "Arcade", tag: "Gamer", font: "blackops", weight: 400, size: 0.074, uppercase: true, color: "#FFE81A", stroke: BLACK_STROKE(0.16), active: { kind: "color", color: "#FF3B30", scale: 1.1 }, entrance: "pop", shake: true, words: 3 },
  { id: "cyber", name: "Cyber", tag: "Gamer", font: "teko", weight: 600, size: 0.11, uppercase: true, color: "#67E8F9", glow: "#22D3EE", active: { kind: "color", color: "#F0ABFC", scale: 1.08 }, entrance: "slide", words: 3 },
  { id: "streamer", name: "Streamer", tag: "Gamer", font: "rubik", weight: 900, size: 0.07, uppercase: true, color: "#ffffff", block: { color: "#7C3AED", radius: 0.2 }, active: { kind: "color", color: "#A3E635", scale: 1.06 }, entrance: "pop", words: 3 },
  { id: "glitch", name: "Glitch", tag: "Gamer", font: "russo", weight: 400, size: 0.076, uppercase: true, color: "#ffffff", shadow: { color: "#FF0050", blur: 0, y: 0.02, x: -0.04 }, glow: "#00F0FF", active: { kind: "color", color: "#ffffff", scale: 1.12 }, entrance: "pop", shake: true, words: 3 },

  // ---------------- Story ----------------
  { id: "story", name: "Story", tag: "Story", font: "bricolage", weight: 800, size: 0.058, uppercase: false, color: "#111111", block: { color: "#ffffff", radius: 0.22 }, active: { kind: "underline", color: "#FF5B3A", scale: 1 }, entrance: "pop", words: 5 },
  { id: "story-preto", name: "Story escuro", tag: "Story", font: "bricolage", weight: 800, size: 0.058, uppercase: false, color: "#ffffff", block: { color: "rgba(10,8,7,.88)", radius: 0.22 }, active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "pop", words: 5 },
  { id: "story-tomate", name: "Story tomate", tag: "Story", font: "poppins", weight: 800, size: 0.058, uppercase: false, color: "#ffffff", block: { color: "#FF5B3A", radius: 0.22 }, active: { kind: "underline", color: "#ffffff", scale: 1 }, entrance: "pop", words: 5 },
  { id: "bilhete", name: "Post-it", tag: "Story", font: "caveat", weight: 700, size: 0.08, uppercase: false, color: "#1f1a00", block: { color: "#FFE97A", radius: 0.08 }, active: { kind: "underline", color: "#FF5B3A", scale: 1 }, entrance: "pop", rotate: -2, words: 4 },

  // ---------------- Minimal ----------------
  { id: "minimal", name: "Minimal", tag: "Minimal", font: "poppins", weight: 700, size: 0.05, uppercase: false, color: "#ffffff", shadow: { color: "rgba(0,0,0,.7)", blur: 0.35, y: 0.03 }, active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "fade", words: 4 },
  { id: "minimal-branco", name: "Minimal branco", tag: "Minimal", font: "poppins", weight: 600, size: 0.046, uppercase: false, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "fade", words: 6 },
  { id: "minimal-caixa", name: "Minimal caixa", tag: "Minimal", font: "kanit", weight: 600, size: 0.046, uppercase: true, spacing: 0.08, color: "#ffffff", shadow: SOFT_SHADOW, active: { kind: "color", color: "#FFD447", scale: 1 }, entrance: "fade", words: 5 },
  // Clean (docs/motor-de-edicao/clean-e-dynamic.md): calm, the message first; one key word per block in serif italic
  { id: "clean", name: "Clean elegante", tag: "Elegante", font: "montserrat", weight: 800, size: 0.062, uppercase: false, spacing: -0.03, color: "#ffffff", shadow: { color: "rgba(0,0,0,.55)", blur: 0.35, y: 0.03 }, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "rise", words: 6, keyword: "#ffffff", keyFont: { font: "playfair", italic: true, weight: 700, scale: 1.3, glow: "rgba(255,255,255,.55)" }, maxKeys: 1, smallWords: 0.78, monoKeyword: true, isNew: true },
  // Dynamic: the phrase builds left→right, one key word in orange; big words in negative or with an echo
  { id: "dynamic", name: "Dynamic", tag: "Viral", font: "montserrat", weight: 800, size: 0.064, uppercase: false, spacing: -0.02, color: "#ffffff", shadow: { color: "rgba(0,0,0,.6)", blur: 0.3, y: 0.03 }, active: { kind: "none", color: "#ffffff", scale: 1 }, entrance: "build", words: 5, keyword: "#FC7400", maxKeys: 1, monoKeyword: true, emphasisLook: "mix", isNew: true },
  { id: "minimal-rubik", name: "Minimal sólido", tag: "Minimal", font: "rubik", weight: 700, size: 0.05, uppercase: false, color: "#ffffff", stroke: BLACK_STROKE(0.08), active: { kind: "color", color: "#5FE0A8", scale: 1 }, entrance: "none", words: 5 },
];

export const CAPTION_TAGS: CaptionTag[] = ["Viral", "Karaokê", "Clássico", "Divertido", "Elegante", "Gamer", "Story", "Minimal"];

export const styleById = (id: string) => CAPTION_STYLES.find((s) => s.id === id) ?? CAPTION_STYLES[0];

export type CaptionWord = { i: number; text: string; s: number; e: number; key?: boolean; tone?: WordTone; censored?: boolean };
/** Semantic highlight: risk/loss in red, gain/money in green, everything else in the style's keyword color. */
export type WordTone = "risk" | "gain" | "key";
export type CaptionPage = { words: CaptionWord[]; s: number; e: number };

const EMOJI: [RegExp, string][] = [
  [/dinheiro|grana|r\$|reais|salário|lucro/i, "💸"],
  [/erro|errado|cuidado|pare|nunca/i, "⚠️"],
  [/segredo|ninguém/i, "🤫"],
  [/fogo|viral|explodiu|bomb/i, "🔥"],
  [/ideia|dica|truque|aprend/i, "💡"],
  [/rir|engraçad|kkk|risada/i, "😂"],
  [/amor|amo|coração/i, "❤️"],
  [/tempo|hora|rápido|minuto/i, "⏱️"],
  [/crescer|subir|aumentar|seguidores/i, "📈"],
  [/medo|assust|perig/i, "😱"],
  [/verdade|real|sério/i, "💯"],
];

export function emojiFor(text: string) {
  for (const [re, e] of EMOJI) if (re.test(text)) return e;
  return null;
}

const KEYWORD = /^(\d[\d.,%]*|r\$.*|reais|mil|milhões?|bilhões?|nunca|sempre|ninguém|todo|tudo|nada|melhor|pior|maior|menor|único|segredo|erro|grátis|dinheiro|rápido|fácil|agora|hoje|pare|evite|atenção|verdade|mentira|absurdo|incrível)$/i;

export function isKeyword(text: string) {
  return KEYWORD.test(text.replace(/[.,!?;:"“”…()]/g, "").trim());
}

const RISK = /^(imposto|impostos|d[íi]vida|d[íi]vidas|erro|erros|errado|nunca|proibido|absurdo|perigo|perigoso|preju[íi]zo|golpe|multa|cuidado|crise|fal[êe]ncia|perdeu|perder|perda|caro|pior|mentira|pare|evite)$/i;
const GAIN = /^(lucro|lucros|gr[áa]tis|ganhar|ganhei|ganho|economia|economizar|barato|desconto|isen[çc][ãa]o|isento|rico|milion[áa]rio|dinheiro|grana|r\$.*|reais|mil|milh[ãa]o|milh[õo]es|melhor|segredo|verdade)$/i;

export function toneOf(text: string): WordTone {
  const t = text.replace(/[.,!?;:"“”…()]/g, "").trim();
  return RISK.test(t) ? "risk" : GAIN.test(t) ? "gain" : "key";
}

export const TONE_COLOR: Record<Exclude<WordTone, "key">, string> = { risk: "#FF4D4D", gain: "#3DDC84" };

/** Keeps the highlight rare (≤ 30% of caption blocks) so it still means something. */
export function capHighlights(pages: CaptionPage[], share = 0.3) {
  let lit = 0;
  pages.forEach((p, i) => {
    if (!p.words.some((w) => w.key)) return;
    if (i > 0 && (lit + 1) / pages.length > share) {
      for (const w of p.words) w.key = false;
      return;
    }
    lit++;
  });
  return pages;
}

// ---------------------------------------------------------------- optional censoring
// Initial list (docs/motor-de-edicao, section 8): terms censored in the analysed videos.
// Off by default; the creator turns it on per clip.
const PROFANITY = /^(porra|caralho|car[ae]lho|fudid[oa]s?|fodid[oa]s?|foda(s|-se)?|fod(er|eu|e)|puta|puto|putas|merda|merdas|cagada|cagadas|bosta)$/i;
const VIOLENCE = /^(matar|mata|matou|matador|matadores|arma|armas|tiro|tiros|morte)$/i;

const bare = (w: string) =>
  w
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.,!?;:"“”…()]/g, "")
    .trim();

export const isProfanity = (w: string) => PROFANITY.test(bare(w));
export const isSensitive = (w: string) => isProfanity(w) || VIOLENCE.test(bare(w));

/** "porra" → "p**ra"-style mask: first and last letters stay, so the joke still reads. */
export function maskWord(w: string) {
  const m = w.match(/^([^\p{L}]*)([\p{L}-]+)([^\p{L}]*)$/u);
  if (!m) return w;
  const [, pre, core, post] = m;
  if (core.length <= 2) return `${pre}${core[0]}*${post}`;
  return `${pre}${core[0]}${"*".repeat(core.length - 2)}${core[core.length - 1]}${post}`;
}

/**
 * Lays a caption block out in at most `maxLines` lines. A word too long for the
 * line, or a block that would need a third line, makes the font smaller (down to
 * `minScale` of the style size) instead of overflowing the frame.
 * `measure(label, size)` returns the width of the label at that font size.
 */
export function layoutCaption<T extends { label: string }>(
  items: T[],
  measure: (label: string, size: number, item: T) => number,
  size: number,
  maxW: number,
  space: (size: number) => number,
  maxLines = 2,
  minScale = 0.62,
): { size: number; lines: { items: T[]; width: number }[] } {
  const wrap = (s: number) => {
    const lines: { items: T[]; width: number }[] = [];
    let line: T[] = [];
    let lw = 0;
    for (const w of items) {
      const ww = measure(w.label, s, w);
      if (line.length && lw + space(s) + ww > maxW) {
        lines.push({ items: line, width: lw });
        line = [];
        lw = 0;
      }
      lw += (line.length ? space(s) : 0) + ww;
      line.push(w);
    }
    if (line.length) lines.push({ items: line, width: lw });
    return lines;
  };
  let s = size;
  // the longest word must fit on its own line
  const widest = Math.max(0, ...items.map((w) => measure(w.label, s, w)));
  if (widest > maxW) s = Math.max(size * minScale, s * (maxW / widest));
  let lines = wrap(s);
  while (lines.length > maxLines && s > size * minScale + 0.5) {
    s = Math.max(size * minScale, s * 0.92);
    lines = wrap(s);
  }
  return { size: s, lines };
}

/** Group words into short "pages", breaking on sentence ends and pauses. */
export function paginate(words: CaptionWord[], perPage: number, maxChars = 22): CaptionPage[] {
  const pages: CaptionPage[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (cur.length) pages.push({ words: cur, s: cur[0].s, e: cur[cur.length - 1].e });
    cur = [];
  };
  for (const w of words) {
    const chars = cur.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length;
    // a pause of 0.25 s or more starts a new caption block
    if (cur.length && (cur.length >= perPage || chars > maxChars || w.s - cur[cur.length - 1].e >= 0.25)) flush();
    cur.push(w);
    if (/[.!?…]$/.test(w.text)) flush();
  }
  flush();
  return pages;
}

export function captionWords(
  all: Word[],
  from: number,
  to: number,
  edits: { wordEdits: Record<number, string>; hiddenWords: number[]; censor?: { text: boolean } },
  extraHidden?: Set<number>,
) {
  const hidden = new Set(edits.hiddenWords);
  const out: CaptionWord[] = [];
  for (let i = 0; i < all.length; i++) {
    const w = all[i];
    if (w.e < from || w.s > to) continue;
    if (hidden.has(i) || extraHidden?.has(i)) continue;
    let text = (edits.wordEdits[i] ?? w.w).trim();
    if (!text) continue;
    const censored = !!edits.censor?.text && isSensitive(text);
    if (censored) text = maskWord(text);
    const key = !censored && isKeyword(text);
    out.push({ i, text, s: w.s, e: w.e, key, tone: key ? toneOf(text) : undefined, censored });
  }
  return out;
}

/** Connectives drawn smaller by styles with `smallWords` (they carry the rhythm, not the meaning). */
const SMALL = new Set(
  "de do da dos das um uma o a os as e é na no nas nos te que lá eu vai em nem dá se me pra pro por com ao à of the a an and to in on is it de la el los las y en un una que se".split(" "),
);
export const isSmallWord = (text: string) => SMALL.has(text.toLowerCase().replace(/[.,!?;:…"“”]/g, ""));

/** Which words of a block get the typographic highlight: the first `max` key words. */
export function keyIndexes(words: { key?: boolean }[], max?: number): Set<number> {
  const out = new Set<number>();
  words.forEach((w, i) => {
    if (w.key && (max === undefined || out.size < max)) out.add(i);
  });
  return out;
}
