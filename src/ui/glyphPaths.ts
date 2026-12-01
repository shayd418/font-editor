/** Cached path data per glyph object (glyphs are immutable, so identity is the cache key). */
import type { Glyph } from '../core/glyph';
import { contoursToSvgPath } from '../core/pathCodec';

const svgCache = new WeakMap<Glyph, string>();
const path2dCache = new WeakMap<Glyph, Path2D>();

export const svgPathOf = (g: Glyph): string => {
  let d = svgCache.get(g);
  if (d === undefined) svgCache.set(g, (d = contoursToSvgPath(g.contours)));
  return d;
};

export const path2DOf = (g: Glyph): Path2D => {
  let p = path2dCache.get(g);
  if (!p) path2dCache.set(g, (p = new Path2D(svgPathOf(g))));
  return p;
};

export const charLabel = (g: Glyph): string => (g.unicodes.length ? String.fromCodePoint(g.unicodes[0]) : '');
export const unicodeLabel = (g: Glyph): string =>
  g.unicodes.length ? `U+${g.unicodes[0].toString(16).toUpperCase().padStart(4, '0')}` : '';
