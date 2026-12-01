/**
 * Minimal "fit to pen" adjustment. Only outline parts next to purple areas move,
 * only by the missing width, only outward (thicker ink), with neighbours blending
 * smoothly. Thick strokes, tips, tails, corners, the baseline and the top line stay.
 */
import { type Vec, vec, add, sub, scale, dist } from '../geometry';
import { splitCubic } from '../bezier';
import { normalizeOutline, booleanOp } from '../boolean';
import { type Glyph, type GlyphPoint, type Contour, type Segment, allSegments, pointKey, segments } from '../glyph';
import { OutlineIndex, segmentLength, segmentPointAt, segmentTangentAt } from '../outline';
import { type PenSettings, splitRequirement, handDirection, shadowMm } from './penSettings';
import { penPass, checkLetter, type PenPassResult, type PenCheck } from './penPass';
import { pixelToFont } from './raster';

export type FixMode = 'symmetric' | 'shadow';

export interface FixOptions {
  readonly mode: FixMode;
  /** Horizontal lines the letter sits on; sides lying on them do not move vertically. */
  readonly lockLines: readonly number[];
  readonly maxIterations?: number;
}

export interface FixResult {
  readonly glyph: Glyph;
  readonly before: PenPassResult;
  readonly after: PenPassResult;
  readonly maxMoveMm: number;
}

const MARGIN = 1.03;
const PARALLEL_COS = Math.cos((35 * Math.PI) / 180);

/** Spatial lookup of purple pixels. */
const purpleLookup = (r: PenPassResult, radiusUnits: number) => {
  const cell = Math.max(radiusUnits, 1);
  const grid = new Map<string, Vec[]>();
  const { w, h } = r.raster;
  for (let i = 0; i < w * h; i++) {
    if (r.marks[i] !== 1) continue;
    const x = i % w;
    const p = pixelToFont(r.raster, x, (i - x) / w);
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(p);
  }
  return (p: Vec): boolean => {
    const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) for (const q of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (dist(p, q) <= radiusUnits) return true;
    return false;
  };
};

const outwardNormal = (ix: OutlineIndex, p: Vec, t: Vec): Vec => {
  const n = vec(-t.y, t.x);
  return ix.filled(add(p, scale(n, 0.4))) ? scale(n, -1) : n;
};

const onLockedLine = (p: Vec, n: Vec, lines: readonly number[], tol: number) => Math.abs(n.y) > 0.8 && lines.some((y) => Math.abs(p.y - y) <= tol);

