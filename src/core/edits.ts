/**
 * Shape edits on segments and corners. Each returns a new glyph (or the same one
 * when nothing applies), so every edit is previewable and undoable the same way.
 */
import { type Vec, vec, add, sub, scale, dist, lerp } from './geometry';
import { splitCubic } from './bezier';
import {
  type Glyph,
  type GlyphPoint,
  type SegmentRef,
  type PointRef,
  getSegment,
  pointKey,
  expandWithHandles,
  segments,
} from './glyph';
import { segmentLength, segmentTangentAt, type Chord, OutlineIndex } from './outline';

const KAPPA = 0.5523;
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v.x, v.y) || 1;
  return vec(v.x / l, v.y / l);
};
const on = (p: Vec): GlyphPoint => ({ x: p.x, y: p.y, on: true });
const off = (p: Vec): GlyphPoint => ({ x: p.x, y: p.y, on: false });

const withContour = <G extends Glyph>(g: G, ci: number, points: GlyphPoint[]): G => ({
  ...g,
  contours: g.contours.map((c, i) => (i === ci ? { points } : c)),
});

/** Move point sets by individual deltas; on-curve points carry their handles. */
export const movePointGroups = <G extends Glyph>(g: G, groups: Array<{ keys: Iterable<string>; delta: Vec }>): G => {
  const delta = new Map<string, Vec>();
  const owners = new Map<string, number>();
  groups.forEach(({ keys, delta: d }, gi) => {
    for (const k of expandWithHandles(g, new Set(keys))) {
      if (owners.has(k) && owners.get(k) !== gi) {
        delta.delete(k); // shared by both sides: leave it where it is
        continue;
      }
      owners.set(k, gi);
      delta.set(k, d);
    }
  });
  return mapPointsByKey(g, delta);
};

const mapPointsByKey = <G extends Glyph>(g: G, delta: Map<string, Vec>): G => ({
  ...g,
  contours: g.contours.map((c, ci) => ({
    points: c.points.map((p, pi) => {
      const d = delta.get(pointKey({ contour: ci, point: pi }));
      return d ? { x: p.x + d.x, y: p.y + d.y, on: p.on } : p;
    }),
  })),
});

const endKeys = (g: Glyph, r: SegmentRef): string[] => {
  const s = getSegment(g, r);
  if (!s) return [];
  return [s.idx[0], s.idx[s.idx.length - 1]].map((i) => pointKey({ contour: r.contour, point: i }));
};
const allKeys = (g: Glyph, r: SegmentRef): string[] => {
  const s = getSegment(g, r);
  return s ? s.idx.map((i) => pointKey({ contour: r.contour, point: i })) : [];
};

// ---------------------------------------------------------------- spans (stroke / gap)

export type SpanMode = 'both' | 'a' | 'b';

/** Widen (positive) or narrow (negative) a stroke or gap by moving its two sides apart. */
export const widenSpan = <G extends Glyph>(g: G, span: Chord, amount: number, mode: SpanMode = 'both'): G => {
  const da = mode === 'both' ? amount / 2 : mode === 'a' ? amount : 0;
  const db = mode === 'both' ? amount / 2 : mode === 'b' ? amount : 0;
  return movePointGroups(g, [
    { keys: allKeys(g, span.refA), delta: scale(span.dir, -da) },
    { keys: allKeys(g, span.refB), delta: scale(span.dir, db) },
  ]);
};

export const moveSpan = <G extends Glyph>(g: G, span: Chord, d: Vec): G =>
  movePointGroups(g, [{ keys: [...allKeys(g, span.refA), ...allKeys(g, span.refB)], delta: d }]);

/** Re-measure a span after an edit, at the same place. */
export const remeasureSpan = (g: Glyph, span: Chord): Chord | undefined => {
  const ix = new OutlineIndex(g);
  const mid = lerp(span.a, span.b, 0.5);
  const fwd = ix.nextBoundary(mid, span.dir);
  const back = ix.nextBoundary(mid, scale(span.dir, -1));
  if (!fwd || !back) return undefined;
  return { ...span, a: back.point, b: fwd.point, length: fwd.dist + back.dist };
};

