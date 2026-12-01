/** Pen and stencil model, from the writing-through-a-stencil spec. All lengths in mm. */
import { type Vec, vec } from '../geometry';

export type NibShape = 'round' | 'flat';
export type HandSide = 'bottom' | 'bottom-left' | 'bottom-right';

export interface PenSettings {
  /** Height of the reference letter (ה) on paper. */
  letterHeightMm: number;
  /** Stencil sheet thickness. */
  stencilMm: number;
  nib: NibShape;
  /** Round nib: the narrowest line the pen really writes (from a test strip). Flat nib: nib width. */
  nibWidthMm: number;
  /** Flat nib only. */
  nibThicknessMm: number;
  /** Flat nib edge angle from horizontal, degrees. */
  nibAngleDeg: number;
  /** Pen tilt from the paper, degrees (90 = upright). */
  penAngleDeg: number;
  hand: HandSide;
  includeShadow: boolean;
  /** Narrowest material the laser can leave between two slots. */
  minMaterialMm: number;
}

export const DEFAULT_PEN: PenSettings = {
  letterHeightMm: 10,
  stencilMm: 0.6,
  nib: 'round',
  nibWidthMm: 0.6,
  nibThicknessMm: 0.15,
  nibAngleDeg: 80,
  penAngleDeg: 60,
  hand: 'bottom',
  includeShadow: true,
  minMaterialMm: 0.5,
};

/** Nib taper near the point, per the spec. */
const NIB_TAPER_DEG = 8;
const HAND_ROTATION_DEG = 25;
const rad = (d: number) => (d * Math.PI) / 180;

/** Width of the strip along the wall that the nib cannot reach: thickness / tan(angle − 8°). */
export const shadowMm = (s: PenSettings): number => {
  if (!s.includeShadow) return 0;
  const a = Math.max(5, s.penAngleDeg - NIB_TAPER_DEG);
  return s.stencilMm / Math.tan(rad(a));
};

/** Unit vector (font space, y up) pointing from the letter toward the writing hand. */
export const handDirection = (s: PenSettings): Vec => {
  const r = s.hand === 'bottom' ? 0 : rad(HAND_ROTATION_DEG) * (s.hand === 'bottom-left' ? -1 : 1);
  return vec(Math.sin(r), -Math.cos(r));
};

/** Nib's own width across a line measured in direction d (unit). */
export const nibWidthAcross = (s: PenSettings, d: Vec): number => {
  if (s.nib === 'round') return s.nibWidthMm;
  const e = vec(Math.cos(rad(s.nibAngleDeg)), Math.sin(rad(s.nibAngleDeg)));
  const c = Math.abs(d.x * e.x + d.y * e.y);
  return s.nibWidthMm * c + s.nibThicknessMm * Math.sqrt(Math.max(0, 1 - c * c));
};

/** Minimum slot width across direction d: nib width in that direction plus the wall shadow. */
export const requiredWidthMm = (s: PenSettings, d: Vec): number => {
  const h = handDirection(s);
  return nibWidthAcross(s, d) + shadowMm(s) * Math.abs(d.x * h.x + d.y * h.y);
};

export const splitRequirement = (s: PenSettings, d: Vec): { base: number; shadow: number } => {
  const h = handDirection(s);
  return { base: nibWidthAcross(s, d), shadow: shadowMm(s) * Math.abs(d.x * h.x + d.y * h.y) };
};

export const HEBREW_LETTERS = 'אבגדהוזחטיכךלמםנןסעפףצץקרשת';