/** One adjustment step. Returns per-point displacement vectors keyed by point key. */
const step = (g: Glyph, s: PenSettings, mmPerUnit: number, pass: PenPassResult, opt: FixOptions): Map<string, Vec> => {
  const ix = new OutlineIndex(g, 2);
  const hand = handDirection(s);
  const footUnits = (Math.max(s.nibWidthMm, s.nibThicknessMm) + s.stencilMm) / mmPerUnit;
  const nearPurple = purpleLookup(pass, footUnits * 0.75);
  const tol = 0.02 / mmPerUnit + 1;

  // Wanted outward offset at each end / control of every segment.
  const pointNeeds = new Map<string, Array<{ n: Vec; o: number }>>();
  const addNeed = (key: string, n: Vec, o: number) => {
    if (o <= 0) return;
    (pointNeeds.get(key) ?? pointNeeds.set(key, []).get(key)!).push({ n, o });
  };

  for (const { ref, seg } of allSegments(g)) {
    const len = segmentLength(seg);
    if (len < 0.5) continue;
    const N = Math.min(24, Math.max(4, Math.ceil(len / (pass.raster.unitsPerPx * 3))));
    const field: Array<{ t: number; d: number; n: Vec }> = [];
    for (let k = 0; k <= N; k++) {
      const t = Math.min(0.999, Math.max(0.001, k / N));
      const p = segmentPointAt(seg, t);
      const tg = segmentTangentAt(seg, t);
      const n = outwardNormal(ix, p, tg);
      let d = 0;
      if (nearPurple(p)) {
        const inward = scale(n, -1);
        const hit = ix.nextBoundary(add(p, scale(inward, 0.3)), inward);
        if (hit) {
          const od = vec(hit.edge.b.x - hit.edge.a.x, hit.edge.b.y - hit.edge.a.y);
          const ol = Math.hypot(od.x, od.y) || 1;
          if (Math.abs((od.x * tg.x + od.y * tg.y) / ol) >= PARALLEL_COS) {
            const width = (hit.dist + 0.3) * mmPerUnit;
            const req = splitRequirement(s, inward);
            const total = (req.base + req.shadow) * MARGIN;
            const deficit = total - width;
            if (deficit > 0) {
              const baseDef = Math.max(0, req.base * MARGIN - width);
              const shadowDef = deficit - baseDef;
              const meLocked = onLockedLine(p, n, opt.lockLines, tol);
              const otherLocked = onLockedLine(hit.point, inward, opt.lockLines, tol);
              let share: number;
              if (opt.mode === 'shadow') {
                const facesHand = n.x * hand.x + n.y * hand.y > 0.2;
                const otherFaces = inward.x * hand.x + inward.y * hand.y > 0.2;
                share = baseDef / 2 + (facesHand || (!otherFaces && !facesHand) ? (facesHand ? shadowDef : shadowDef / 2) : 0);
                if (otherLocked) share = deficit;
              } else share = otherLocked ? deficit : deficit / 2;
              if (meLocked) share = 0;
              d = share / mmPerUnit;
            }
          }
        }
      }
      field.push({ t, d, n });
    }
    if (!field.some((f) => f.d > 0)) continue;
    const key = (i: number) => pointKey({ contour: ref.contour, point: i });
    const nStart = field[0].n, nEnd = field[field.length - 1].n;
    if (seg.kind === 'line') {
      // Smallest end offsets whose linear blend covers the needed field.
      const maxD = Math.max(...field.map((f) => f.d));
      let best = { o0: maxD, o1: maxD };
      for (let k = 0; k <= 20; k++) {
        const o1 = (maxD * k) / 20;
        const o0 = Math.max(0, ...field.filter((f) => f.t < 0.999).map((f) => (f.d - o1 * f.t) / (1 - f.t)));
        if (o0 + o1 < best.o0 + best.o1) best = { o0, o1 };
      }
      addNeed(key(seg.idx[0]), nStart, best.o0);
      addNeed(key(seg.idx[1]), nEnd, best.o1);
    } else {
      const o0 = field[0].d, o3 = field[field.length - 1].d;
      // Remaining need in the middle is carried by the two handles.
      let oc = 0;
      for (const f of field) {
        const mt = 1 - f.t;
        const b0 = mt * mt * mt, b3 = f.t * f.t * f.t, bc = 3 * mt * f.t;
        if (bc > 0.25) oc = Math.max(oc, (f.d - b0 * o0 - b3 * o3) / bc);
      }
      addNeed(key(seg.idx[0]), nStart, o0);
      addNeed(key(seg.idx[3]), nEnd, o3);
      const nMid = field[Math.floor(field.length / 2)].n;
      addNeed(key(seg.idx[1]), nMid, Math.max(0, oc - o0));
      addNeed(key(seg.idx[2]), nMid, Math.max(0, oc - o3));
    }
  }

  // Combine needs per point: an exact offset at corners (miter), the larger need on smooth points.
  const moves = new Map<string, Vec>();
  for (const [k, needs] of pointNeeds) {
    let v = vec(0, 0);
    if (needs.length === 1) v = scale(needs[0].n, needs[0].o);
    else {
      const [a, b] = [needs[0], needs[needs.length - 1]];
      const det = a.n.x * b.n.y - a.n.y * b.n.x;
      if (Math.abs(det) > 0.3) v = vec((a.o * b.n.y - b.o * a.n.y) / det, (b.o * a.n.x - a.o * b.n.x) / det);
      else {
        const m = needs.reduce((x, y) => (y.o > x.o ? y : x));
        v = scale(m.n, m.o);
      }
    }
    moves.set(k, v);
  }
  return moves;
};

const applyMoves = (g: Glyph, moves: Map<string, Vec>, lockLines: readonly number[], tol: number): Glyph => ({
  ...g,
  contours: g.contours.map((c, ci) => {
    const n = c.points.length;
    const own = (i: number) => moves.get(pointKey({ contour: ci, point: i }));
    return {
      points: c.points.map((p, i): GlyphPoint => {
        let v = own(i) ?? vec(0, 0);
        if (!p.on) {
          // Handles follow their on-curve point, plus their own need.
          const prev = c.points[(i - 1 + n) % n], next = c.points[(i + 1) % n];
          const anchor = prev.on ? (i - 1 + n) % n : next.on ? (i + 1) % n : -1;
          const av = anchor >= 0 ? own(anchor) : undefined;
          if (av) v = add(v, av);
        }
        if (p.on && lockLines.some((y) => Math.abs(p.y - y) <= tol)) v = vec(v.x, 0);
        return v.x || v.y ? { x: p.x + v.x, y: p.y + v.y, on: p.on } : p;
      }),
    };
  }),
});