// ---------------------------------------------------------------- segments

export const moveSegment = <G extends Glyph>(g: G, r: SegmentRef, d: Vec): G => movePointGroups(g, [{ keys: allKeys(g, r), delta: d }]);

export type LengthMode = 'both' | 'start' | 'end';

export const lengthenSegment = <G extends Glyph>(g: G, r: SegmentRef, amount: number, mode: LengthMode = 'both'): G => {
  const s = getSegment(g, r);
  if (!s) return g;
  const u = unit(sub(s.to, s.from));
  const [k0, k1] = endKeys(g, r);
  const groups: Array<{ keys: string[]; delta: Vec }> = [];
  if (mode !== 'end') groups.push({ keys: [k0], delta: scale(u, -(mode === 'both' ? amount / 2 : amount)) });
  if (mode !== 'start') groups.push({ keys: [k1], delta: scale(u, mode === 'both' ? amount / 2 : amount) });
  return movePointGroups(g, groups);
};

export const straightenSegment = <G extends Glyph>(g: G, r: SegmentRef): G => {
  const s = getSegment(g, r);
  if (!s || s.kind !== 'cubic') return g;
  const drop = new Set([s.idx[1], s.idx[2]]);
  return withContour(g, r.contour, g.contours[r.contour].points.filter((_, i) => !drop.has(i)));
};

/** Bend a segment: positive amounts bulge out of the ink, negative into it. */
export const curveSegment = <G extends Glyph>(g: G, r: SegmentRef, amount: number): G => {
  const s = getSegment(g, r);
  if (!s) return g;
  const ix = new OutlineIndex(g);
  const t = segmentTangentAt(s, 0.5);
  let n = vec(-t.y, t.x);
  const mid = lerp(s.from, s.to, 0.5);
  if (ix.filled(add(mid, scale(n, 0.5)))) n = scale(n, -1);
  const push = scale(n, (amount * 4) / 3); // cubic midpoint moves 3/4 of its control offset
  if (s.kind === 'cubic') {
    return movePointGroups(g, [{ keys: [pointKey({ contour: r.contour, point: s.idx[1] }), pointKey({ contour: r.contour, point: s.idx[2] })], delta: push }]);
  }
  const pts = [...g.contours[r.contour].points];
  const c1 = add(lerp(s.from, s.to, 1 / 3), push), c2 = add(lerp(s.from, s.to, 2 / 3), push);
  pts.splice(s.idx[0] + 1, 0, off(c1), off(c2));
  return withContour(g, r.contour, pts);
};

/** Replace a curved segment (e.g. a rounded corner) by a sharp corner where its neighbours meet. */
export const squareSegment = <G extends Glyph>(g: G, r: SegmentRef): G => {
  const c = g.contours[r.contour];
  const segs = [...segments(c)];
  const k = segs.findIndex((s) => s.idx[0] === r.start);
  if (k < 0) return g;
  const prev = segs[(k - 1 + segs.length) % segs.length], cur = segs[k], next = segs[(k + 1) % segs.length];
  const dIn = segmentTangentAt(prev, 1), dOut = segmentTangentAt(next, 0);
  const den = dIn.x * dOut.y - dIn.y * dOut.x;
  if (Math.abs(den) < 1e-6) return g; // neighbours are parallel: no corner to make
  const w = sub(cur.to, cur.from);
  const t = (w.x * dOut.y - w.y * dOut.x) / den;
  const corner = add(cur.from, scale(dIn, t));
  const drop = new Set(cur.idx.slice(1)); // controls and end point
  const pts = c.points.map((p, i) => (i === cur.idx[0] ? on(corner) : p)).filter((_, i) => !drop.has(i));
  return withContour(g, r.contour, pts);
};

