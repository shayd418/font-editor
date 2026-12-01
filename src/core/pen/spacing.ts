/**
 * "Gaps and touches": material the laser leaves must not be too thin,
 * both inside a letter (between two slots) and between neighbouring letters.
 */
import { type Glyph, glyphBounds } from '../glyph';
import { isEmptyRect } from '../geometry';
import { rasterize, dilateDisk, erodeDisk, label, pixelToFont } from './raster';
import type { Vec } from '../geometry';

export interface ThinMaterial {
  readonly at: Vec;
  readonly widthMm: number;
}

/** Thin material inside one letter (white between its own slots). */
export const thinMaterialInside = (g: Pick<Glyph, 'contours'>, mmPerUnit: number, minMaterialMm: number): { spots: ThinMaterial[]; mask: Uint8Array; raster: ReturnType<typeof rasterize> } => {
  const b = glyphBounds(g);
  const pxMm = Math.max(0.015, minMaterialMm / 10);
  const raster = rasterize(g, isEmptyRect(b) ? { xMin: 0, yMin: 0, xMax: 1, yMax: 1 } : b, pxMm / mmPerUnit, Math.ceil(minMaterialMm / pxMm) + 4);
  const { w, h, data } = raster;
  const white = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) white[i] = data[i] ? 0 : 1;
  const r = minMaterialMm / pxMm / 2;
  const opened = dilateDisk(w, h, erodeDisk(w, h, white, r), r);
  const thin = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) thin[i] = white[i] && !opened[i] ? 1 : 0;
  const { labels, count } = label(w, h, thin);
  const spots: ThinMaterial[] = [];
  for (let l = 1; l <= count; l++) {
    let n = 0, sx = 0, sy = 0;
    for (let i = 0; i < w * h; i++) if (labels[i] === l) { n++; sx += i % w; sy += Math.floor(i / w); }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < w * h; i++) if (labels[i] === l) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    // The tip of a sharp inner corner is not a strip of material: ignore short wedges.
    if (Math.hypot(x1 - x0 + 1, y1 - y0 + 1) * pxMm < minMaterialMm * 2) continue;
    spots.push({ at: pixelToFont(raster, sx / n, sy / n), widthMm: Math.min(minMaterialMm, (n / Math.max(1, Math.sqrt(n))) * pxMm) });
  }
  return { spots, mask: thin, raster };
};

/** Horizontal ink extent per row band, for fast pair checks. */
interface Profile {
  readonly step: number;
  readonly yMin: number;
  readonly left: Float64Array; // min x per band (Infinity if empty)
  readonly right: Float64Array; // max x per band
}

const profileOf = (g: Pick<Glyph, 'contours'>, yMin: number, yMax: number, step: number): Profile => {
  const n = Math.ceil((yMax - yMin) / step);
  const left = new Float64Array(n).fill(Infinity), right = new Float64Array(n).fill(-Infinity);
  const b = glyphBounds(g);
  if (!isEmptyRect(b)) {
    const r = rasterize(g, { xMin: b.xMin, xMax: b.xMax, yMin, yMax }, step, 0);
    for (let j = 0; j < r.h && j < n; j++) {
      const band = n - 1 - j;
      for (let i = 0; i < r.w; i++) {
        if (!r.data[j * r.w + i]) continue;
        const x = r.x0 + (i + 0.5) * step;
        if (x < left[band]) left[band] = x - step / 2;
        if (x > right[band]) right[band] = x + step / 2;
      }
    }
  }
  return { step, yMin, left, right };
};

export interface PairIssue {
  /** Reading order: first then second (in Hebrew the first stands on the right). */
  readonly first: string;
  readonly second: string;
  readonly gapMm: number;
}

/**
 * Every letter pair as it will be cut, right to left: the second letter sits left of the first,
 * at the first one's origin minus the second's advance width (plus optional extra tracking).
 */
export const checkPairs = (
  letters: ReadonlyArray<{ ch: string; glyph: Glyph }>,
  mmPerUnit: number,
  minMaterialMm: number,
  trackingUnits = 0,
): PairIssue[] => {
  const all = letters.map((l) => glyphBounds(l.glyph)).filter((b) => !isEmptyRect(b));
  const yMin = Math.min(...all.map((b) => b.yMin)), yMax = Math.max(...all.map((b) => b.yMax));
  const step = Math.max(1, 0.05 / mmPerUnit);
  const profiles = letters.map((l) => profileOf(l.glyph, yMin, yMax, step));
  const out: PairIssue[] = [];
  letters.forEach((a, i) =>
    letters.forEach((b, j) => {
      // second letter b placed to the left: its origin at -(advance b + tracking) relative to a's origin
      const shift = b.glyph.advanceWidth + trackingUnits;
      let gap = Infinity;
      const pa = profiles[i], pb = profiles[j];
      for (let k = 0; k < pa.left.length; k++) {
        if (pa.left[k] === Infinity || pb.right[k] === -Infinity) continue;
        gap = Math.min(gap, pa.left[k] - (pb.right[k] - shift));
      }
      if (gap !== Infinity && gap * mmPerUnit < minMaterialMm) out.push({ first: a.ch, second: b.ch, gapMm: gap * mmPerUnit });
    }),
  );
  return out.sort((x, y) => x.gapMm - y.gapMm);
};
