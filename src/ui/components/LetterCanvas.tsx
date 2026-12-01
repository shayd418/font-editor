/** Small static drawing of a letter with optional pen overlay, ghost and writing lines. */
import { useEffect, useRef } from 'react';
import type { Glyph } from '../../core/glyph';
import { glyphBounds } from '../../core/glyph';
import { isEmptyRect, unionRect } from '../../core/geometry';
import type { PenCheck } from '../../core/pen/penPass';
import { Viewport } from '../editor/viewport';
import { drawPen, drawGhost, drawLines } from '../editor/overlays';
import { path2DOf } from '../glyphPaths';

interface Props {
  glyph: Glyph;
  check?: PenCheck | null;
  ghost?: Glyph | null;
  lines: [number, number];
  size?: number;
}

export function LetterCanvas({ glyph, check, ghost, lines, size = 150 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const dpr = window.devicePixelRatio || 1;
    c.width = size * dpr;
    c.height = size * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    let b = glyphBounds(glyph);
    if (ghost) b = unionRect(b, glyphBounds(ghost));
    if (isEmptyRect(b)) return;
    const r = { ...b, yMin: Math.min(b.yMin, lines[0]), yMax: Math.max(b.yMax, lines[1]) };
    const v = new Viewport();
    v.fit(r, size, size, 10);
    if (check) drawPen(g, v, check);
    const cs = getComputedStyle(c);
    const p = new Path2D();
    p.addPath(path2DOf(glyph), new DOMMatrix([v.scale, 0, 0, -v.scale, v.ox, v.oy]));
    g.strokeStyle = ghost ? '#ea580c' : cs.getPropertyValue('--ink');
    g.lineWidth = ghost ? 1.5 : 1;
    g.stroke(p);
    if (ghost) drawGhost(g, v, ghost, cs.getPropertyValue('--ink'));
    drawLines(g, v, size, [[lines[0], ''], [lines[1], '']], 'rgba(225,29,72,.7)');
  }, [glyph, check, ghost, lines, size]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}
