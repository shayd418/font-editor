/**
 * "Pen pass": simulate the pen footprint (nib + wall shadow) sliding inside the slot.
 * Ink the footprint cannot reach is classified as
 *   purple: a narrow passage (the pen can't get between two parts) or a line too thin along its length,
 *   grey:   tips, tapered tails and sharp corners. No pen writes those; info only.
 */
import { type Glyph, glyphBounds } from '../glyph';
import { isEmptyRect, type Vec } from '../geometry';
import { type PenSettings, shadowMm, handDirection } from './penSettings';
import { rasterize, rasterizeOnGrid, erodeDisk, dilateDisk, morphSegment, label, pixelToFont, type Raster } from './raster';

export interface PenIssue {
  readonly kind: 'passage' | 'thin-line' | 'tip';
  readonly severity: 'fix' | 'info';
  /** Centre in font units. */
  readonly at: Vec;
  /** Size of the unreachable area, mm. */
  readonly extentMm: number;
}

export interface PenPassResult {
  readonly raster: Raster;
  /** 0 = fine, 1 = purple (fix), 2 = grey (info) */
  readonly marks: Uint8Array;
  /** 1 where the pen actually writes. */
  readonly written: Uint8Array;
  readonly issues: PenIssue[];
  readonly passes: boolean;
  readonly mmPerUnit: number;
}

/** Pixel size: fine enough for 0.05 mm detail, bounded for speed. */
const pxMmFor = (s: PenSettings) => Math.max(0.015, Math.min(0.05, s.nibWidthMm / 12, s.letterHeightMm / 500));

export const penPass = (g: Pick<Glyph, 'contours'>, s: PenSettings, mmPerUnit: number): PenPassResult => {
  const pxMm = pxMmFor(s);
  const unitsPerPx = pxMm / mmPerUnit;
  const b = glyphBounds(g);
  const empty = isEmptyRect(b);
  const raster = rasterize(g, empty ? { xMin: 0, yMin: 0, xMax: 1, yMax: 1 } : b, unitsPerPx, 4);
  const { w, h, data: ink } = raster;
  if (empty) return { raster, marks: new Uint8Array(w * h), written: new Uint8Array(w * h), issues: [], passes: true, mmPerUnit };

  // Where can the nib centre go? The nib must fit, and the pen body, leaning toward the
  // hand, needs a clear strip of `shadow` length on the hand side (wall shadow).
  // What gets written is the nib swept over those positions (the shadow writes nothing).
  const hand = handDirection(s);
  const shadowPx = shadowMm(s) / pxMm;
  const nib: Array<(x: Uint8Array, erode: boolean) => Uint8Array> = [];
  if (s.nib === 'round') {
    const r = s.nibWidthMm / pxMm / 2;
    nib.push((x, e) => (e ? erodeDisk(w, h, x, r) : dilateDisk(w, h, x, r)));
  } else {
    const a = (s.nibAngleDeg * Math.PI) / 180;
    nib.push((x, e) => morphSegment(w, h, x, s.nibWidthMm / pxMm, Math.cos(a), -Math.sin(a), e));
    nib.push((x, e) => morphSegment(w, h, x, s.nibThicknessMm / pxMm, Math.sin(a), Math.cos(a), e));
  }
  let m = ink;
  for (const f of nib) m = f(m, true);
  if (shadowPx >= 1) m = morphSegment(w, h, m, shadowPx, hand.x, -hand.y, true, false);
  for (const f of [...nib].reverse()) m = f(m, false);
  const reached = new Uint8Array(w * h);
  const missed = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    reached[i] = ink[i] && m[i] ? 1 : 0;
    missed[i] = ink[i] && !m[i] ? 1 : 0;
  }

  // Footprint size in px, for classifying unreachable patches.
  const footPx = (s.nib === 'round' ? s.nibWidthMm : Math.max(s.nibWidthMm, s.nibThicknessMm)) / pxMm + shadowPx;
  const { labels, count } = label(w, h, missed);
  const marks = new Uint8Array(w * h);
  const issues: PenIssue[] = [];
  const info = Array.from({ length: count + 1 }, () => ({ n: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1, sx: 0, sy: 0, border: [] as number[] }));
  for (let i = 0; i < w * h; i++) {
    const l = labels[i];
    if (!l) continue;
    const x = i % w, y = (i - x) / w;
    const c = info[l];
    c.n++;
    c.sx += x;
    c.sy += y;
    if (x < c.x0) c.x0 = x;
    if (y < c.y0) c.y0 = y;
    if (x > c.x1) c.x1 = x;
    if (y > c.y1) c.y1 = y;
    for (const q of [i - 1, i + 1, i - w, i + w, i - w - 1, i - w + 1, i + w - 1, i + w + 1]) if (q >= 0 && q < w * h && reached[q]) c.border.push(q);
  }
  const borderMask = new Uint8Array(w * h);
  for (let l = 1; l <= count; l++) {
    const c = info[l];
    const extentPx = Math.hypot(c.x1 - c.x0 + 1, c.y1 - c.y0 + 1);
    // Count separate stretches where this patch touches writable ink.
    for (const q of c.border) borderMask[q] = 1;
    const stretches = countClusters(w, c.border, borderMask, Math.max(2, footPx * 0.35));
    for (const q of c.border) borderMask[q] = 0;
    // A strip along a wall touches writable ink along its whole length: info only.
    // A line the pen can't enter touches it only at its root: that line won't be written.
    const contact = new Set(c.border).size;
    let kind: PenIssue['kind'];
    if (stretches >= 2) kind = 'passage';
    else if (stretches === 1) kind = extentPx > footPx * 2.5 && contact < extentPx * 0.6 ? 'thin-line' : 'tip';
    else kind = c.n > footPx * footPx * 0.3 ? 'thin-line' : 'tip';
    const severity = kind === 'tip' ? 'info' : 'fix';
    const at = pixelToFont(raster, c.sx / c.n, c.sy / c.n);
    issues.push({ kind, severity, at, extentMm: extentPx * pxMm });
    const v = severity === 'fix' ? 1 : 2;
    for (let i = 0; i < w * h; i++) if (labels[i] === l) marks[i] = v;
  }
  return { raster, marks, written: reached, issues, passes: !issues.some((i) => i.severity === 'fix'), mmPerUnit };
};

