import { commandsToContours, contoursToCommands } from '../src/core/pathCodec';
import { cubicToQuads, quadToCubic, cubicBounds } from '../src/core/bezier';
import { translatePoints, pointKey, glyphBounds, type Glyph } from '../src/core/glyph';
import { History } from '../src/core/history';
import { FontDocument, ReplaceGlyphCommand } from '../src/core/fontDocument';

const square: Glyph = {
  index: 0,
  name: 'sq',
  unicodes: [65],
  advanceWidth: 500,
  contours: commandsToContours([
    { type: 'M', x: 0, y: 0 },
    { type: 'L', x: 100, y: 0 },
    { type: 'Q', x1: 150, y1: 50, x: 100, y: 100 },
    { type: 'L', x: 0, y: 100 },
    { type: 'Z' },
  ]),
};

describe('pathCodec', () => {
  it('converts quadratics to exact cubics and drops the closing duplicate', () => {
    const pts = square.contours[0].points;
    expect(pts.filter((p) => p.on)).toHaveLength(4);
    expect(pts.filter((p) => !p.on)).toHaveLength(2);
  });
  it('round-trips commands', () => {
    const again = commandsToContours(contoursToCommands(square.contours));
    expect(again).toEqual(square.contours);
  });
  it('handles a curve that closes the contour', () => {
    const c = commandsToContours([
      { type: 'M', x: 0, y: 0 },
      { type: 'L', x: 10, y: 0 },
      { type: 'C', x1: 10, y1: 10, x2: 0, y2: 10, x: 0, y: 0 },
      { type: 'Z' },
    ]);
    expect(c[0].points.map((p) => p.on)).toEqual([true, true, false, false]);
    const cmds = contoursToCommands(c);
    expect(cmds.map((x) => x.type)).toEqual(['M', 'L', 'C', 'Z']);
  });
});

describe('bezier', () => {
  it('converts an elevated quadratic back into one exact quadratic', () => {
    const p0 = { x: 0, y: 0 }, q = { x: 50, y: 100 }, p2 = { x: 100, y: 0 };
    const [c1, c2] = quadToCubic(p0, q, p2);
    const quads = cubicToQuads(p0, c1, c2, p2);
    expect(quads).toHaveLength(1);
    expect(quads[0][0].x).toBeCloseTo(50);
    expect(quads[0][0].y).toBeCloseTo(100);
  });
  it('splits a real cubic into several quadratics', () => {
    expect(cubicToQuads({ x: 0, y: 0 }, { x: 0, y: 500 }, { x: 500, y: -500 }, { x: 500, y: 0 }).length).toBeGreaterThan(1);
  });
  it('computes exact cubic bounds', () => {
    const b = cubicBounds({ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }, { x: 100, y: 0 });
    expect(b.yMax).toBeCloseTo(75);
  });
});

describe('glyph editing', () => {
  it('moving an on-curve point drags its handles', () => {
    // point 1 (100,0) is followed by a control point
    const moved = translatePoints(square, new Set([pointKey({ contour: 0, point: 1 })]), 10, 0);
    expect(moved.contours[0].points[1].x).toBe(110);
    expect(moved.contours[0].points[2].x).toBeCloseTo(square.contours[0].points[2].x + 10);
    expect(moved.contours[0].points[0]).toBe(square.contours[0].points[0]);
  });
  it('bounds include curve extremes', () => {
    expect(glyphBounds(square).xMax).toBeCloseTo(125);
  });
});

describe('history', () => {
  it('undoes and redoes glyph replacements and tracks modification', () => {
    const doc = new FontDocument({
      info: { familyName: 'T', styleName: 'R', unitsPerEm: 1000, ascender: 800, descender: -200 },
      glyphs: [square],
      source: { fileName: 't', flavor: 'truetype', tables: new Map() },
    });
    const h = new History();
    const after = translatePoints(square, new Set(['0:0']), 5, 5);
    h.run(new ReplaceGlyphCommand(doc, square, after, 'move'));
    expect(doc.isModified(0)).toBe(true);
    h.undo();
    expect(doc.isModified(0)).toBe(false);
    h.redo();
    expect(doc.glyph(0)).toBe(after);
    expect(h.canRedo).toBe(false);
  });
});
