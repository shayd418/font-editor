/**
 * Dragging one point: snap onto another point (they join), straighten lines to
 * 0°/90° when close, and report the angle of each straight line touching the point.
 */
import { type Vec, vec, dist } from './geometry';
import { type Glyph, type Contour, parsePointKey, pointKey } from './glyph';

export interface LineAngle {
  readonly from: Vec;
  readonly to: Vec;
  /** Direction of the line, 0–180° from horizontal. */
  readonly deg: number;
  /** Exactly horizontal or vertical. */
  readonly straight: boolean;
}

export interface DragSnap {
  readonly pos: Vec;
  /** The point it landed on (they will join on release). */
  readonly onto: string | null;
  readonly angles: readonly LineAngle[];
}

interface Neighbor {
  readonly index: number;
  /** Walking direction from the point to this neighbour (+1 forward, -1 backward). */
  readonly dir: 1 | -1;
  /** A straight line connects the two points (no handles in between). */
  readonly line: boolean;
}

/** The previous and next on-curve points of point i in a closed contour. */
export const onNeighbors = (c: Contour, i: number): Neighbor[] => {
  const n = c.points.length;
  const out: Neighbor[] = [];
  for (const dir of [-1, 1] as const) {
    let j = i, offs = 0;
    for (let k = 0; k < n; k++) {
      j = (j + dir + n) % n;
      if (c.points[j].on) break;
      offs++;
    }
    if (j !== i && c.points[j].on) out.push({ index: j, dir, line: offs === 0 });
  }
  return out;
};

/** Slope shown to the user: 0° = horizontal, 90° = vertical. */
export const slopeDegrees = (deg: number): number => Math.min(deg, 180 - deg);

/** Angle of a line, 0–180°. */
export const lineDegrees = (a: Vec, b: Vec): number => {
  const d = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return ((d % 180) + 180) % 180;
};

const isStraight = (deg: number) => Math.min(deg % 90, 90 - (deg % 90)) < 1e-6;

/**
 * Where a dragged on-curve point should go. `snapFont` is the snapping distance in font units
 * (for points) and `snapDeg` the angle tolerance for straightening.
 */
export const snapPointDrag = (g: Glyph, key: string, raw: Vec, snapFont: number, snapDeg = 3): DragSnap => {
  const ref = parsePointKey(key);
  const c = g.contours[ref.contour];
  const neighbors = onNeighbors(c, ref.point);

  // 1. Onto another on-curve point.
  let onto: string | null = null;
  let pos = raw;
  let best = snapFont;
  g.contours.forEach((cc, ci) =>
    cc.points.forEach((p, pi) => {
      if (!p.on || (ci === ref.contour && pi === ref.point)) return;
      const d = dist(p, raw);
      if (d < best) {
        best = d;
        onto = pointKey({ contour: ci, point: pi });
        pos = vec(p.x, p.y);
      }
    }),
  );

  // 2. Straighten nearly horizontal / vertical lines.
  if (!onto) {
    let x = raw.x, y = raw.y;
    for (const nb of neighbors) {
      if (!nb.line) continue;
      const q = c.points[nb.index];
      const deg = lineDegrees(q, raw);
      const offH = Math.min(deg, 180 - deg); // distance from horizontal
      const offV = Math.abs(deg - 90);
      if (offH < snapDeg) y = q.y;
      else if (offV < snapDeg) x = q.x;
    }
    pos = vec(x, y);
  }

  const angles = neighbors
    .filter((nb) => nb.line)
    .map((nb) => {
      const q = c.points[nb.index];
      const deg = lineDegrees(q, pos);
      return { from: vec(q.x, q.y), to: pos, deg, straight: isStraight(deg) && dist(q, pos) > 0 };
    });
  return { pos, onto, angles };
};

/**
 * After a drop: if the point now sits on a neighbouring on-curve point of its contour,
 * the two become one (the dropped point and any handles between them are removed).
 */
export const joinIfTouching = (g: Glyph, key: string, tol = 0.5): Glyph => {
  const ref = parsePointKey(key);
  const c = g.contours[ref.contour];
  const p = c.points[ref.point];
  if (!p?.on || c.points.filter((q) => q.on).length <= 3) return g;
  for (const nb of onNeighbors(c, ref.point)) {
    if (dist(c.points[nb.index], p) > tol) continue;
    // Remove the dropped point and the handles between it and the neighbour.
    const n = c.points.length;
    const drop = new Set<number>([ref.point]);
    const dir = nb.dir;
    for (let j = (ref.point + dir + n) % n; j !== nb.index; j = (j + dir + n) % n) drop.add(j);
    const points = c.points.filter((_, i) => !drop.has(i));
    return { ...g, contours: g.contours.map((cc, i) => (i === ref.contour ? { points } : cc)) };
  }
  return g;
};