export interface LineOffsets {
  /** Written ink bottom vs. the baseline, mm. Positive = stops above it. Undefined if nothing sits on it. */
  readonly bottomMm?: number;
  /** Written ink top vs. the top line, mm. Positive = stops below it. */
  readonly topMm?: number;
}

/**
 * Compare where the pen writes with where the letter should be, along the two lines.
 * Only columns where the letter really sits on the line count (tips that no pen writes are ignored).
 */
export const lineOffsets = (written: PenPassResult, target: Pick<Glyph, 'contours'>, baseline: number, topLine: number, nibMm: number): LineOffsets => {
  const t = rasterizeOnGrid(target, written.raster);
  const { w, h, unitsPerPx: u } = written.raster;
  const tol = Math.max(u * 1.5, 0.05 / written.mmPerUnit);
  const minRun = Math.max(2, Math.round(nibMm / written.mmPerUnit / u));
  const collect = (fromBottom: boolean, line: number) => {
    const diffs: number[] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length >= minRun) diffs.push(...run);
      run = [];
    };
    for (let x = 0; x < w; x++) {
      let jt = -1, jw = -1;
      for (let k = 0; k < h; k++) {
        const j = fromBottom ? h - 1 - k : k;
        if (jt < 0 && t.data[j * w + x]) jt = j;
        if (jw < 0 && written.written[j * w + x]) jw = j;
        if (jt >= 0 && jw >= 0) break;
      }
      const yt = jt >= 0 ? pixelToFont(written.raster, x, jt).y : NaN;
      if (jt >= 0 && Math.abs(yt - line) <= tol && jw >= 0) run.push(((fromBottom ? jt - jw : jw - jt) * u) * written.mmPerUnit);
      else flush();
    }
    flush();
    if (!diffs.length) return undefined;
    diffs.sort((a, b) => a - b);
    return diffs[Math.floor(diffs.length / 2)];
  };
  return { bottomMm: collect(true, baseline), topMm: collect(false, topLine) };
};

/** What the pen does with a letter: nib problems (purple/grey) and where the ink really lands. */
export interface PenCheck {
  /** Nib only: purple = passages / unwritten lines, grey = tips and corners. */
  readonly nib: PenPassResult;
  /** With the wall shadow: the ink on paper. */
  readonly ink: PenPassResult;
  readonly offsets: LineOffsets;
  readonly passes: boolean;
}

export const LINE_TOLERANCE_MM = 0.05;

export const checkLetter = (slot: Glyph, target: Glyph, s: PenSettings, mmPerUnit: number, baseline: number, topLine: number): PenCheck => {
  const nib = penPass(slot, { ...s, includeShadow: false }, mmPerUnit);
  const ink = s.includeShadow ? penPass(slot, s, mmPerUnit) : nib;
  const offsets = lineOffsets(ink, target, baseline, topLine, s.nibWidthMm);
  const onLine = [offsets.bottomMm, offsets.topMm].every((o) => o === undefined || Math.abs(o) <= LINE_TOLERANCE_MM);
  return { nib, ink, offsets, passes: nib.passes && onLine };
};

/** Group border pixels into clusters that are more than `gap` px apart. */
const countClusters = (w: number, pts: number[], mask: Uint8Array, gap: number): number => {
  const uniq = [...new Set(pts)];
  if (!uniq.length) return 0;
  const seen = new Set<number>();
  let clusters = 0;
  const r = Math.ceil(gap);
  for (const p of uniq) {
    if (seen.has(p)) continue;
    clusters++;
    const stack = [p];
    seen.add(p);
    while (stack.length) {
      const q = stack.pop()!;
      const qx = q % w, qy = (q - qx) / w;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (qx + dx < 0 || qx + dx >= w) continue;
          const n = (qy + dy) * w + (qx + dx);
          if (n < 0 || n >= mask.length) continue;
          if (mask[n] && !seen.has(n)) {
            seen.add(n);
            stack.push(n);
          }
        }
    }
  }
  return clusters;
};

/** Font units → mm, from the height of the reference letter ה. */
export const referenceHeight = (glyphs: readonly Glyph[], fallback: number): number => {
  const he = glyphs.find((g) => g.unicodes.includes(0x5d4));
  const b = he ? glyphBounds(he) : undefined;
  return b && !isEmptyRect(b) ? b.yMax - Math.max(0, b.yMin) : fallback;
};

export const mmPerUnitFor = (glyphs: readonly Glyph[], letterHeightMm: number, fallbackHeight: number): number =>
  letterHeightMm / Math.max(1, referenceHeight(glyphs, fallbackHeight));
