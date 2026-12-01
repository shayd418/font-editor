/** Size calculator and font ranking: the smallest letter height at which a font passes unchanged. */
import type { Glyph } from '../glyph';
import { nextFrame, type ProgressFn } from '../progress';
import { type PenSettings, HEBREW_LETTERS } from './penSettings';
import { penPass, referenceHeight } from './penPass';

export const hebrewLetters = (glyphs: readonly Glyph[]): Array<{ ch: string; glyph: Glyph }> =>
  [...HEBREW_LETTERS]
    .map((ch) => ({ ch, glyph: glyphs.find((g) => g.unicodes.includes(ch.codePointAt(0)!))! }))
    .filter((l) => l.glyph);

/** True when the pen (with the wall shadow) gets through every letter with nothing to fix. */
const allPass = async (letters: ReadonlyArray<{ glyph: Glyph }>, s: PenSettings, mmPerUnit: number): Promise<boolean> => {
  for (const l of letters) {
    if (!penPass(l.glyph, s, mmPerUnit).passes) return false;
    await nextFrame();
  }
  return true;
};

export const minimumLetterHeight = async (
  glyphs: readonly Glyph[],
  s: PenSettings,
  progress: ProgressFn,
  range: [number, number] = [3, 40],
): Promise<number | null> => {
  const letters = hebrewLetters(glyphs);
  const ref = referenceHeight(glyphs, 600);
  let [lo, hi] = range;
  progress(0, `בודק ${hi} מ״מ`);
  if (!(await allPass(letters, s, hi / ref))) return null;
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    progress((i + 1) / (steps + 1), `בודק ${mid.toFixed(1)} מ״מ`);
    if (await allPass(letters, s, mid / ref)) hi = mid;
    else lo = mid;
  }
  progress(1);
  return Math.ceil(hi * 10) / 10;
};
