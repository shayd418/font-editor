import { readFileSync } from 'node:fs';
import { loadFont } from '../src/io/fontReader';
import { removeOverlaps } from '../src/core/boolean';
import { glyphBounds, type Glyph } from '../src/core/glyph';
import { rasterize } from '../src/core/pen/raster';

// Shapes lying exactly on top of each other (e.g. after joining points) must not stall the editor.
describe('no freeze on coincident outlines', async () => {
  const data = await loadFont(new Uint8Array(readFileSync(new URL('./fixtures/DejaVuSans.ttf', import.meta.url))), 'd', () => {});
  for (const ch of 'אסO') {
    it(`merges a doubled ${ch} quickly`, () => {
      const g = data.glyphs.find((x) => x.unicodes.includes(ch.codePointAt(0)!))!;
      const doubled = { ...g, contours: [...g.contours, ...g.contours.map((c) => ({ points: c.points.map((p) => ({ ...p, x: p.x + 0.001 })) }))] };
      const t = performance.now();
      removeOverlaps(doubled);
      expect(performance.now() - t).toBeLessThan(1500);
    });
  }
});

describe('doubled outline merges back to one', async () => {
  const data = await loadFont(new Uint8Array(readFileSync(new URL('./fixtures/DejaVuSans.ttf', import.meta.url))), 'd', () => {});
  it('O keeps its shape', () => {
    const g = data.glyphs.find((x) => x.unicodes.includes(0x4f))!;
    const doubled = { ...g, contours: [...g.contours, ...g.contours.map((c) => ({ points: c.points.map((p) => ({ ...p, x: p.x + 0.001 })) }))] };
    const r = removeOverlaps(doubled);
    const b = glyphBounds(g);
    const ink = (x: Glyph) => rasterize(x, b, 4, 2).data.reduce((n, v) => n + (v ? 1 : 0), 0);
    expect(Math.abs(ink(r) - ink(g)) / ink(g)).toBeLessThan(0.01);
  });
});
