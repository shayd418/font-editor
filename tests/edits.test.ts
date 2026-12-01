import { roundCorner, squareSegment, straightenSegment, curveSegment, lengthenSegment, widenSpan, roundPoints } from '../src/core/edits';
import { glyphBounds, type Glyph, segments } from '../src/core/glyph';
import { OutlineIndex, chordAt } from '../src/core/outline';
import { measureGlyph } from '../src/core/measure';

const box = (): Glyph => ({
  index: 0, name: 'b', unicodes: [], advanceWidth: 300,
  contours: [{ points: [
    { x: 0, y: 0, on: true }, { x: 0, y: 200, on: true }, { x: 100, y: 200, on: true }, { x: 100, y: 0, on: true },
  ] }],
});

describe('edits', () => {
  it('rounds a corner with a cubic and keeps the outline closed', () => {
    const g = roundCorner(box(), { contour: 0, point: 1 }, 30);
    const pts = g.contours[0].points;
    expect(pts.filter((p) => !p.on)).toHaveLength(2);
    expect(pts.some((p) => p.on && p.x === 0 && p.y === 170)).toBe(true);
    expect(pts.some((p) => p.on && p.x === 30 && p.y === 200)).toBe(true);
    expect([...segments(g.contours[0])].filter((s) => s.kind === 'cubic')).toHaveLength(1);
  });
  it('squares a rounded corner back to a sharp corner', () => {
    const rounded = roundCorner(box(), { contour: 0, point: 1 }, 30);
    const cubic = [...segments(rounded.contours[0])].find((s) => s.kind === 'cubic')!;
    const sq = squareSegment(rounded, { contour: 0, start: cubic.idx[0] });
    expect(sq.contours[0].points).toHaveLength(4);
    expect(sq.contours[0].points.some((p) => Math.abs(p.x) < 1e-9 && Math.abs(p.y - 200) < 1e-9)).toBe(true);
  });
  it('curves and straightens a line', () => {
    const c = curveSegment(box(), { contour: 0, start: 1 }, 20);
    expect(glyphBounds(c).yMax).toBeCloseTo(220, 0);
    expect(straightenSegment(c, { contour: 0, start: 1 }).contours[0].points).toHaveLength(4);
  });
  it('lengthens a line from one end', () => {
    const g = lengthenSegment(box(), { contour: 0, start: 0 }, 50, 'end');
    expect(glyphBounds(g).yMax).toBe(250);
  });
  it('widens a stroke measured by a chord', () => {
    const g = box();
    const ch = chordAt(new OutlineIndex(g), { x: 50, y: 100 })!;
    expect(ch.kind).toBe('stroke');
    expect(ch.length).toBeCloseTo(100, 0);
    const w = widenSpan(g, ch, 40);
    const b = glyphBounds(w);
    expect(b.xMax - b.xMin).toBeCloseTo(140, 0);
  });
  it('rounds several selected corners', () => {
    const g = roundPoints(box(), new Set(['0:0', '0:1', '0:2', '0:3']), 20);
    expect(g.contours[0].points.filter((p) => !p.on)).toHaveLength(8);
  });
  it('measures lengths and thickness between parallel edges', () => {
    const d = measureGlyph(box(), 500);
    expect(d.lengths.map((l) => Math.round(l.length)).sort()).toEqual([100, 100, 200, 200]);
    expect(d.spans.some((s) => s.kind === 'stroke' && Math.round(s.length) === 100)).toBe(true);
  });
});

import { parseCommand } from '../src/core/actions';
describe('commands', () => {
  const span = { kind: 'span' as const, span: chordAt(new OutlineIndex(box()), { x: 50, y: 100 })! };
  it('parses Hebrew commands', () => {
    const c = parseCommand('הרחב ב־20', span);
    expect(typeof c).not.toBe('string');
    if (typeof c !== 'string') {
      expect(c.action.id).toBe('widen');
      expect(c.params.amount).toBe(20);
    }
    const m = parseCommand('הזז שמאלה 10', span);
    if (typeof m !== 'string') expect([m.params.dx, m.params.dy]).toEqual([-10, 0]);
    const w = parseCommand('רוחב 40 צד ראשון', span);
    if (typeof w !== 'string') {
      expect(w.action.id).toBe('setWidth');
      expect(w.choices.mode).toBe('a');
      const g = w.action.apply(box(), span, w.params, w.choices);
      expect(glyphBounds(g).xMin).toBeCloseTo(60, 0);
    }
  });
  it('explains what is wrong', () => {
    expect(parseCommand('עגל 10', span)).toMatch(/קטע/);
    expect(parseCommand('שלום', span)).toMatch(/לא הבנתי/);
  });
});
