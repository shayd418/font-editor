/** Shared pen numbers for the open font: mm per unit and the two writing lines. */
import type { FontDocument } from '../core/fontDocument';
import { referenceHeight } from '../core/pen/penPass';
import type { PenSettings } from '../core/pen/penSettings';
import { glyphBounds } from '../core/glyph';
import { isEmptyRect } from '../core/geometry';

export interface PenContext {
  readonly mmPerUnit: number;
  readonly baseline: number;
  readonly topLine: number;
}

const cache = new WeakMap<FontDocument, number>();

export const penContext = (doc: FontDocument, pen: PenSettings): PenContext => {
  let ref = cache.get(doc);
  if (ref === undefined) {
    ref = referenceHeight(doc.glyphs, doc.info.capHeight || doc.info.ascender * 0.7);
    cache.set(doc, ref);
  }
  const he = doc.glyphs.find((g) => g.unicodes.includes(0x5d4));
  const b = he ? glyphBounds(he) : undefined;
  const topLine = b && !isEmptyRect(b) ? b.yMax : ref;
  return { mmPerUnit: pen.letterHeightMm / Math.max(1, ref), baseline: 0, topLine };
};

export const formatLength = (units: number, ctx: PenContext | null, mm: boolean): string =>
  mm && ctx ? `${(units * ctx.mmPerUnit).toFixed(2)}` : `${Math.round(units)}`;