export const fitToPen = (g: Glyph, s: PenSettings, mmPerUnit: number, opt: FixOptions): FixResult => {
  const before = penPass(g, s, mmPerUnit);
  let cur = g, pass = before;
  const tol = 0.02 / mmPerUnit + 1;
  for (let it = 0; it < (opt.maxIterations ?? 4) && !pass.passes; it++) {
    const moves = step(cur, s, mmPerUnit, pass, opt);
    if (!moves.size) break;
    cur = applyMoves(cur, moves, opt.lockLines, tol);
    pass = penPass(cur, s, mmPerUnit);
  }
  let maxMove = 0;
  if (cur !== g)
    g.contours.forEach((c, ci) => c.points.forEach((p, pi) => (maxMove = Math.max(maxMove, dist(p, cur.contours[ci].points[pi])))));
  return { glyph: cur, before, after: pass, maxMoveMm: maxMove * mmPerUnit };
};


/** Split cubics where their tangent is parallel to `dir`, so each piece faces one way. */
const splitAtTangency = (g: Glyph, dir: Vec): Glyph => ({
  ...g,
  contours: g.contours.map((c) => {
    const out: GlyphPoint[] = [];
    for (const seg of segments(c)) {
      out.push(seg.from);
      if (seg.kind === 'line') continue;
      // cross(B'(t), dir) = 0 → quadratic in t
      const d0 = sub(seg.c1, seg.from), d1 = sub(seg.c2, seg.c1), d2 = sub(seg.to, seg.c2);
      const cr = (v: Vec) => v.x * dir.y - v.y * dir.x;
      const a0 = cr(d0), a1 = cr(d1), a2 = cr(d2);
      const A = a0 - 2 * a1 + a2, B = 2 * (a1 - a0), C = a0;
      const roots: number[] = [];
      if (Math.abs(A) < 1e-9) {
        if (Math.abs(B) > 1e-9) roots.push(-C / B);
      } else {
        const disc = B * B - 4 * A * C;
        if (disc >= 0) roots.push((-B - Math.sqrt(disc)) / (2 * A), (-B + Math.sqrt(disc)) / (2 * A));
      }
      const ts = roots.filter((t) => t > 0.02 && t < 0.98).sort((x, y) => x - y);
      let rest = [seg.from, seg.c1, seg.c2, seg.to] as Vec[];
      let consumed = 0;
      for (const t of ts) {
        const local = (t - consumed) / (1 - consumed);
        const [first, second] = splitCubic(rest[0], rest[1], rest[2], rest[3], local);
        out.push({ ...first[1], on: false }, { ...first[2], on: false }, { ...first[3], on: true });
        rest = second;
        consumed = t;
      }
      out.push({ ...rest[1], on: false }, { ...rest[2], on: false });
    }
    return { points: out.map((p) => ({ x: p.x, y: p.y, on: p.on })) };
  }),
});

/** Signed area of a contour (shoelace over a flattened copy). */
const signedArea = (c: Contour): number => {
  const e = new OutlineIndex({ contours: [c] }, 2).edges;
  return e.reduce((a, { a: p, b: q }) => a + (p.x * q.y - q.x * p.y), 0) / 2;
};

const reverseContour = (c: Contour): Contour => {
  const r = [...c.points].reverse();
  const k = r.findIndex((p) => p.on);
  return { points: [...r.slice(k), ...r.slice(0, k)] };
};

/**
 * Shadow compensation ("widen by pen"): the slot is the letter swept toward the hand by the
 * shadow width, an exact Minkowski sum with that segment, built as the union of the letter,
 * its shifted copy and the band each hand-facing wall sweeps. Walls facing away from the hand
 * do not move, so what the pen writes is exactly the original letter.
 */
