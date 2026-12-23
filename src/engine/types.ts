import type { HookType } from "@/lib/social";
import type { CaptionFont } from "./captions";

export type Word = { w: string; s: number; e: number };
export type Range = { s: number; e: number };
/** n/x0/x1: how many faces were seen and the left/right edges of the group (centring several people) */
export type FaceSample = { t: number; x: number; y: number; w: number; h: number; score: number; n?: number; x0?: number; x1?: number };
/** Detail + motion per column of the picture (16 columns, 0–255): where the content is when there is no face. */
export type SaliencySample = { t: number; cols: number[] };
/**
 * Something worth keeping in the picture at time t (normalised, centre x/y): a face (also small ones, a webcam),
 * a person or animal/character body, or a visual region (what stands out from the background and moves —
 * animation, characters without a human face). score 0–1.
 */
export type SubjectBox = { x: number; y: number; w: number; h: number; kind: "face" | "person" | "region"; score: number };
export type SubjectSample = { t: number; boxes: SubjectBox[] };

export type Format = "9:16" | "16:9" | "1:1" | "4:5";
export type ClipLength = "auto" | "short" | "medium" | "long" | "xl";
export type Layout = "fill" | "blur" | "split";
export type ZoomMode = "off" | "punch" | "emphasis" | "push" | "mix" | "cut";
export type Transition = "none" | "flash" | "zoom" | "whip" | "glitch" | "fade" | "radial";
export type SfxPack = "off" | "suave" | "viral" | "gamer";
export type FilterId = "natural" | "vibrante" | "quente" | "frio" | "cinema" | "pb" | "retro" | "drama";
export type HookStyle = "card" | "banner" | "sticker" | "neon" | "minimal" | "label" | "headline";
export type Pace = "calmo" | "dinamico" | "frenetico";

export type ClipStatus = "pending" | "approved" | "rejected" | "exported" | "scheduled" | "published";

/** 0–10 each. Absolute, never normalised against the other clips. */
export type ScoreBreakdown = { hook: number; clarity: number; value: number; pace: number; fit: number };

export type ClipScore = {
  total: number; // 0–100
  breakdown: ScoreBreakdown;
  source: "regras" | "ia";
  strengths: string[];
  weaknesses: string[];
  /** hook-writer rubric of the opening, 0–2 per criterion (rules only; absent on AI scores) */
  hookRubric?: { key: string; label: string; score: number }[];
};

export type ClipEdits = {
  format: Format;
  preset: string;
  captionStyle: string;
  /** false = rendered without captions (chosen on the create screen or in the editor); undefined = on */
  captions?: boolean;
  captionY: number; // 0..1 of frame height (center of caption block)
  /** 0..1 of frame width (center of caption block); 0.5 when absent */
  captionX?: number;
  captionScale: number;
  /** the creator's own font and colours on top of the caption style */
  captionCustom?: { font?: CaptionFont; color?: string; activeColor?: string; strokeColor?: string };
  wordsPerPage: number;
  uppercase: boolean;
  emojis: boolean;
  keywordHighlight: boolean;
  hookTitle: string;
  showHookTitle: boolean;
  hookStyle: HookStyle;
  /** on-screen hook: offset from its default spot (fractions of the frame), size and time on screen */
  hookX?: number;
  hookY?: number;
  hookScale?: number;
  hookDuration?: number;
  layout: Layout;
  background?: string; // split layout: bottom half
  reframe: "auto" | "center" | "manual";
  manualX: number; // 0..1 crop center when manual
  /** manual framing: vertical centre (0..1, default 0.46) and extra zoom (1..2) */
  manualY?: number;
  manualZoom?: number;
  /** bars, blurred fill or empty borders found in the source: cut away (auto) or kept (off) */
  borders?: "auto" | "off";
  /** sound treatment: "original" (untouched), "equilibrado" (level only, default), "voz" (rumble cut + leveler) */
  audioMode?: "original" | "equilibrado" | "voz";
  /** framing chosen per scene (face, main element, whole frame, split screen) — see engine/framing.ts */
  smartFrame?: boolean;
  zoomMode: ZoomMode; // used when the virtual camera is off
  zoomStrength: number; // 0..1
  multicam: boolean; // one camera becomes several framings, cut on the speech
  pace: Pace;
  emphasisCards: boolean; // big kinetic phrases on the strongest words
  stickers: boolean; // emojis and list numbers that pop on screen
  beatSync: boolean; // snap cuts to the music beat
  seed: number; // variation of the edit
  voice: { url: string; text: string; voiceId: string; duration: number; volume: number } | null; // AI narration of the hook
  transition: Transition;
  sfx: SfxPack;
  filter: FilterId;
  vignette: boolean;
  grain: boolean;
  removeSilence: boolean;
  minSilence: number; // seconds
  /** pause cuts never touch a word (tail/attack kept, soft words kept, short pause after "?" kept);
   *  set on new projects only, so older projects render exactly as before (engine/speech.ts) */
  speechGuard?: boolean;
  /** false = no white flashes at all (accessibility: photosensitivity); undefined keeps each style's behaviour */
  flashes?: boolean;
  progressBar: boolean;
  /** optional call to action: text, look, position (centre, fractions), size, when it shows and for how long */
  cta: {
    enabled: boolean;
    text: string;
    style: "pill" | "card" | "arrow";
    x?: number;
    y?: number;
    scale?: number;
    start?: number | null; // seconds from the clip start; null = the last ~3 s
    duration?: number | null; // null = until the end
    color?: string;
    textColor?: string;
  };
  music: { track: string | null; volume: number; duck: boolean; url?: string; label?: string; bpm?: number };
  wordEdits: Record<number, string>;
  hiddenWords: number[];
  trimStart: number; // seconds, offsets relative to clip.start/end
  trimEnd: number;
  manualCuts: Range[]; // source ranges deleted in the timeline
  splits: number[]; // source times where the user split the clip
  /** optional profanity censoring: masked caption text and/or a bleep/mute on the audio */
  /** language of the captions on screen; undefined = the spoken language */
  captionLanguage?: string;
  censor: { text: boolean; audio: "off" | "beep" | "mute" };
};

