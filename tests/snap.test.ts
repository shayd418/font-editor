import { snapPointDrag, joinIfTouching, lineDegrees } from '../src/core/snap';
import type { Glyph } from '../src/core/glyph';

const sq = (pts: Array<[number, number]>): Glyph =>
  ({ index: 0, name: 't', unicodes: [], advanceWidth: 500, contours: [{ points: pts.map(([x, y]) => ({ x, y, on: true })) }] }) as unknown as Glyph;

describe('dragging one square', () => {
  const g = sq([[0, 0], [100, 0], [100, 100], [50, 100], [0, 100]]);
  it('straightens a nearly horizontal line to 0°', () => {
    const r = snapPointDrag(g, '0:1', { x: 120, y: 3 }, 5);
    expect(r.pos).toEqual({ x: 120, y: 0 });
    expect(r.angles.some((a) => a.straight && Math.round(a.deg) === 0)).toBe(true);
  });
  it('reports the angle of a slanted line', () => {
    const r = snapPointDrag(g, '0:1', { x: 100, y: 50 }, 5);
    expect(r.angles.find((a) => a.from.x === 0)!.deg).toBeCloseTo(lineDegrees({ x: 0, y: 0 }, { x: 100, y: 50 }));
  });
  it('lands on a neighbouring square and the two join', () => {
    const r = snapPointDrag(g, '0:3', { x: 97, y: 102 }, 5);
    expect(r.onto).toBe('0:2');
    const moved = { ...g, contours: [{ points: g.contours[0].points.map((p, i) => (i === 3 ? { ...p, ...r.pos } : p)) }] } as Glyph;
    const joined = joinIfTouching(moved, '0:3');
    expect(joined.contours[0].points).toHaveLength(4);
  });
});
