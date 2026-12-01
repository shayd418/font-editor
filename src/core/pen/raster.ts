/** Binary raster utilities: scanline fill (nonzero), distance transform, directional morphology. */
import type { Glyph } from '../glyph';
import { OutlineIndex } from '../outline';
import type { Rect } from '../geometry';

export interface Raster {
  readonly w: number;
  readonly h: number;
  /** 1 = ink */
  readonly data: Uint8Array;
  /** Font units per pixel. */
  readonly unitsPerPx: number;
  /** Font-space position of pixel (0,0)'s centre: x0 + (i+0.5)*u, y0top - (j+0.5)*u */
  readonly x0: number;
  readonly yTop: number;
}

export const rasterize = (g: Pick<Glyph, 'contours'>, bounds: Rect, unitsPerPx: number, pad: number): Raster => {
  const x0 = bounds.xMin - pad * unitsPerPx;
  const yTop = bounds.yMax + pad * unitsPerPx;
  const w = Math.max(1, Math.ceil((bounds.xMax - bounds.xMin) / unitsPerPx) + pad * 2);
  const h = Math.max(1, Math.ceil((bounds.yMax - bounds.yMin) / unitsPerPx) + pad * 2);
  return rasterizeOnGrid(g, { w, h, x0, yTop, unitsPerPx });
};

/** Rasterize onto an existing grid, so two shapes can be compared pixel by pixel. */
export const rasterizeOnGrid = (g: Pick<Glyph, 'contours'>, grid: Pick<Raster, 'w' | 'h' | 'x0' | 'yTop' | 'unitsPerPx'>): Raster => {
  const { w, h, x0, yTop, unitsPerPx } = grid;
  const data = new Uint8Array(w * h);
  const edges = new OutlineIndex(g, Math.max(1, unitsPerPx)).edges;
  const xs: Array<[number, number]> = [];
  for (let j = 0; j < h; j++) {
    const y = yTop - (j + 0.5) * unitsPerPx;
    xs.length = 0;
    for (const { a, b } of edges) {
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
        xs.push([x, b.y > a.y ? 1 : -1]);
      }
    }
    xs.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let k = 0; k < xs.length; k++) {
      const prev = wind;
      wind += xs[k][1];
      if (prev !== 0 && k > 0) {
        const from = Math.max(0, Math.ceil((xs[k - 1][0] - x0) / unitsPerPx - 0.5));
        const to = Math.min(w - 1, Math.floor((xs[k][0] - x0) / unitsPerPx - 0.5));
        for (let i = from; i <= to; i++) data[j * w + i] = 1;
      }
    }
  }
  return { w, h, data, unitsPerPx, x0, yTop };
};

export const pixelToFont = (r: Raster, i: number, j: number) => ({ x: r.x0 + (i + 0.5) * r.unitsPerPx, y: r.yTop - (j + 0.5) * r.unitsPerPx });

/** Squared Euclidean distance (in px²) from every pixel to the nearest pixel where `target` is 1. */
export const distanceTransform = (w: number, h: number, target: Uint8Array): Float64Array => {
  const INF = 1e20;
  const f = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) f[i] = target[i] ? 0 : INF;
  const n = Math.max(w, h);
  const d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), tmp = new Float64Array(n);
  const pass = (len: number, get: (k: number) => number, set: (k: number, val: number) => void) => {
    for (let q = 0; q < len; q++) tmp[q] = get(q);
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (tmp[q] + q * q - (tmp[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (tmp[q] + q * q - (tmp[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + tmp[v[k]];
    }
    for (let q = 0; q < len; q++) set(q, d[q]);
  };
  for (let x = 0; x < w; x++) pass(h, (k) => f[k * w + x], (k, val) => (f[k * w + x] = val));
  for (let y = 0; y < h; y++) pass(w, (k) => f[y * w + k], (k, val) => (f[y * w + k] = val));
  return f;
};

/** Erode by a disk of radius r px (keep pixels at least r from background). */
export const erodeDisk = (w: number, h: number, m: Uint8Array, r: number): Uint8Array => {
  if (r <= 0) return m.slice();
  const bg = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bg[i] = m[i] ? 0 : 1;
  const d = distanceTransform(w, h, bg);
  const out = new Uint8Array(w * h);
  const r2 = r * r;
  for (let i = 0; i < w * h; i++) out[i] = m[i] && d[i] >= r2 ? 1 : 0;
  return out;
};

export const dilateDisk = (w: number, h: number, m: Uint8Array, r: number): Uint8Array => {
  if (r <= 0) return m.slice();
  const d = distanceTransform(w, h, m);
  const out = new Uint8Array(w * h);
  const r2 = r * r;
  for (let i = 0; i < w * h; i++) out[i] = d[i] <= r2 ? 1 : 0;
  return out;
};

/** Pixel offsets along a centred segment of length len px in direction (dx, dy) (screen y down). */
const segmentOffsets = (len: number, dx: number, dy: number, centred: boolean): Array<[number, number]> => {
  const steps = Math.max(0, Math.round(len));
  const out: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (let k = 0; k <= steps; k++) {
    const t = steps === 0 ? 0 : k / steps - (centred ? 0.5 : 0);
    const o: [number, number] = [Math.round(dx * len * t), Math.round(dy * len * t)];
    const key = o.join(',');
    if (!seen.has(key)) {
      seen.add(key);
      out.push(o);
    }
  }
  return out;
};

/** Erode (all) or dilate (any) by a line segment, centred or running from the origin along (dx, dy). */
export const morphSegment = (w: number, h: number, m: Uint8Array, len: number, dx: number, dy: number, erode: boolean, centred = true): Uint8Array => {
  if (len < 1) return m.slice();
  const offs = segmentOffsets(len, dx, dy, centred);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = erode ? 1 : 0;
      for (const [ox, oy] of offs) {
        const sx = x + (erode ? ox : -ox), sy = y + (erode ? oy : -oy);
        const inside = sx >= 0 && sy >= 0 && sx < w && sy < h ? m[sy * w + sx] : 0;
        if (erode && !inside) {
          v = 0;
          break;
        }
        if (!erode && inside) {
          v = 1;
          break;
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
};

/** Connected components (4-connected) of pixels where mask is 1. Returns labels (0 = none) and count. */
export const label = (w: number, h: number, m: Uint8Array): { labels: Int32Array; count: number } => {
  const labels = new Int32Array(w * h);
  let count = 0;
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || labels[i]) continue;
    count++;
    labels[i] = count;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w, y = (p - x) / w;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) {
        if (q >= 0 && m[q] && !labels[q]) {
          labels[q] = count;
          stack.push(q);
        }
      }
    }
  }
  return { labels, count };
};
