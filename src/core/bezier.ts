/** Cubic / quadratic Bézier helpers shared by rendering, bounds and export. */
import { type Vec, type Rect, EMPTY_RECT, includePoint, lerp, vec, dist } from './geometry';

export const cubicAt = (p0: Vec, c1: Vec, c2: Vec, p3: Vec, t: number): Vec => {
  const mt = 1 - t;
  const a = mt * mt * mt, b = 3 * mt * mt * t, c = 3 * mt * t * t, d = t * t * t;
  return vec(a * p0.x + b * c1.x + c * c2.x + d * p3.x, a * p0.y + b * c1.y + c * c2.y + d * p3.y);
};

export const quadAt = (p0: Vec, q: Vec, p2: Vec, t: number): Vec => {
  const mt = 1 - t;
  return vec(mt * mt * p0.x + 2 * mt * t * q.x + t * t * p2.x, mt * mt * p0.y + 2 * mt * t * q.y + t * t * p2.y);
};

/** Exact degree elevation: a quadratic expressed as a cubic. */
export const quadToCubic = (p0: Vec, q: Vec, p2: Vec): [Vec, Vec] => [lerp(p0, q, 2 / 3), lerp(p2, q, 2 / 3)];

/** Split a cubic at t (de Casteljau). */
export const splitCubic = (p0: Vec, c1: Vec, c2: Vec, p3: Vec, t: number): [Vec[], Vec[]] => {
  const a = lerp(p0, c1, t), b = lerp(c1, c2, t), c = lerp(c2, p3, t);
  const d = lerp(a, b, t), e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return [[p0, a, d, m], [m, e, c, p3]];
};

/** Roots in (0,1) of the derivative of a 1D cubic, used for exact bounds. */
const extremaParams = (a: number, b: number, c: number, d: number): number[] => {
  // derivative: 3(-a+3b-3c+d)t^2 + 6(a-2b+c)t + 3(b-a)
  const A = -a + 3 * b - 3 * c + d, B = 2 * (a - 2 * b + c), C = b - a;
  const out: number[] = [];
  if (Math.abs(A) < 1e-12) {
    if (Math.abs(B) > 1e-12) out.push(-C / B);
  } else {
    const disc = B * B - 4 * A * C;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      out.push((-B + s) / (2 * A), (-B - s) / (2 * A));
    }
  }
  return out.filter((t) => t > 0 && t < 1);
};

export const cubicBounds = (p0: Vec, c1: Vec, c2: Vec, p3: Vec): Rect => {
  let r = includePoint(includePoint(EMPTY_RECT, p0), p3);
  const ts = [...extremaParams(p0.x, c1.x, c2.x, p3.x), ...extremaParams(p0.y, c1.y, c2.y, p3.y)];
  for (const t of ts) r = includePoint(r, cubicAt(p0, c1, c2, p3, t));
  return r;
};

/**
 * Approximate a cubic by a chain of quadratics within `tolerance` font units.
 * Returns [control, end] pairs. An elevated quadratic converts back exactly.
 */
export const cubicToQuads = (p0: Vec, c1: Vec, c2: Vec, p3: Vec, tolerance = 0.5): Array<[Vec, Vec]> => {
  for (let n = 1; n <= 16; n++) {
    const quads: Array<[Vec, Vec]> = [];
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      const seg = sliceCubic(p0, c1, c2, p3, i / n, (i + 1) / n);
      const [s0, s1, s2, s3] = seg;
      // Best single quadratic control for this piece (midpoint of the two elevated estimates).
      const q = vec((3 * (s1.x + s2.x) - (s0.x + s3.x)) / 4, (3 * (s1.y + s2.y) - (s0.y + s3.y)) / 4);
      for (let k = 1; k < 8 && ok; k++) {
        const t = k / 8;
        if (dist(cubicAt(s0, s1, s2, s3, t), quadAt(s0, q, s3, t)) > tolerance) ok = false;
      }
      quads.push([q, s3]);
    }
    if (ok) return quads;
  }
  // Fallback (practically unreachable for font-sized curves): 16 pieces.
  return Array.from({ length: 16 }, (_, i) => {
    const [s0, s1, s2, s3] = sliceCubic(p0, c1, c2, p3, i / 16, (i + 1) / 16);
    return [vec((3 * (s1.x + s2.x) - (s0.x + s3.x)) / 4, (3 * (s1.y + s2.y) - (s0.y + s3.y)) / 4), s3] as [Vec, Vec];
  });
};

const sliceCubic = (p0: Vec, c1: Vec, c2: Vec, p3: Vec, t0: number, t1: number): Vec[] => {
  let seg = [p0, c1, c2, p3];
  if (t1 < 1) seg = splitCubic(seg[0], seg[1], seg[2], seg[3], t1)[0];
  if (t0 > 0) seg = splitCubic(seg[0], seg[1], seg[2], seg[3], t0 / t1)[1];
  return seg;
};
