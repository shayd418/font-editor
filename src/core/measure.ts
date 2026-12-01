/** Dimensions shown on the canvas: length of every segment, and thickness/gap between parallel edges. */
import { type Vec, vec, add, scale } from './geometry';
import { type Glyph, type SegmentRef, allSegments, segmentKey } from './glyph';
import { OutlineIndex, segmentLength, segmentPointAt, segmentTangentAt, type Chord } from './outline';

export interface SegmentLength {
  readonly ref: SegmentRef;
  readonly length: number;
  readonly mid: Vec;
  /** Unit normal pointing out of the ink, for label placement. */
  readonly outward: Vec;
}

export interface Dimensions {
  readonly lengths: SegmentLength[];
  readonly spans: Chord[];
}

const PARALLEL_COS = Math.cos((25 * Math.PI) / 180);

export const measureGlyph = (g: Pick<Glyph, 'contours'>, maxGap: number, ix = new OutlineIndex(g)): Dimensions => {
  const lengths: SegmentLength[] = [];
  const spans: Chord[] = [];
  const seen = new Set<string>();
  const all = allSegments(g);
  const allSegs = new Map(all.map(({ ref, seg }) => [segmentKey(ref), seg]));
  for (const { ref, seg } of all) {
    const length = segmentLength(seg);
    if (length < 1) continue;
    const mid = segmentPointAt(seg, 0.5);
    const t = segmentTangentAt(seg, 0.5);
    let n = vec(-t.y, t.x);
    if (ix.filled(add(mid, scale(n, 0.5)))) n = scale(n, -1); // n now points out of the ink
    lengths.push({ ref, length, mid, outward: n });

    for (const [dir, kind, limit] of [
      [scale(n, -1), 'stroke', Infinity],
      [n, 'gap', maxGap],
    ] as const) {
      const hit = ix.nextBoundary(add(mid, scale(dir, 0.3)), dir, limit);
      if (!hit || hit.edge.ref.contour === undefined) continue;
      const other = hit.edge;
      const od = vec(other.b.x - other.a.x, other.b.y - other.a.y);
      const ol = Math.hypot(od.x, od.y) || 1;
      if (Math.abs((od.x * t.x + od.y * t.y) / ol) < PARALLEL_COS) continue; // only parallel edges
      const key = [segmentKey(ref), segmentKey(other.ref), kind].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const len = hit.dist + 0.3;
      // Across a short end edge the "thickness" is really the stroke's length: skip it.
      const otherSeg = allSegs.get(segmentKey(other.ref));
      if (len > 1.5 * Math.max(length, otherSeg ? segmentLength(otherSeg) : 0)) continue;
      // The same thickness seen from the other side: keep one label.
      const mid2 = vec((mid.x + hit.point.x) / 2, (mid.y + hit.point.y) / 2);
      if (spans.some((o) => o.kind === kind && Math.abs(o.length - len) < Math.max(1, len * 0.05) && Math.hypot((o.a.x + o.b.x) / 2 - mid2.x, (o.a.y + o.b.y) / 2 - mid2.y) < len)) continue;
      spans.push({ kind, a: mid, b: hit.point, length: len, dir, refA: ref, refB: other.ref, tA: 0.5, tB: hit.t });
    }
  }
  return { lengths, spans };
};
