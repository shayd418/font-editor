/**
 * Glyph model. A single outline representation for every font flavour:
 * closed contours of on-curve points and cubic control points (off-curve).
 * Segments: on→on is a line; on→off→off→on is a cubic. Immutable by convention.
 */
import { type Vec, type Rect, EMPTY_RECT, includePoint, unionRect, rectContains } from './geometry';
import { cubicBounds } from './bezier';

export interface GlyphPoint extends Vec {
  readonly on: boolean;
}

export interface Contour {
  readonly points: readonly GlyphPoint[];
}

export interface Glyph {
  readonly index: number;
  readonly name: string;
  readonly unicodes: readonly number[];
  readonly advanceWidth: number;
  readonly contours: readonly Contour[];
}

/** Stable address of a point inside a glyph. */
export interface PointRef {
  readonly contour: number;
  readonly point: number;
}

export const pointKey = (r: PointRef): string => `${r.contour}:${r.point}`;
export const parsePointKey = (k: string): PointRef => {
  const [c, p] = k.split(':').map(Number);
  return { contour: c, point: p };
};

export type Segment =
  | { kind: 'line'; from: GlyphPoint; to: GlyphPoint; idx: readonly [number, number] }
  | { kind: 'cubic'; from: GlyphPoint; c1: GlyphPoint; c2: GlyphPoint; to: GlyphPoint; idx: readonly [number, number, number, number] };

/**
 * Iterate the segments of a closed contour. The single traversal used everywhere (DRY).
 * `idx` holds the point indices of the segment (from … to), wrapping at the end.
 */
export function* segments(contour: Contour): Generator<Segment> {
  const pts = contour.points;
  const n = pts.length;
  if (n < 2) return;
  const at = (i: number) => pts[i % n];
  let i = 0;
  while (i < n) {
    const from = at(i);
    if (!at(i + 1).on) {
      yield { kind: 'cubic', from, c1: at(i + 1), c2: at(i + 2), to: at(i + 3), idx: [i, (i + 1) % n, (i + 2) % n, (i + 3) % n] };
      i += 3;
    } else {
      yield { kind: 'line', from, to: at(i + 1), idx: [i, (i + 1) % n] };
      i += 1;
    }
  }
}

/** Address of a segment: its contour and the index of its starting on-curve point. */
export interface SegmentRef {
  readonly contour: number;
  readonly start: number;
}

export const segmentKey = (r: SegmentRef): string => `${r.contour}/${r.start}`;

export const getSegment = (g: Pick<Glyph, 'contours'>, r: SegmentRef): Segment | undefined => {
  const c = g.contours[r.contour];
  if (!c) return undefined;
  for (const s of segments(c)) if (s.idx[0] === r.start) return s;
  return undefined;
};

/** Every segment of the glyph with its address. */
export const allSegments = (g: Pick<Glyph, 'contours'>): Array<{ ref: SegmentRef; seg: Segment }> =>
  g.contours.flatMap((c, ci) => [...segments(c)].map((seg) => ({ ref: { contour: ci, start: seg.idx[0] }, seg })));

export const segmentPointKeys = (r: SegmentRef, s: Segment): string[] => s.idx.map((i) => pointKey({ contour: r.contour, point: i }));

export const segmentBounds = (s: Segment): Rect =>
  s.kind === 'line' ? includePoint(includePoint(EMPTY_RECT, s.from), s.to) : cubicBounds(s.from, s.c1, s.c2, s.to);

export const glyphBounds = (g: Pick<Glyph, 'contours'>): Rect => {
  let r = EMPTY_RECT;
  for (const c of g.contours) for (const s of segments(c)) r = unionRect(r, segmentBounds(s));
  return r;
};

export const pointCount = (g: Pick<Glyph, 'contours'>): number => g.contours.reduce((n, c) => n + c.points.length, 0);

export const allPointRefs = (g: Pick<Glyph, 'contours'>): PointRef[] =>
  g.contours.flatMap((c, ci) => c.points.map((_, pi) => ({ contour: ci, point: pi })));

export const getPoint = (g: Pick<Glyph, 'contours'>, r: PointRef): GlyphPoint | undefined =>
  g.contours[r.contour]?.points[r.point];

export const pointsInRect = (g: Pick<Glyph, 'contours'>, rect: Rect): PointRef[] =>
  allPointRefs(g).filter((r) => rectContains(rect, getPoint(g, r)!));

/**
 * The points that actually move when the given points move: each selected on-curve
 * point drags its neighbouring control points with it, like every pro editor.
 */
export const expandWithHandles = (g: Pick<Glyph, 'contours'>, keys: ReadonlySet<string>): Set<string> => {
  const out = new Set(keys);
  for (const k of keys) {
    const r = parsePointKey(k);
    const pts = g.contours[r.contour]?.points;
    if (!pts || !pts[r.point]?.on) continue;
    const n = pts.length;
    for (const j of [(r.point - 1 + n) % n, (r.point + 1) % n]) {
      if (!pts[j].on) out.add(pointKey({ contour: r.contour, point: j }));
    }
  }
  return out;
};

/** Generic point transform; every geometric edit is built on it. */
export const mapPoints = <G extends Glyph>(
  g: G,
  keys: ReadonlySet<string>,
  fn: (p: GlyphPoint) => Vec,
): G => ({
  ...g,
  contours: g.contours.map((c, ci) => ({
    points: c.points.map((p, pi) => {
      if (!keys.has(pointKey({ contour: ci, point: pi }))) return p;
      const q = fn(p);
      return { x: q.x, y: q.y, on: p.on };
    }),
  })),
});

export const translatePoints = <G extends Glyph>(g: G, keys: ReadonlySet<string>, dx: number, dy: number): G =>
  mapPoints(g, expandWithHandles(g, keys), (p) => ({ x: p.x + dx, y: p.y + dy }));

export const setPointPosition = <G extends Glyph>(g: G, ref: PointRef, to: Vec): G => {
  const p = getPoint(g, ref);
  if (!p) return g;
  return translatePoints(g, new Set([pointKey(ref)]), to.x - p.x, to.y - p.y);
};
