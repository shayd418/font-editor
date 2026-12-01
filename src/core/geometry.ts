/** Pure 2D vector math. No dependencies, no side effects. */
export interface Vec {
  readonly x: number;
  readonly y: number;
}

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => vec(a.x + b.x, a.y + b.y);
export const sub = (a: Vec, b: Vec): Vec => vec(a.x - b.x, a.y - b.y);
export const scale = (a: Vec, k: number): Vec => vec(a.x * k, a.y * k);
export const lerp = (a: Vec, b: Vec, t: number): Vec => vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

export interface Rect {
  readonly xMin: number;
  readonly yMin: number;
  readonly xMax: number;
  readonly yMax: number;
}

export const EMPTY_RECT: Rect = { xMin: Infinity, yMin: Infinity, xMax: -Infinity, yMax: -Infinity };

export const isEmptyRect = (r: Rect): boolean => r.xMin > r.xMax || r.yMin > r.yMax;

export const rectFromPoints = (a: Vec, b: Vec): Rect => ({
  xMin: Math.min(a.x, b.x),
  yMin: Math.min(a.y, b.y),
  xMax: Math.max(a.x, b.x),
  yMax: Math.max(a.y, b.y),
});

export const includePoint = (r: Rect, p: Vec): Rect => ({
  xMin: Math.min(r.xMin, p.x),
  yMin: Math.min(r.yMin, p.y),
  xMax: Math.max(r.xMax, p.x),
  yMax: Math.max(r.yMax, p.y),
});

export const unionRect = (a: Rect, b: Rect): Rect => ({
  xMin: Math.min(a.xMin, b.xMin),
  yMin: Math.min(a.yMin, b.yMin),
  xMax: Math.max(a.xMax, b.xMax),
  yMax: Math.max(a.yMax, b.yMax),
});

export const rectContains = (r: Rect, p: Vec): boolean =>
  p.x >= r.xMin && p.x <= r.xMax && p.y >= r.yMin && p.y <= r.yMax;
