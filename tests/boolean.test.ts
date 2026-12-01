import { booleanOp, removeOverlaps } from '../src/core/boolean';
import { glyphBounds, type Contour, type Glyph } from '../src/core/glyph';
import { OutlineIndex } from '../src/core/outline';

const rect = (x0: number, y0: number, x1: number, y1: number, cw = true): Contour => {
  const pts = [
    { x: x0, y: y0, on: true },
    { x: x0, y: y1, on: true },
    { x: x1, y: y1, on: true },
    { x: x1, y: y0, on: true },
  ];
  return { points: cw ? pts : pts.reverse() };
};
const circle = (cx: number, cy: number, r: number): Contour => {
  const k = 0.5523 * r;
  const P = (x: number, y: number, on: boolean) => ({ x: cx + x, y: cy + y, on });
  return {
    points: [P(r, 0, true), P(r, -k, false), P(k, -r, false), P(0, -r, true), P(-k, -r, false), P(-r, -k, false), P(-r, 0, true), P(-r, k, false), P(-k, r, false), P(0, r, true), P(k, r, false), P(r, k, false)],
  };
};
const glyph = (contours: Contour[]): Glyph => ({ index: 0, name: 't', unicodes: [], advanceWidth: 0, contours });

describe('boolean', () => {
  it('merges two overlapping squares into one contour', () => {
    const g = removeOverlaps(glyph([rect(0, 0, 100, 100), rect(50, 50, 150, 150)]));
    expect(g.contours).toHaveLength(1);
    expect(g.contours[0].points).toHaveLength(8);
    const ix = new OutlineIndex(g);
    expect(ix.filled({ x: 75, y: 75 })).toBe(true);
    expect(ix.filled({ x: 25, y: 125 })).toBe(false);
  });
  it('merges squares that only touch along an edge', () => {
    const g = removeOverlaps(glyph([rect(0, 0, 100, 100), rect(100, 0, 200, 100)]));
    expect(g.contours).toHaveLength(1);
    expect(g.contours[0].points).toHaveLength(4);
  });
  it('merges two circles and keeps curves', () => {
    const g = removeOverlaps(glyph([circle(0, 0, 100), circle(120, 0, 100)]));
    expect(g.contours).toHaveLength(1);
    expect(g.contours[0].points.some((p) => !p.on)).toBe(true);
    const b = glyphBounds(g);
    expect(b.xMin).toBeCloseTo(-100, 0);
    expect(b.xMax).toBeCloseTo(220, 0);
  });
  it('leaves separate shapes untouched', () => {
    const src = glyph([rect(0, 0, 10, 10), rect(20, 0, 30, 10)]);
    expect(removeOverlaps(src)).toBe(src);
  });
  it('subtracts a strip to cut a bridge through a ring', () => {
    const ring = [rect(0, 0, 100, 100), rect(20, 20, 80, 80, false)];
    const r = booleanOp(ring, [rect(45, -5, 55, 105)], 'subtract');
    expect(r.contours).toHaveLength(2);
    const ix = new OutlineIndex({ contours: r.contours });
    expect(ix.filled({ x: 50, y: 10 })).toBe(false);
    expect(ix.filled({ x: 10, y: 50 })).toBe(true);
  });
});