/** Round the corner at an on-curve point with the given radius. */
export const roundCorner = <G extends Glyph>(g: G, ref: PointRef, radius: number): G => {
  const c = g.contours[ref.contour];
  const n = c.points.length;
  if (!c.points[ref.point]?.on || n < 3) return g;
  // Rotate so the corner is first.
  const rot = [...c.points.slice(ref.point), ...c.points.slice(0, ref.point)];
  const P = rot[0];
  const segs = [...segments({ points: rot })];
  const next = segs[0], prev = segs[segs.length - 1];
  const rNext = Math.min(radius, segmentLength(next) * 0.49), rPrev = Math.min(radius, segmentLength(prev) * 0.49);
  if (rNext < 0.5 || rPrev < 0.5) return g;

  // Point B on the next segment, plus whatever remains of that segment after B.
  let B: Vec, nextRest: GlyphPoint[];
  if (next.kind === 'line') {
    B = add(P, scale(unit(sub(next.to, P)), rNext));
    nextRest = [];
  } else {
    const t = paramAtDistance(next, rNext, false);
    const [, second] = splitCubic(next.from, next.c1, next.c2, next.to, t);
    B = second[0];
    nextRest = [off(second[1]), off(second[2])];
  }
  // Point A on the previous segment.
  let A: Vec, prevHead: GlyphPoint[];
  const prevStart = prev.idx[0];
  if (prev.kind === 'line') {
    A = add(P, scale(unit(sub(prev.from, P)), rPrev));
    prevHead = [];
  } else {
    const t = paramAtDistance(prev, rPrev, true);
    const [first] = splitCubic(prev.from, prev.c1, prev.c2, prev.to, t);
    A = first[3];
    prevHead = [off(first[1]), off(first[2])];
  }
  const middle = rot.slice(next.idx[next.idx.length - 1], prevStart + 1); // next.to … prev.from
  const pts: GlyphPoint[] = [on(B), ...nextRest, ...middle, ...prevHead, on(A), off(lerp(A, P, KAPPA)), off(lerp(B, P, KAPPA))];
  return withContour(g, ref.contour, pts);
};

/** Parameter on a cubic at arc distance d from its end (fromEnd) or start. */
const paramAtDistance = (s: Extract<ReturnType<typeof getSegment>, { kind: 'cubic' }>, d: number, fromEnd: boolean): number => {
  const total = segmentLength(s, 64);
  const target = fromEnd ? total - d : d;
  let acc = 0, prev: Vec = s.from;
  for (let i = 1; i <= 64; i++) {
    const t = i / 64;
    const p = splitCubic(s.from, s.c1, s.c2, s.to, t)[0][3];
    const step = dist(prev, p);
    if (acc + step >= target) return (i - 1 + (target - acc) / (step || 1)) / 64;
    acc += step;
    prev = p;
  }
  return 1;
};

/** Round both ends of a segment. Ends are processed from the higher index so the lower stays valid. */
export const roundSegmentEnds = <G extends Glyph>(g: G, r: SegmentRef, radius: number): G => {
  const s = getSegment(g, r);
  if (!s) return g;
  const ends = [s.idx[0], s.idx[s.idx.length - 1]];
  // Round the end first using the original geometry, then find the start again by position.
  const startPos = s.from;
  let out = roundCorner(g, { contour: r.contour, point: ends[1] }, radius);
  const idx = out.contours[r.contour].points.findIndex((p) => p.on && p.x === startPos.x && p.y === startPos.y);
  if (idx >= 0) out = roundCorner(out, { contour: r.contour, point: idx }, radius);
  return out;
};

export const roundPoints = <G extends Glyph>(g: G, keys: ReadonlySet<string>, radius: number): G => {
  // Remember corners by position, since rounding renumbers points.
  const targets = [...keys]
    .map((k) => k.split(':').map(Number))
    .filter(([c, p]) => g.contours[c]?.points[p]?.on)
    .map(([c, p]) => ({ c, pos: g.contours[c].points[p] }));
  let out = g;
  for (const { c, pos } of targets) {
    const idx = out.contours[c].points.findIndex((p) => p.on && p.x === pos.x && p.y === pos.y);
    if (idx >= 0) out = roundCorner(out, { contour: c, point: idx }, radius);
  }
  return out;
};