export type Clip = {
  id: string;
  start: number;
  end: number;
  title: string;
  hook: HookType;
  score: number; // = scoreInfo.total, kept for sorting
  scoreInfo?: ClipScore;
  reasons: string[];
  hookLine?: string; // on-screen hook suggested by the AI
  /** derived from review/export/publication — see engine/clipState.ts; never set it directly */
  status: ClipStatus;
  /** approve / reject, independent of export and publication */
  review?: "pending" | "approved" | "rejected";
  /** the post on the networks (null = never published or canceled) */
  publication?: import("./clipState").Publication | null;
  feedback?: "up" | "down";
  scheduledAt?: string;
  platforms?: string[];
  /** the rendered file in the member's private cloud (r2://...) or Blob URL */
  exportUrl?: string;
  /** when it was rendered (not when it was downloaded) */
  exportedAt?: string;
  /** what that render was made from (engine/renderCache.ts): the same signature reuses it */
  exportSig?: string;
  exportQuality?: "720" | "1080" | "1440" | "2160";
  edits: ClipEdits;
};

export type ProjectSettings = {
  /** spoken language ("auto" = detected by the transcriber); see engine/language.ts */
  language: string;
  /** language of captions, titles and descriptions; "" / undefined = same as the audio.
   *  When it differs from what is heard, the text is translated (free AI); the audio never changes. */
  captionLanguage?: string;
  /** audio track used when the file has several (original + dubbed); index among the file's audio tracks */
  audioTrack?: number;
  clipLength: ClipLength;
  format: Format;
  captionStyle: string;
  editPreset: string;
  faceTracking: boolean;
  removeSilence: boolean;
  removeFillers: boolean;
  removeRetakes: boolean;
  keywords: string;
  maxClips: number;
  useAI?: boolean;
  wholeVideo?: boolean;
  cloud?: boolean;
  cta?: string;
  dictionary?: string; // names and jargon the transcriber should spell right
  styleOverrides?: Partial<ClipEdits>; // learned from a reference video / brand kit
  styleNote?: string;
  /** content category (calibration of cuts, pace, captions and audio); derived from the look when absent */
  category?: string;
  /** false = clips without captions; undefined = with captions */
  captions?: boolean;
  /** "full" = complete smart edit, "cuts" = smart cuts only, no added effects (see engine/editModes.ts) */
  editMode?: string;
};

export type CloudState = { status: "uploading" | "done" | "error"; progress?: number; url?: string; error?: string };

export type Project = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  file: { name: string; size: number; type: string; duration: number; width: number; height: number; fps?: number };
  status: "processing" | "ready" | "error";
  error?: string;
  settings: ProjectSettings;
  words: Word[];
  silences: Range[];
  energy: number[]; // dB, one value per 100 ms
  faces: FaceSample[];
  fillers: number[]; // indexes of filler words
  retakes: Range[]; // ranges of repeated takes (to remove)
  sceneCuts?: number[]; // cuts already present in the source (an edited video)
  saliency?: SaliencySample[]; // where the content is, for framing without faces
  /** faces, bodies and visual regions per sample (projects made before it have only faces/saliency) */
  subjects?: SubjectSample[];
  /** the picture's real content inside the frame (black bars, blurred fill and empty borders excluded), normalised */
  contentBox?: { x: number; y: number; w: number; h: number; kind: "bars" | "blur" } | null;
  clips: Clip[];
  transcriptSource: "whisper" | "local" | "none";
  /** language actually heard in the clip (chosen or detected) — captions and post texts follow it */
  detectedLanguage?: string | null;
  /** audio tracks of the original file and the one kept in the project */
  audio?: { tracks: number; chosen: number; language: string | null };
  /** plain-language notes about the processing (language heard ≠ expected, missing audio track…) */
  notices?: string[];
  /** optional translated captions (the audio is never translated) */
  captionTranslation?: import("./translate").ProjectTranslation;
  aiProvider?: string;
  thumb?: string; // small jpeg data url
  cloud?: CloudState;
};

export const LENGTH_PRESETS: Record<ClipLength, { label: string; hint: string; min: number; max: number; ideal: number }> = {
  auto: { label: "Automático", hint: "o Clipo escolhe por trecho", min: 18, max: 75, ideal: 40 },
  short: { label: "Até 30 s", hint: "viral rápido", min: 12, max: 32, ideal: 24 },
  medium: { label: "30–60 s", hint: "padrão Reels/TikTok", min: 28, max: 62, ideal: 45 },
  long: { label: "60–90 s", hint: "monetização TikTok (>1 min)", min: 58, max: 92, ideal: 72 },
  // measured on the final clip (after pauses are cut): aims at ~2.5 min, never past the 3 min of Reels/Shorts
  xl: { label: "Até 3 min", hint: "profundo, máx. Reels/Shorts", min: 100, max: 178, ideal: 150 },
};

export const FORMAT_RATIO: Record<Format, number> = { "9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1, "4:5": 4 / 5 };
