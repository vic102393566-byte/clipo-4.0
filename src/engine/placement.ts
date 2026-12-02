import { SAFE_ZONE } from "./calibration";

// Caption placement: the creator's position is the preference; the engine only
// moves the block when it would cover the face (mouth/eyes) or, on vertical
// frames, fall under the platform UI (top 12% / bottom 22%).

export type Band = { top: number; bottom: number }; // fractions of the output height

const GAP = 0.02;

export function placeCaption(pref: number, block: number, face: Band | null, vertical: boolean): number {
  const half = block / 2;
  const lo = vertical ? SAFE_ZONE.top + half : half;
  const hi = vertical ? SAFE_ZONE.bottom - half : 1 - half;
  const clamp = (y: number) => Math.min(hi, Math.max(lo, y));
  const y = clamp(pref);
  if (!face) return y;
  const overlaps = (c: number) => c + half > face.top && c - half < face.bottom;
  if (!overlaps(y)) return y;
  // nearest free spot below the chin or above the forehead, inside the safe zone
  const below = face.bottom + GAP + half;
  const above = face.top - GAP - half;
  const options = [below, above].filter((c) => c >= lo && c <= hi);
  if (!options.length) {
    // no free band (very close framing): keep the caption below the mouth, as low as allowed
    return hi;
  }
  return options.sort((a, b) => Math.abs(a - pref) - Math.abs(b - pref))[0];
}

/**
 * Face band on the output frame for a "fill" crop: the source face (centre y and
 * height, fractions of the source) mapped through the crop (centre cy, height chFrac).
 * Generous margins cover the forehead and the chin.
 */
export function faceBandFill(faceY: number, faceH: number, cropCy: number, chFrac: number): Band | null {
  const top0 = Math.min(1 - chFrac, Math.max(0, cropCy - chFrac / 2));
  const t = (faceY - faceH * 0.6 - top0) / chFrac;
  const b = (faceY + faceH * 0.75 - top0) / chFrac;
  if (b <= 0 || t >= 1) return null;
  return { top: Math.max(0, t), bottom: Math.min(1, b) };
}

/** Face band when the whole picture sits in a band of the frame ("blur" layout). */
export function faceBandFit(faceY: number, faceH: number, bandTop: number, bandH: number): Band {
  return { top: bandTop + (faceY - faceH * 0.6) * bandH, bottom: bandTop + (faceY + faceH * 0.75) * bandH };
}
