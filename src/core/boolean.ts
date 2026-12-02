/**
 * Curve-preserving boolean operations on glyph outlines.
 * 1) split every segment where it crosses or overlaps another,
 * 2) keep the pieces that separate "inside" from "outside" of the result,
 * 3) chain the kept pieces back into closed contours.
 * Curves stay curves (pieces are exact de Casteljau splits), corners stay corners.
 */
import { type Vec, vec, dist, sub } from './geometry';
import { splitCubic, cubicAt } from './bezier';
import { type Contour, type Glyph, type GlyphPoint, type Segment, segments } from './glyph';
import { OutlineIndex, segmentPointAt, segmentTangentAt } from './outline';

type Op = 'union' | 'subtract' | 'intersect';

interface RawSeg {
  pts: Vec[]; // 2 (line) or 4 (cubic)
  source: 0 | 1; // 0 = subject, 1 = clip
}

const toRaw = (c: readonly Contour[], source: 0 | 1): RawSeg[] =>
  c.flatMap((ct) => [...segments(ct)].map((s) => ({ pts: s.kind === 'line' ? [s.from, s.to] : [s.from, s.c1, s.c2, s.to], source })));

const asSegment = (pts: Vec[]): Segment => {
  const p = (v: Vec, on: boolean): GlyphPoint => ({ x: v.x, y: v.y, on });
  return pts.length === 2
    ? { kind: 'line', from: p(pts[0], true), to: p(pts[1], true), idx: [0, 1] }
    : { kind: 'cubic', from: p(pts[0], true), c1: p(pts[1], false), c2: p(pts[2], false), to: p(pts[3], true), idx: [0, 1, 2, 3] };
};

const bbox = (pts: Vec[]) => ({
  xMin: Math.min(...pts.map((p) => p.x)),
  xMax: Math.max(...pts.map((p) => p.x)),
  yMin: Math.min(...pts.map((p) => p.y)),
  yMax: Math.max(...pts.map((p) => p.y)),
});
const boxesOverlap = (a: ReturnType<typeof bbox>, b: ReturnType<typeof bbox>, e = 1e-6) =>
  a.xMin <= b.xMax + e && b.xMin <= a.xMax + e && a.yMin <= b.yMax + e && b.yMin <= a.yMax + e;

const evalRaw = (pts: Vec[], t: number): Vec =>
  pts.length === 2 ? vec(pts[0].x + (pts[1].x - pts[0].x) * t, pts[0].y + (pts[1].y - pts[0].y) * t) : cubicAt(pts[0], pts[1], pts[2], pts[3], t);

/** Sub-curve of a raw segment between t0 and t1. */
const slice = (pts: Vec[], t0: number, t1: number): Vec[] => {
  if (pts.length === 2) return [evalRaw(pts, t0), evalRaw(pts, t1)];
  let s = pts;
  if (t1 < 1) s = splitCubic(s[0], s[1], s[2], s[3], t1)[0];
  if (t0 > 0) s = splitCubic(s[0], s[1], s[2], s[3], t0 / t1)[1];
  return s;
};

const lineLine = (a: Vec[], b: Vec[]): Array<[number, number]> => {
  const r = sub(a[1], a[0]), s = sub(b[1], b[0]);
  const den = r.x * s.y - r.y * s.x;
  const qp = sub(b[0], a[0]);
  const lr = Math.hypot(r.x, r.y), ls = Math.hypot(s.x, s.y);
  if (lr < 1e-9 || ls < 1e-9) return [];
  if (Math.abs(den) < 1e-9 * lr * ls) {
    // Parallel: report overlap endpoints when collinear, so shared edges get split.
    if (Math.abs(qp.x * r.y - qp.y * r.x) / lr > 1e-3) return [];
    const out: Array<[number, number]> = [];
    const proj = (p: Vec, o: Vec, d: Vec, l: number) => ((p.x - o.x) * d.x + (p.y - o.y) * d.y) / (l * l);
    for (const p of b) {
      const t = proj(p, a[0], r, lr);
      if (t > 1e-9 && t < 1 - 1e-9) out.push([t, p === b[0] ? 0 : 1]);
    }
    for (const p of a) {
      const u = proj(p, b[0], s, ls);
      if (u > 1e-9 && u < 1 - 1e-9) out.push([p === a[0] ? 0 : 1, u]);
    }
    return out;
  }
  const t = (qp.x * s.y - qp.y * s.x) / den;
  const u = (qp.x * r.y - qp.y * r.x) / den;
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? [[t, u]] : [];
};

