import { readFileSync } from 'node:fs';
import { loadFont } from '../src/io/fontReader';
import { DEFAULT_PEN, requiredWidthMm, shadowMm } from '../src/core/pen/penSettings';
import { penPass, mmPerUnitFor } from '../src/core/pen/penPass';
import { fitToPen } from '../src/core/pen/penFix';
import type { Glyph } from '../src/core/glyph';

describe('pen model (spec numbers)', () => {
  it('shadow widths match the spec', () => {
    expect(shadowMm({ ...DEFAULT_PEN, penAngleDeg: 70 })).toBeCloseTo(0.32, 2);
    expect(shadowMm({ ...DEFAULT_PEN, penAngleDeg: 60 })).toBeCloseTo(0.47, 2);
    expect(shadowMm({ ...DEFAULT_PEN, penAngleDeg: 45 })).toBeCloseTo(0.8, 1);
  });
  it('round 0.6 at 60°: standing line 0.6, lying line ~1.07', () => {
    expect(requiredWidthMm(DEFAULT_PEN, { x: 1, y: 0 })).toBeCloseTo(0.6, 2);
    expect(requiredWidthMm(DEFAULT_PEN, { x: 0, y: 1 })).toBeCloseTo(1.07, 2);
  });
  it('flat nib at 80°: standing lines need little, lying lines nearly the full width', () => {
    const s = { ...DEFAULT_PEN, nib: 'flat' as const, nibWidthMm: 1, nibThicknessMm: 0.1, includeShadow: false };
    expect(requiredWidthMm(s, { x: 1, y: 0 })).toBeLessThan(0.3);
    expect(requiredWidthMm(s, { x: 0, y: 1 })).toBeGreaterThan(0.95);
  });
});

const bar = (w: number, h: number): Glyph => ({
  index: 0, name: 'bar', unicodes: [], advanceWidth: 0,
  contours: [{ points: [{ x: 0, y: 0, on: true }, { x: 0, y: h, on: true }, { x: w, y: h, on: true }, { x: w, y: 0, on: true }] }],
});

describe('pen pass and fix', () => {
  const s = { ...DEFAULT_PEN, includeShadow: false };
  it('a standing bar narrower than the nib is purple, a wide one passes', () => {
    expect(penPass(bar(40, 600), s, 0.01).passes).toBe(false); // 0.4 mm < 0.6 mm
    expect(penPass(bar(80, 600), s, 0.01).passes).toBe(true);
  });
  it('fit widens the thin bar just enough and keeps it on the baseline', () => {
    const r = fitToPen(bar(40, 600), s, 0.01, { mode: 'symmetric', lockLines: [0] });
    expect(r.after.passes).toBe(true);
    const xs = r.glyph.contours[0].points.map((p) => p.x);
    const width = Math.max(...xs) - Math.min(...xs);
    expect(width).toBeGreaterThan(60);
    expect(width).toBeLessThan(70);
    expect(Math.min(...r.glyph.contours[0].points.map((p) => p.y))).toBe(0);
  });
  it('runs on the uploaded STaM font', async () => {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(readFileSync('/tmp/upl/stam.ttf'));
    } catch {
      return;
    }
    const data = await loadFont(bytes, 'stam.ttf', () => {});
    const mm = mmPerUnitFor(data.glyphs, 10, 577);
    const he = data.glyphs.find((g) => g.unicodes.includes(0x5d4))!;
    const t0 = performance.now();
    const p = penPass(he, DEFAULT_PEN, mm);
    console.log('ה', p.issues.map((i) => `${i.kind}:${i.extentMm.toFixed(2)}`).join(' '), (performance.now() - t0).toFixed(0), 'ms');
    
  }, 60000);
});

import { makeWritingGlyph } from '../src/core/pen/penFix';
import { glyphBounds } from '../src/core/glyph';
describe('written result lands on the line', () => {
  it('a lying bar is written exactly where the letter is, after shadow compensation', () => {
    // 1.5 mm tall, 6 mm long bar on the baseline; round 0.6 nib at 60°, hand from below.
    const g = bar(600, 150);
    const r = makeWritingGlyph(g, DEFAULT_PEN, 0.01, 0, 150);
    expect(glyphBounds(r.glyph).yMin).toBeCloseTo(-47, 0); // slot wall moved down by the 0.47 mm shadow
    expect(glyphBounds(r.glyph).yMax).toBeCloseTo(150, 5); // top wall untouched
    expect(Math.abs(r.after.offsets.bottomMm!)).toBeLessThan(0.04);
    expect(Math.abs(r.after.offsets.topMm!)).toBeLessThan(0.04);
    expect(r.after.passes).toBe(true);
  });
  it('without compensation the written bar stops above the baseline', () => {
    const r = makeWritingGlyph(bar(600, 150), DEFAULT_PEN, 0.01, 0, 150);
    expect(r.before.offsets.bottomMm!).toBeGreaterThan(0.4);
    expect(r.before.passes).toBe(false);
  });
});

import { thinMaterialInside, checkPairs } from '../src/core/pen/spacing';
describe('gaps and touches', () => {
  const two = (gap: number): Glyph => ({
    index: 0, name: 'two', unicodes: [], advanceWidth: 300 + gap,
    contours: [
      { points: [{ x: 0, y: 0, on: true }, { x: 0, y: 500, on: true }, { x: 100, y: 500, on: true }, { x: 100, y: 0, on: true }] },
      { points: [{ x: 100 + gap, y: 0, on: true }, { x: 100 + gap, y: 500, on: true }, { x: 200 + gap, y: 500, on: true }, { x: 200 + gap, y: 0, on: true }] },
    ],
  });
  it('flags thin material between two slots of one letter', () => {
    expect(thinMaterialInside(two(30), 0.01, 0.5).spots.length).toBeGreaterThan(0); // 0.3 mm
    expect(thinMaterialInside(two(80), 0.01, 0.5).spots.length).toBe(0); // 0.8 mm
  });
  it('flags letter pairs that come too close', () => {
    const g = { ...bar(100, 500), advanceWidth: 120 };
    expect(checkPairs([{ ch: 'a', glyph: g }], 0.01, 0.5)).toHaveLength(1); // 0.2 mm apart
    expect(checkPairs([{ ch: 'a', glyph: { ...g, advanceWidth: 200 } }], 0.01, 0.5)).toHaveLength(0);
  });
});
