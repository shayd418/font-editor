/** Draws the glyph scene onto a canvas. Pure function of its inputs. */
import type { Glyph } from '../../core/glyph';
import { pointKey } from '../../core/glyph';
import type { FontInfo } from '../../core/fontDocument';
import type { Viewport } from './viewport';
import { path2DOf } from '../glyphPaths';

export interface Theme {
  bg: string;
  grid: string;
  metric: string;
  metricText: string;
  fill: string;
  stroke: string;
  handleLine: string;
  point: string;
  pointFill: string;
  selected: string;
  hover: string;
}

export const readTheme = (el: Element): Theme => {
  const cs = getComputedStyle(el);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: v('--canvas'),
    grid: v('--grid'),
    metric: v('--metric'),
    metricText: v('--muted'),
    fill: v('--glyph-fill'),
    stroke: v('--ink'),
    handleLine: v('--handle-line'),
    point: v('--ink'),
    pointFill: v('--canvas'),
    selected: v('--accent'),
    hover: v('--accent-soft'),
  };
};

export interface Scene {
  glyph: Glyph;
  info: FontInfo;
  view: Viewport;
  selection: ReadonlySet<string>;
  hover: string | null;
  theme: Theme;
  handleSize: number;
  showFill: boolean;
  /** Drawn between the metric lines and the glyph (e.g. the pen simulation). */
  underlay?: () => void;
}

export const drawScene = (g: CanvasRenderingContext2D, w: number, h: number, s: Scene): void => {
  const { view, info, glyph, theme: t } = s;
  g.fillStyle = t.bg;
  g.fillRect(0, 0, w, h);

  // Metric lines
  const metrics: Array<[string, number | undefined]> = [
    ['עולה', info.ascender],
    ['גובה גדולות', info.capHeight],
    ['גובה x', info.xHeight],
    ['קו בסיס', 0],
    ['יורד', info.descender],
  ];
  g.font = '11px Heebo, system-ui, sans-serif';
  g.textBaseline = 'bottom';
  const x0 = view.toScreen({ x: 0, y: 0 }).x;
  const x1 = view.toScreen({ x: glyph.advanceWidth, y: 0 }).x;
  g.fillStyle = t.grid;
  g.fillRect(x0, 0, x1 - x0, h);
  for (const [label, y] of metrics) {
    if (y === undefined) continue;
    const sy = Math.round(view.toScreen({ x: 0, y }).y) + 0.5;
    g.strokeStyle = t.metric;
    g.lineWidth = y === 0 ? 1.5 : 1;
    g.beginPath();
    g.moveTo(0, sy);
    g.lineTo(w, sy);
    g.stroke();
    g.fillStyle = t.metricText;
    g.textAlign = 'right';
    g.fillText(`${label} ${y}`, w - 8, sy - 2);
  }
  g.strokeStyle = t.metric;
  g.lineWidth = 1;
  for (const x of [x0, x1]) {
    g.beginPath();
    g.moveTo(Math.round(x) + 0.5, 0);
    g.lineTo(Math.round(x) + 0.5, h);
    g.stroke();
  }

  s.underlay?.();

  // Outline in screen space via transform
  g.save();
  g.setTransform(g.getTransform().multiply(new DOMMatrix([view.scale, 0, 0, -view.scale, view.ox, view.oy])));
  const path = path2DOf(glyph);
  if (s.showFill) {
    g.fillStyle = t.fill;
    g.fill(path, 'nonzero');
  }
  g.restore();
  g.save();
  g.lineWidth = 1.25;
  g.strokeStyle = t.stroke;
  const m = new DOMMatrix([view.scale, 0, 0, -view.scale, view.ox, view.oy]);
  const p2 = new Path2D();
  p2.addPath(path, m);
  g.stroke(p2);
  g.restore();

  // Handle lines (control point ↔ its on-curve neighbour)
  g.strokeStyle = t.handleLine;
  g.lineWidth = 1;
  g.beginPath();
  for (const c of glyph.contours) {
    const n = c.points.length;
    c.points.forEach((p, i) => {
      if (p.on) return;
      const prev = c.points[(i - 1 + n) % n], next = c.points[(i + 1) % n];
      const anchor = prev.on ? prev : next.on ? next : null;
      if (!anchor) return;
      const a = view.toScreen(anchor), b = view.toScreen(p);
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
    });
  }
  g.stroke();

  // Points: squares on the outline, circles for curve handles
  const hs = s.handleSize;
  glyph.contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      const key = pointKey({ contour: ci, point: pi });
      const sp = view.toScreen(p);
      const selected = s.selection.has(key);
      const size = p.on ? hs : hs * 0.8;
      g.beginPath();
      if (p.on) g.rect(Math.round(sp.x - size / 2) + 0.5, Math.round(sp.y - size / 2) + 0.5, size, size);
      else g.arc(sp.x, sp.y, size / 2, 0, Math.PI * 2);
      if (key === s.hover && !selected) {
        g.fillStyle = t.hover;
        g.fill();
      }
      g.fillStyle = selected ? t.selected : t.pointFill;
      if (selected || key !== s.hover) g.fill();
      g.lineWidth = 1.25;
      g.strokeStyle = selected ? t.selected : t.point;
      g.stroke();
    }),
  );
};