/** Intersections of two segments by recursive subdivision (works for any mix of lines and cubics). */
const intersect = (a: Vec[], b: Vec[]): Array<[number, number]> => {
  if (a.length === 2 && b.length === 2) return lineLine(a, b);
  const out: Array<[number, number]> = [];
  // Work budget: curves lying on top of each other overlap at every subdivision, and an
  // unbounded search there froze the editor. Past the budget they are treated as touching.
  let budget = 6000;
  const rec = (a0: number, a1: number, b0: number, b1: number, depth: number) => {
    if (--budget < 0 || out.length > 64) return;
    const pa = slice(a, a0, a1), pb = slice(b, b0, b1);
    if (!boxesOverlap(bbox(pa), bbox(pb))) return;
    const sa = Math.max(...pa.map((p) => dist(p, pa[0]))), sb = Math.max(...pb.map((p) => dist(p, pb[0])));
    if (depth > 40 || (sa < 0.02 && sb < 0.02)) {
      const hits = lineLine([pa[0], pa[pa.length - 1]], [pb[0], pb[pb.length - 1]]);
      for (const [t, u] of hits.length ? hits : [[0.5, 0.5] as [number, number]]) out.push([a0 + (a1 - a0) * t, b0 + (b1 - b0) * u]);
      return;
    }
    const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
    if (sa >= sb) {
      rec(a0, am, b0, b1, depth + 1);
      rec(am, a1, b0, b1, depth + 1);
    } else {
      rec(a0, a1, b0, bm, depth + 1);
      rec(a0, a1, bm, b1, depth + 1);
    }
  };
  rec(0, 1, 0, 1, 0);
  if (out.length > 64 || budget < 0) return []; // (nearly) coincident curves: treat as touching, not crossing
  // merge near-duplicates produced by neighbouring sub-boxes
  return out.filter((x, i) => out.findIndex((y) => Math.abs(y[0] - x[0]) < 1e-3 && Math.abs(y[1] - x[1]) < 1e-3) === i);
};

const keyOf = (p: Vec) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;

const resultFilled = (op: Op, inA: boolean, inB: boolean): boolean =>
  op === 'union' ? inA || inB : op === 'subtract' ? inA && !inB : inA && inB;

export interface BooleanResult {
  readonly contours: Contour[];
  /** False when nothing intersected, so the input can be kept as is. */
  readonly changed: boolean;
}

