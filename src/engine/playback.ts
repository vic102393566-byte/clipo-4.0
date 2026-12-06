import type { Timeline } from "./timing";

// Live playback of an edited clip: a <video> plays the source and the player
// jumps over every cut. Browsers land a seek on a frame boundary, a few
// milliseconds before the requested time, so a jump to the start of the next
// kept range can report a time still inside the cut. Asking again for the
// same target never got past it: the player froze at the first jump cut and
// restarted from 0 on the next Play. Every decision goes through here.

/** A seek can land up to about one frame (at 24 fps) before its target. */
export const SEEK_SLACK = 0.06;

export type Step = { kind: "show"; out: number } | { kind: "seek"; to: number } | { kind: "end" };

/** Output time for a source time, accepting a landing just before a kept range. */
export function outputAt(tl: Timeline, tSrc: number): number | null {
  const exact = tl.toOutput(tSrc);
  if (exact !== null) return exact;
  for (let i = 0; i < tl.ranges.length; i++) {
    const r = tl.ranges[i];
    if (tSrc < r.s && r.s - tSrc <= SEEK_SLACK) return tl.starts[i];
  }
  return null;
}

/** What the player does at source time `t`: show this output time, jump over a cut, or stop at the end. */
export function step(tl: Timeline, t: number): Step {
  const last = tl.ranges[tl.ranges.length - 1];
  if (t >= last.e - 1e-3) return { kind: "end" };
  const out = outputAt(tl, t);
  if (out !== null) return { kind: "show", out };
  const next = tl.nextKept(t);
  return next === null ? { kind: "end" } : { kind: "seek", to: next };
}

/**
 * Source time Play starts from: where it stopped (the next kept range when
 * paused inside a cut); from the beginning only when the clip had reached its end.
 */
export function resumeAt(tl: Timeline, t: number): number {
  const s = step(tl, t);
  if (s.kind === "end") return tl.ranges[0].s;
  if (s.kind === "seek") return s.to;
  return t;
}