export const shadowBands = (g: Glyph, s: PenSettings, mmPerUnit: number): { base: Contour[]; bands: Contour[] } => {
  const sh = shadowMm(s) / mmPerUnit;
  const hand = handDirection(s);
  const v = scale(hand, sh);
  // Normalized outlines keep ink on the right of travel, so the outward normal is the left one.
  const split = splitAtTangency(normalizeOutline(g), hand);
  const shift = (p: GlyphPoint): GlyphPoint => ({ x: p.x + v.x, y: p.y + v.y, on: p.on });
  // Each band starts slightly inside the ink (along the inward normal, ink is on the right)
  // so it never shares an edge with the letter.
  const eps = Math.min(0.5, sh * 0.05);
  const avg = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const la = Math.hypot(a.x, a.y) || 1;
    const lb = Math.hypot(b.x, b.y) || 1;
    return { x: a.x / la + b.x / lb, y: a.y / la + b.y / lb };
  };
  const sinkAlong = (p: GlyphPoint, t: { x: number; y: number }): GlyphPoint => {
    const l = Math.hypot(t.x, t.y) || 1;
    return { x: p.x + (t.y / l) * eps, y: p.y - (t.x / l) * eps, on: p.on };
  };
  // One band per run of consecutive hand-facing walls, so neighbouring bands never share edges.
  const faces = (seg: Segment): boolean => {
    const t = segmentTangentAt(seg, 0.5);
    return -t.y * hand.x + t.x * hand.y > 1e-3;
  };
  const bands: Contour[] = [];
  const addRun = (run: Segment[]): void => {
    const inner: GlyphPoint[] = [];
    const outer: GlyphPoint[] = [];
    run.forEach((seg, k) => {
      const t0 = segmentTangentAt(seg, 0);
      const t1 = segmentTangentAt(seg, 1);
      if (k === 0) {
        inner.push(sinkAlong(seg.from, t0));
        outer.push(shift(seg.from));
      }
      const next = run[k + 1];
      const tEnd = next ? avg(t1, segmentTangentAt(next, 0)) : t1;
      if (seg.kind === 'cubic') {
        inner.push(sinkAlong(seg.c1, t0), sinkAlong(seg.c2, t1));
        outer.push(shift(seg.c1), shift(seg.c2));
      }
      inner.push(sinkAlong(seg.to, tEnd));
      outer.push(shift(seg.to));
    });
    let band: Contour = { points: [...inner, ...outer.reverse()] };
    if (signedArea(band) < 0) band = reverseContour(band);
    if (Math.abs(signedArea(band)) > 1e-6) bands.push(band);
  };
  for (const c of split.contours) {
    const segs = [...segments(c)];
    const f = segs.map(faces);
    if (f.every(Boolean)) {
      // Whole contour faces the hand (cannot happen for a closed curve, but be safe).
      addRun(segs);
      continue;
    }
    const start = f.findIndex((x) => !x); // begin after a non-facing wall so runs never wrap
    let run: Segment[] = [];
    for (let k = 1; k <= segs.length; k++) {
      const i = (start + k) % segs.length;
      if (f[i]) run.push(segs[i]);
      else if (run.length) {
        addRun(run);
        run = [];
      }
    }
    if (run.length) addRun(run);
  }
  return { base: [...split.contours], bands };
};

export const compensateShadow = (g: Glyph, s: PenSettings, mmPerUnit: number): Glyph => {
  if (shadowMm(s) <= 0) return g;
  const { base, bands } = shadowBands(g, s, mmPerUnit);
  // Letter ∪ swept bands = the letter swept along the shadow (the moved copy is inside the bands).
  const contours = booleanOp(base, bands, 'union', true).contours;
  return { ...g, contours };
};

export interface WritingResult {
  /** The slot to cut (what goes into the exported font). */
  readonly glyph: Glyph;
  /** The letter the pen should write (original plus minimal thickening). */
  readonly target: Glyph;
  readonly before: PenCheck;
  readonly after: PenCheck;
  readonly maxMoveMm: number;
  readonly changed: boolean;
}

/**
 * Full pipeline for one letter: minimal thickening where the nib can't pass, then shadow
 * compensation so the ink lands on the lines, then a check of the result.
 */
export const makeWritingGlyph = (g: Glyph, s: PenSettings, mmPerUnit: number, baseline: number, topLine: number): WritingResult => {
  const lockLines = [baseline, topLine];
  const before = checkLetter(g, g, s, mmPerUnit, baseline, topLine);
  const thick = fitToPen(g, { ...s, includeShadow: false }, mmPerUnit, { mode: 'symmetric', lockLines });
  const slot = s.includeShadow ? compensateShadow(thick.glyph, s, mmPerUnit) : thick.glyph;
  const after = checkLetter(slot, thick.glyph, s, mmPerUnit, baseline, topLine);
  return { glyph: slot, target: thick.glyph, before, after, maxMoveMm: Math.max(thick.maxMoveMm, s.includeShadow ? shadowMm(s) : 0), changed: slot !== g };
};
