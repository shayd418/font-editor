/** Canvas overlays: dimensions, the selected target, the pen simulation and comparison ghosts. */
import { type Vec, vec, lerp, add, scale } from '../../core/geometry';
import { type Glyph, getSegment } from '../../core/glyph';
import type { Target } from '../../core/actions';
import type { Dimensions } from '../../core/measure';
import type { Chord } from '../../core/outline';
import type { Raster } from '../../core/pen/raster';
import type { PenCheck } from '../../core/pen/penPass';
import type { Viewport } from './viewport';
import { path2DOf } from '../glyphPaths';

export type Fmt = (units: number) => string;

const pill = (g: CanvasRenderingContext2D, p: Vec, text: string, bg: string, fg: string) => {
  g.font = '600 11px Heebo, system-ui, sans-serif';
  const w = g.measureText(text).width + 8;
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(p.x - w / 2, p.y - 8, w, 16, 4);
  g.fill();
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, p.x, p.y + 0.5);
};

const dimLine = (g: CanvasRenderingContext2D, a: Vec, b: Vec, color: string, width = 1) => {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
  const d = vec(b.x - a.x, b.y - a.y);
  const l = Math.hypot(d.x, d.y) || 1;
  const n = vec(-d.y / l * 4, d.x / l * 4);
  for (const p of [a, b]) {
    g.beginPath();
    g.moveTo(p.x - n.x, p.y - n.y);
    g.lineTo(p.x + n.x, p.y + n.y);
    g.stroke();
  }
};

export const drawDimensions = (g: CanvasRenderingContext2D, view: Viewport, dims: Dimensions, show: { lengths: boolean; spans: boolean }, fmt: Fmt) => {
  if (show.spans) {
    for (const s of dims.spans) {
      const a = view.toScreen(s.a), b = view.toScreen(s.b);
      if (Math.hypot(a.x - b.x, a.y - b.y) < 14) continue;
      const color = s.kind === 'stroke' ? 'rgba(234, 88, 12, 0.9)' : 'rgba(13, 148, 136, 0.9)';
      dimLine(g, a, b, color);
      pill(g, lerp(a, b, 0.5), fmt(s.length), color, '#fff');
    }
  }
  if (show.lengths) {
    for (const l of dims.lengths) {
      const screenLen = l.length * view.scale;
      if (screenLen < 36) continue;
      const p = view.toScreen(add(l.mid, scale(l.outward, 14 / view.scale)));
      pill(g, p, fmt(l.length), 'rgba(18, 20, 24, 0.78)', '#fff');
    }
  }
};

export const drawSpan = (g: CanvasRenderingContext2D, view: Viewport, s: Chord, fmt: Fmt, accent: string) => {
  const a = view.toScreen(s.a), b = view.toScreen(s.b);
  dimLine(g, a, b, accent, 2);
  for (const p of [a, b]) {
    g.fillStyle = accent;
    g.beginPath();
    g.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    g.fill();
  }
  pill(g, add(lerp(a, b, 0.5), vec(0, -14)), `${s.kind === 'stroke' ? 'עובי' : 'רווח'} ${fmt(s.length)}`, accent, '#fff');
};

export const drawTarget = (g: CanvasRenderingContext2D, view: Viewport, glyph: Glyph, t: Target | null, fmt: Fmt, accent: string) => {
  if (!t) return;
  if (t.kind === 'span') {
    // highlight the two sides
    for (const ref of [t.span.refA, t.span.refB]) strokeSegment(g, view, glyph, ref, accent, 3);
    drawSpan(g, view, t.span, fmt, accent);
  } else if (t.kind === 'segment') strokeSegment(g, view, glyph, t.ref, accent, 4);
};

const strokeSegment = (g: CanvasRenderingContext2D, view: Viewport, glyph: Glyph, ref: { contour: number; start: number }, color: string, width: number) => {
  const s = getSegment(glyph, ref);
  if (!s) return;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.globalAlpha = 0.85;
  g.beginPath();
  const p0 = view.toScreen(s.from);
  g.moveTo(p0.x, p0.y);
  if (s.kind === 'line') {
    const p1 = view.toScreen(s.to);
    g.lineTo(p1.x, p1.y);
  } else {
    const [c1, c2, p1] = [s.c1, s.c2, s.to].map((p) => view.toScreen(p));
    g.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p1.x, p1.y);
  }
  g.stroke();
  g.restore();
};

/** Pen overlay image: purple = fix, grey = info, blue = ink actually written. */
const penImages = new WeakMap<PenCheck, HTMLCanvasElement>();
export const penImage = (c: PenCheck, showInk: boolean): HTMLCanvasElement => {
  let canvas = penImages.get(c);
  if (canvas) return canvas;
  const r: Raster = c.nib.raster;
  canvas = document.createElement('canvas');
  canvas.width = r.w;
  canvas.height = r.h;
  const img = new ImageData(r.w, r.h);
  // ink raster can differ in size from nib raster when the shadow is off; both use the same bounds
  for (let i = 0; i < r.w * r.h; i++) {
    const m = c.nib.marks[i];
    let col: number[] | null = null;
    if (m === 1) col = [147, 51, 234, 235];
    else if (m === 2) col = [148, 148, 148, 190];
    else if (showInk && c.ink.written[i]) col = [37, 99, 235, 120];
    if (col) img.data.set(col, i * 4);
  }
  canvas.getContext('2d')!.putImageData(img, 0, 0);
  penImages.set(c, canvas);
  return canvas;
};

export const drawPen = (g: CanvasRenderingContext2D, view: Viewport, c: PenCheck) => {
  const r = c.nib.raster;
  const img = penImage(c, true);
  const tl = view.toScreen({ x: r.x0, y: r.yTop });
  g.save();
  g.imageSmoothingEnabled = false;
  g.drawImage(img, tl.x, tl.y, r.w * r.unitsPerPx * view.scale, r.h * r.unitsPerPx * view.scale);
  g.restore();
};

export const drawGhost = (g: CanvasRenderingContext2D, view: Viewport, ghost: Glyph, color: string) => {
  const p = new Path2D();
  p.addPath(path2DOf(ghost), new DOMMatrix([view.scale, 0, 0, -view.scale, view.ox, view.oy]));
  g.save();
  g.strokeStyle = color;
  g.setLineDash([5, 4]);
  g.lineWidth = 1.25;
  g.stroke(p);
  g.restore();
};

export const drawLines = (g: CanvasRenderingContext2D, view: Viewport, w: number, lines: Array<[number, string]>, color: string) => {
  g.save();
  g.strokeStyle = color;
  g.setLineDash([7, 4]);
  g.lineWidth = 1.5;
  g.font = '600 11px Heebo, system-ui, sans-serif';
  g.fillStyle = color;
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  for (const [y, label] of lines) {
    const sy = view.toScreen({ x: 0, y }).y;
    g.beginPath();
    g.moveTo(0, sy);
    g.lineTo(w, sy);
    g.stroke();
    g.fillText(label, 8, sy - 3);
  }
  g.restore();
};
