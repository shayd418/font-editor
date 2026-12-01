/** Conversion between generic path commands (opentype.js / SVG style) and the glyph model. */
import type { Contour, GlyphPoint } from './glyph';
import { segments } from './glyph';
import { quadToCubic } from './bezier';

export type PathCommand =
  | { type: 'M' | 'L'; x: number; y: number }
  | { type: 'Q'; x1: number; y1: number; x: number; y: number }
  | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: 'Z' };

const on = (x: number, y: number): GlyphPoint => ({ x, y, on: true });
const off = (x: number, y: number): GlyphPoint => ({ x, y, on: false });

export const commandsToContours = (commands: readonly PathCommand[]): Contour[] => {
  const contours: Contour[] = [];
  let pts: GlyphPoint[] = [];
  const flush = () => {
    if (pts.length > 1) {
      const first = pts[0], last = pts[pts.length - 1];
      if (last.on && last.x === first.x && last.y === first.y) pts.pop();
    }
    if (pts.length > 0) contours.push({ points: pts });
    pts = [];
  };
  for (const cmd of commands) {
    const prev = pts[pts.length - 1];
    switch (cmd.type) {
      case 'M':
        flush();
        pts.push(on(cmd.x, cmd.y));
        break;
      case 'L':
        pts.push(on(cmd.x, cmd.y));
        break;
      case 'Q': {
        const [c1, c2] = quadToCubic(prev, { x: cmd.x1, y: cmd.y1 }, { x: cmd.x, y: cmd.y });
        pts.push(off(c1.x, c1.y), off(c2.x, c2.y), on(cmd.x, cmd.y));
        break;
      }
      case 'C':
        pts.push(off(cmd.x1, cmd.y1), off(cmd.x2, cmd.y2), on(cmd.x, cmd.y));
        break;
      case 'Z':
        flush();
        break;
    }
  }
  flush();
  return contours;
};

export const contoursToCommands = (contours: readonly Contour[]): PathCommand[] => {
  const out: PathCommand[] = [];
  for (const c of contours) {
    if (c.points.length === 0) continue;
    const start = c.points[0];
    out.push({ type: 'M', x: start.x, y: start.y });
    for (const s of segments(c)) {
      if (s.kind === 'cubic') out.push({ type: 'C', x1: s.c1.x, y1: s.c1.y, x2: s.c2.x, y2: s.c2.y, x: s.to.x, y: s.to.y });
      else if (s.to !== start) out.push({ type: 'L', x: s.to.x, y: s.to.y });
    }
    out.push({ type: 'Z' });
  }
  return out;
};

const fmt = (n: number) => +n.toFixed(2);

/** SVG path data in font units (y-up). Used for both canvas Path2D and SVG thumbnails. */
export const contoursToSvgPath = (contours: readonly Contour[]): string =>
  contoursToCommands(contours)
    .map((c) => {
      switch (c.type) {
        case 'M':
        case 'L':
          return `${c.type}${fmt(c.x)} ${fmt(c.y)}`;
        case 'Q':
          return `Q${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x)} ${fmt(c.y)}`;
        case 'C':
          return `C${fmt(c.x1)} ${fmt(c.y1)} ${fmt(c.x2)} ${fmt(c.y2)} ${fmt(c.x)} ${fmt(c.y)}`;
        case 'Z':
          return 'Z';
      }
    })
    .join('');
