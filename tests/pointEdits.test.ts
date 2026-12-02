import { insertPoint, deletePoints, cutAcross } from '../src/core/pointEdits';
import { chordAt, OutlineIndex } from '../src/core/outline';
import { glyphBounds, type Glyph } from '../src/core/glyph';
import { rasterize } from '../src/core/pen/raster';

const G = (contours: Array<Array<[number, number, boolean?]>>): Glyph =>
  ({ index: 0, name: 't', unicodes: [], advanceWidth: 600, contours: contours.map((c) => ({ points: c.map(([x, y, o = true]) => ({ x, y, on: o })) })) }) as unknown as Glyph;
const ink = (g: Glyph, b = glyphBounds(g)) => rasterize(g, b, 2, 2).data.reduce((n, v) => n + (v ? 1 : 0), 0);

describe('squares on lines', () => {
  const box = G([[[0, 0], [400, 0], [400, 100], [0, 100]]]);
  it('adds a square on a straight line without changing the shape', () => {
    const r = insertPoint(box, { contour: 0, start: 0 }, 0.25)!;
    expect(r.glyph.contours[0].points).toHaveLength(5);
    expect(r.glyph.contours[0].points[1]).toMatchObject({ x: 100, y: 0, on: true });
    expect(r.key).toBe('0:1');
  });
  it('adds a square on a curve without changing the shape', () => {
    const curvy = G([[[0, 0], [100, 150, false], [300, 150, false], [400, 0], [400, -100], [0, -100]]]);
    const r = insertPoint(curvy, { contour: 0, start: 0 }, 0.5)!;
    expect(r.glyph.contours[0].points.filter((p) => p.on)).toHaveLength(5);
    expect(Math.abs(ink(r.glyph, glyphBounds(curvy)) - ink(curvy)) / ink(curvy)).toBeLessThan(0.002);
  });
  it('deleting the added square joins the two lines back into one', () => {
    const r = insertPoint(box, { contour: 0, start: 0 }, 0.5)!;
    const back = deletePoints(r.glyph, new Set([r.key]));
    expect(back.contours[0].points).toEqual(box.contours[0].points);
  });
  it('deleting a square between two curves keeps one curve', () => {
    const curvy = G([[[0, 0], [100, 150, false], [300, 150, false], [400, 0], [400, -100], [0, -100]]]);
    const r = insertPoint(curvy, { contour: 0, start: 0 }, 0.5)!;
    const back = deletePoints(r.glyph, new Set([r.key]));
    expect(back.contours[0].points.filter((p) => !p.on)).toHaveLength(2);
    expect(back.contours[0].points.filter((p) => p.on)).toHaveLength(4);
  });
  it('a contour keeps at least 3 squares', () => {
    const tri = G([[[0, 0], [100, 0], [50, 80]]]);
    expect(deletePoints(tri, new Set(['0:0'])).contours[0].points).toHaveLength(3);
  });
});

describe('cutting a stroke (stencil bridge)', () => {
  it('cuts a vertical bar into two pieces', () => {
    const bar = G([[[0, 0], [60, 0], [60, 400], [0, 400]]]);
    const span = chordAt(new OutlineIndex(bar, 4), { x: 30, y: 200 }, 500)!;
    expect(span.kind).toBe('stroke');
    const cut = cutAcross(bar, span, 20);
    expect(cut.contours).toHaveLength(2);
    expect(ink(bar) - ink(cut, glyphBounds(bar))).toBeGreaterThan(0);
  });
});
