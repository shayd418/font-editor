/** Adding and removing squares (on-curve points): cut a line in two, or join two lines into one. */
import { type Vec, dist, lerp } from './geometry';
import { splitCubic } from './bezier';
import { type Glyph, type GlyphPoint, type SegmentRef, getSegment, pointKey } from './glyph';
import { segmentPointAt, type Chord } from './outline';
import { subtractContours, normalizeOutline } from './boolean';

const on = (p: Vec): GlyphPoint => ({ x: p.x, y: p.y, on: true });
const off = (p: Vec): GlyphPoint => ({ x: p.x, y: p.y, on: false });

/** Parameter t of the point on the segment nearest to p. */
export const nearestT = (g: Glyph, r: SegmentRef, p: Vec): number => {
  const s = getSegment(g, r);
  if (!s) return 0.5;
  let best = 0.5, bestD = Infinity;
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    const d = dist(segmentPointAt(s, t), p);
    if (d < bestD) (bestD = d), (best = t);
  }
  return Math.min(0.98, Math.max(0.02, best));
};

/** Add a square on a line at t (the shape does not change). Returns the glyph and the new point's key. */
export const insertPoint = <G extends Glyph>(g: G, r: SegmentRef, t: number): { glyph: G; key: string } | null => {
  const s = getSegment(g, r);
  if (!s) return null;
  const c = g.contours[r.contour];
  const pts = [...c.points];
  let at: number;
  if (s.kind === 'line') {
    at = r.start + 1;
    pts.splice(at, 0, on(lerp(s.from, s.to, t)));
  } else {
    const [a, b] = splitCubic(s.from, s.c1, s.c2, s.to, t);
    // Replace the two handles with: left handles, new point, right handles.
    const i1 = r.start + 1;
    const wraps = i1 + 2 > pts.length; // segment handles wrap past the end of the list
    if (wraps) return null;
    pts.splice(i1, 2, off(a[1]), off(a[2]), on(a[3]), off(b[1]), off(b[2]));
    at = i1 + 2;
  }
  const contours = g.contours.map((cc, i) => (i === r.contour ? { points: pts } : cc));
  return { glyph: { ...g, contours }, key: pointKey({ contour: r.contour, point: at }) };
};

/**
 * Remove squares: the two segments on either side become one. Handles that belong to the far
 * ends are kept, so curves stay curves. A contour keeps at least 3 squares.
 */
export const deletePoints = <G extends Glyph>(g: G, keys: ReadonlySet<string>): G => {
  const contours = g.contours.map((c, ci) => {
    let pts: Array<GlyphPoint & { del?: boolean }> = c.points.map((p, i) => ({ ...p, del: keys.has(pointKey({ contour: ci, point: i })) && p.on }));
    for (let guard = 0; guard < c.points.length; guard++) {
      const n = pts.length;
      const i = pts.findIndex((p) => p.del);
      if (i < 0 || pts.filter((p) => p.on).length <= 3) break;
      // Walk to the neighbouring squares, collecting the handles in between.
      const before: number[] = [];
      let a = (i - 1 + n) % n;
      while (!pts[a].on) (before.unshift(a), (a = (a - 1 + n) % n));
      const after: number[] = [];
      let b = (i + 1) % n;
      while (!pts[b].on) (after.push(b), (b = (b + 1) % n));
      const h1 = before.length ? pts[before[0]] : null; // handle at the far square a
      const h2 = after.length ? pts[after[after.length - 1]] : null; // handle at the far square b
      const handles: GlyphPoint[] =
        h1 || h2 ? [h1 ?? { ...pts[a], on: false }, h2 ?? { ...pts[b], on: false }].map((h) => ({ x: h.x, y: h.y, on: false })) : [];
      const drop = new Set([i, ...before, ...after]);
      const out: typeof pts = [];
      for (let j = 0; j < n; j++) {
        if (drop.has(j)) continue;
        out.push(pts[j]);
        if (j === a) out.push(...handles);
      }
      pts = out;
    }
    return { points: pts.map(({ x, y, on: o }) => ({ x, y, on: o })) };
  });
  return { ...g, contours };
};

/**
 * Cut through a stroke along the measured chord (a stencil bridge / gap): a band `width` wide,
 * centred on the chord, reaching a little past both edges, is removed from the ink.
 */
export const cutAcross = <G extends Glyph>(g: G, span: Chord, width: number): G => {
  if (span.kind !== 'stroke' || width <= 0) return g;
  const d = span.dir, nrm = { x: -d.y, y: d.x };
  const ext = Math.max(span.length * 0.15, 4);
  const a = { x: span.a.x - d.x * ext, y: span.a.y - d.y * ext };
  const b = { x: span.b.x + d.x * ext, y: span.b.y + d.y * ext };
  const h = width / 2;
  const corners = [
    { x: a.x + nrm.x * h, y: a.y + nrm.y * h },
    { x: b.x + nrm.x * h, y: b.y + nrm.y * h },
    { x: b.x - nrm.x * h, y: b.y - nrm.y * h },
    { x: a.x - nrm.x * h, y: a.y - nrm.y * h },
  ];
  return subtractContours(normalizeOutline(g), [{ points: corners.map(on) }]);
};
