/**
 * Flattened outline queries: fill test (nonzero winding), ray casting and
 * nearest boundary. Overlapping contours are handled because every query works
 * on the filled region, not on individual contours.
 */
import { type Vec, vec, sub, add, scale, dist } from './geometry';
import { cubicAt } from './bezier';
import { type Glyph, type Segment, type SegmentRef, allSegments } from './glyph';

export interface Edge {
  readonly a: Vec;
  readonly b: Vec;
  readonly ref: SegmentRef;
  /** Segment parameter range covered by this edge. */
  readonly t0: number;
  readonly t1: number;
}

export const segmentLength = (s: Segment, steps = 32): number => {
  if (s.kind === 'line') return dist(s.from, s.to);
  let len = 0, prev: Vec = s.from;
  for (let i = 1; i <= steps; i++) {
    const p = cubicAt(s.from, s.c1, s.c2, s.to, i / steps);
    len += dist(prev, p);
    prev = p;
  }
  return len;
};

export const segmentPointAt = (s: Segment, t: number): Vec =>
  s.kind === 'line' ? vec(s.from.x + (s.to.x - s.from.x) * t, s.from.y + (s.to.y - s.from.y) * t) : cubicAt(s.from, s.c1, s.c2, s.to, t);

/** Unit tangent of a segment at t. */
export const segmentTangentAt = (s: Segment, t: number): Vec => {
  let d: Vec;
  if (s.kind === 'line') d = sub(s.to, s.from);
  else {
    const e = 1e-4;
    d = sub(segmentPointAt(s, Math.min(1, t + e)), segmentPointAt(s, Math.max(0, t - e)));
  }
  const l = Math.hypot(d.x, d.y) || 1;
  return vec(d.x / l, d.y / l);
};

export const flattenSegment = (s: Segment, ref: SegmentRef, tolerance = 4): Edge[] => {
  if (s.kind === 'line') return [{ a: s.from, b: s.to, ref, t0: 0, t1: 1 }];
  const n = Math.max(4, Math.min(tolerance < 1 ? 1024 : 64, Math.ceil(segmentLength(s, 8) / tolerance)));
  const out: Edge[] = [];
  let prev: Vec = s.from;
  for (let i = 1; i <= n; i++) {
    const p = i === n ? s.to : cubicAt(s.from, s.c1, s.c2, s.to, i / n);
    out.push({ a: prev, b: p, ref, t0: (i - 1) / n, t1: i / n });
    prev = p;
  }
  return out;
};

export class OutlineIndex {
  readonly edges: Edge[];
  constructor(readonly glyph: Pick<Glyph, 'contours'>, tolerance = 4) {
    this.edges = allSegments(glyph).flatMap(({ ref, seg }) => flattenSegment(seg, ref, tolerance));
  }

  winding(p: Vec): number {
    let w = 0;
    for (const { a, b } of this.edges) {
      if (a.y <= p.y) {
        if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w++;
      } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w--;
    }
    return w;
  }

  filled(p: Vec): boolean {
    return this.winding(p) !== 0;
  }

  /** All crossings of the ray origin + s·dir (s > 0), nearest first. */
  rayHits(origin: Vec, dir: Vec, maxDist = Infinity): Array<{ dist: number; point: Vec; edge: Edge; t: number }> {
    const hits: Array<{ dist: number; point: Vec; edge: Edge; t: number }> = [];
    for (const e of this.edges) {
      const ex = e.b.x - e.a.x, ey = e.b.y - e.a.y;
      const den = dir.x * ey - dir.y * ex;
      if (Math.abs(den) < 1e-12) continue;
      const ox = e.a.x - origin.x, oy = e.a.y - origin.y;
      const s = (ox * ey - oy * ex) / den;
      const u = (ox * dir.y - oy * dir.x) / den;
      if (s > 1e-6 && s <= maxDist && u >= 0 && u <= 1) {
        hits.push({ dist: s, point: add(origin, scale(dir, s)), edge: e, t: e.t0 + (e.t1 - e.t0) * u });
      }
    }
    return hits.sort((x, y) => x.dist - y.dist);
  }

  /** First point along the ray where the filled state changes (robust to overlapping contours). */
  nextBoundary(origin: Vec, dir: Vec, maxDist = Infinity) {
    const start = this.filled(origin);
    for (const h of this.rayHits(origin, dir, maxDist)) {
      if (this.filled(add(h.point, scale(dir, 0.05))) !== start) return h;
    }
    return undefined;
  }
}

export interface Chord {
  /** 'stroke' measures black (ink) thickness, 'gap' measures white space between strokes. */
  readonly kind: 'stroke' | 'gap';
  readonly a: Vec;
  readonly b: Vec;
  readonly length: number;
  /** Unit direction from a to b. */
  readonly dir: Vec;
  readonly refA: SegmentRef;
  readonly refB: SegmentRef;
  readonly tA: number;
  readonly tB: number;
}

/** Shortest chord through p across the stroke (or gap) that contains p. */
export const chordAt = (ix: OutlineIndex, p: Vec, maxLength = Infinity, steps = 72): Chord | undefined => {
  const kind = ix.filled(p) ? 'stroke' : 'gap';
  let best: Chord | undefined;
  for (let k = 0; k < steps; k++) {
    const ang = (Math.PI * k) / steps;
    const d = vec(Math.cos(ang), Math.sin(ang));
    const f = ix.nextBoundary(p, d, maxLength);
    if (!f) continue;
    const b = ix.nextBoundary(p, scale(d, -1), maxLength);
    if (!b) continue;
    const len = f.dist + b.dist;
    if (len <= maxLength && (!best || len < best.length)) {
      best = { kind, a: b.point, b: f.point, length: len, dir: d, refA: b.edge.ref, refB: f.edge.ref, tA: b.t, tB: f.t };
    }
  }
  return best;
};