export const booleanOp = (subject: readonly Contour[], clip: readonly Contour[], op: Op, force = false): BooleanResult => {
  const raw = [...toRaw(subject, 0), ...toRaw(clip, 1)].filter((r) => dist(r.pts[0], r.pts[r.pts.length - 1]) > 1e-9 || r.pts.length === 4);
  // Split parameters per segment, each with the one exact point both sides share.
  const cuts: Array<Array<{ t: number; p: Vec }>> = raw.map(() => []);
  const boxes = raw.map((r) => bbox(r.pts));
  let crossings = 0;
  for (let i = 0; i < raw.length; i++) {
    for (let j = i + 1; j < raw.length; j++) {
      if (!boxesOverlap(boxes[i], boxes[j])) continue;
      for (const [t, u] of intersect(raw[i].pts, raw[j].pts)) {
        const ti = Math.min(1, Math.max(0, t)), uj = Math.min(1, Math.max(0, u));
        const interiorI = ti > 1e-6 && ti < 1 - 1e-6, interiorJ = uj > 1e-6 && uj < 1 - 1e-6;
        if (!interiorI && !interiorJ) continue; // shared endpoint, nothing to split
        // Snap onto an existing endpoint when the crossing is at one.
        const p = !interiorI ? raw[i].pts[ti < 0.5 ? 0 : raw[i].pts.length - 1] : !interiorJ ? raw[j].pts[uj < 0.5 ? 0 : raw[j].pts.length - 1] : evalRaw(raw[i].pts, ti);
        if (interiorI) cuts[i].push({ t: ti, p });
        if (interiorJ) cuts[j].push({ t: uj, p });
        crossings++;
      }
    }
  }

  // Split into pieces.
  const pieces: Vec[][] = [];
  raw.forEach((r, i) => {
    const marks = [{ t: 0, p: r.pts[0] }, ...cuts[i].sort((a, b) => a.t - b.t), { t: 1, p: r.pts[r.pts.length - 1] }].filter(
      (m, k, arr) => k === 0 || m.t - arr[k - 1].t > 1e-7,
    );
    for (let k = 0; k + 1 < marks.length; k++) {
      const piece = slice(r.pts, marks[k].t, marks[k + 1].t);
      piece[0] = marks[k].p;
      piece[piece.length - 1] = marks[k + 1].p;
      if (dist(piece[0], piece[piece.length - 1]) < 1e-6 && (piece.length === 2 || dist(piece[0], piece[1]) < 1e-6)) continue;
      pieces.push(piece);
    }
  });

  // Classify each piece by the result's fill on its two sides.
  // Fine flattening: the side probes sit 0.02 units off the piece.
  const ixA = new OutlineIndex({ contours: subject }, 0.25);
  const ixB = new OutlineIndex({ contours: clip }, 0.25);
  const kept: Vec[][] = [];
  for (const piece of pieces) {
    const seg = asSegment(piece);
    const m = segmentPointAt(seg, 0.5);
    const tg = segmentTangentAt(seg, 0.5);
    const eps = 0.02;
    const left = vec(m.x - tg.y * eps, m.y + tg.x * eps), right = vec(m.x + tg.y * eps, m.y - tg.x * eps);
    const fl = resultFilled(op, ixA.filled(left), ixB.filled(left));
    const fr = resultFilled(op, ixA.filled(right), ixB.filled(right));
    if (fl === fr) continue;
    // TrueType convention: ink on the right-hand side.
    kept.push(fr ? piece : [...piece].reverse());
  }

  // Edges lying on top of each other (doubled shapes) are kept once.
  {
    const seen = new Set<string>();
    const r = (v: number) => Math.round(v * 10);
    for (let i = kept.length - 1; i >= 0; i--) {
      const p = kept[i];
      const m = segmentPointAt(asSegment(p), 0.5);
      const k = [p[0], p[p.length - 1], m].map((q) => `${r(q.x)},${r(q.y)}`).join(';');
      if (seen.has(k)) kept.splice(i, 1);
      else seen.add(k);
    }
  }

  if (!force && crossings === 0 && clip.length === 0 && kept.length === pieces.length) return { contours: subject as Contour[], changed: false };

  // Chain pieces into contours.
  const byStart = new Map<string, number[]>();
  kept.forEach((p, i) => {
    const k = keyOf(p[0]);
    byStart.set(k, [...(byStart.get(k) ?? []), i]);
  });
  const used = new Set<number>();
  const contours: Contour[] = [];
  for (let i = 0; i < kept.length; i++) {
    if (used.has(i)) continue;
    const chain: Vec[][] = [];
    let cur = i;
    const startKey = keyOf(kept[i][0]);
    for (let guard = 0; guard < kept.length + 1; guard++) {
      used.add(cur);
      chain.push(kept[cur]);
      const endKey = keyOf(kept[cur][kept[cur].length - 1]);
      if (endKey === startKey) break;
      const endPt = kept[cur][kept[cur].length - 1];
      let next = (byStart.get(endKey) ?? []).find((n) => !used.has(n));
      if (next === undefined) {
        // Rounding put a shared point in a neighbouring key: take the nearest free start.
        if (dist(endPt, kept[i][0]) < 0.05) break;
        let best = 0.05;
        kept.forEach((p, n) => {
          const d = dist(p[0], endPt);
          if (!used.has(n) && d < best) (best = d), (next = n);
        });
      }
      if (next === undefined) break;
      cur = next;
    }
    const pts: GlyphPoint[] = [];
    for (const p of chain) {
      pts.push({ x: p[0].x, y: p[0].y, on: true });
      if (p.length === 4) pts.push({ x: p[1].x, y: p[1].y, on: false }, { x: p[2].x, y: p[2].y, on: false });
    }
    if (pts.filter((p) => p.on).length >= 2 || pts.length >= 3) contours.push({ points: mergeCollinear(pts) });
  }
  return { contours, changed: true };
};

/** Drop on-curve points that sit in the middle of a straight run (left over from splitting). */
const mergeCollinear = (pts: GlyphPoint[]): GlyphPoint[] => {
  let out = pts;
  for (let guard = 0; guard < pts.length; guard++) {
    const n = out.length;
    const idx = out.findIndex((p, i) => {
      if (!p.on) return false;
      const a = out[(i - 1 + n) % n], b = out[(i + 1) % n];
      if (!a.on || !b.on) return false;
      const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
      const dot = (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y);
      return Math.abs(cross) < 1e-6 * Math.max(1, dist(a, b) ** 2) && dot > 0;
    });
    if (idx < 0 || n <= 3) break;
    out = out.filter((_, i) => i !== idx);
  }
  return out;
};

/** Merge overlapping or touching contours of a glyph into one clean outline. */
export const removeOverlaps = <G extends Glyph>(g: G): G => {
  const r = booleanOp(g.contours, [], 'union');
  return r.changed ? { ...g, contours: r.contours } : g;
};

export const subtractContours = <G extends Glyph>(g: G, cutter: readonly Contour[]): G => ({
  ...g,
  contours: booleanOp(g.contours, cutter, 'subtract').contours,
});

/** Clean outline with a known direction: ink always on the right-hand side of travel. */
export const normalizeOutline = <G extends Glyph>(g: G): G => ({ ...g, contours: booleanOp(g.contours, [], 'union', true).contours });
