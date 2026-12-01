/** glyf/loca encoder: cubic model → quadratic TrueType outlines. */
import type { Glyph } from '../../core/glyph';
import { segments } from '../../core/glyph';
import { cubicToQuads } from '../../core/bezier';
import { EMPTY_RECT, includePoint, type Rect, isEmptyRect } from '../../core/geometry';
import { forEachChunked, type ProgressFn } from '../../core/progress';
import { BinaryWriter } from '../binary';
import { SFNT_TRUETYPE } from '../sfnt';
import { type OutlineEncoder, type EncodedOutlines, roundCoord } from './outlineEncoder';

interface TTPoint {
  x: number;
  y: number;
  on: boolean;
}

/** Convert one glyph into TrueType contours (integer coordinates). */
export const toTrueTypeContours = (g: Glyph, tolerance = 0.5): TTPoint[][] => {
  const out: TTPoint[][] = [];
  for (const c of g.contours) {
    if (c.points.length < 2) continue;
    const pts: TTPoint[] = [];
    const push = (x: number, y: number, on: boolean) => {
      const p = { x: roundCoord(x), y: roundCoord(y), on };
      const last = pts[pts.length - 1];
      if (last && last.on && on && last.x === p.x && last.y === p.y) return;
      pts.push(p);
    };
    const start = c.points[0];
    push(start.x, start.y, true);
    for (const s of segments(c)) {
      if (s.kind === 'cubic') {
        for (const [q, end] of cubicToQuads(s.from, s.c1, s.c2, s.to, tolerance)) {
          push(q.x, q.y, false);
          push(end.x, end.y, true);
        }
      } else push(s.to.x, s.to.y, true);
    }
    // The last segment ends at the start point; TrueType closes implicitly.
    const last = pts[pts.length - 1];
    if (pts.length > 1 && last.on && last.x === pts[0].x && last.y === pts[0].y) pts.pop();
    if (pts.length > 0) out.push(pts);
  }
  return out;
};

const encodeGlyph = (contours: TTPoint[][]): { bytes: Uint8Array; bounds: Rect; points: number } => {
  let bounds = EMPTY_RECT;
  for (const c of contours) for (const p of c) bounds = includePoint(bounds, p);
  if (contours.length === 0 || isEmptyRect(bounds)) return { bytes: new Uint8Array(0), bounds: EMPTY_RECT, points: 0 };

  const w = new BinaryWriter(256);
  w.i16(contours.length).i16(bounds.xMin).i16(bounds.yMin).i16(bounds.xMax).i16(bounds.yMax);
  let end = -1;
  for (const c of contours) w.u16((end += c.length));
  w.u16(0); // no instructions

  const flat = contours.flat();
  const flags: number[] = [];
  const xs = new BinaryWriter(flat.length * 2);
  const ys = new BinaryWriter(flat.length * 2);
  let px = 0, py = 0;
  for (const p of flat) {
    let f = p.on ? 1 : 0;
    const dx = p.x - px, dy = p.y - py;
    if (dx === 0) f |= 0x10;
    else if (Math.abs(dx) <= 255) {
      f |= 0x02 | (dx > 0 ? 0x10 : 0);
      xs.u8(Math.abs(dx));
    } else xs.i16(dx);
    if (dy === 0) f |= 0x20;
    else if (Math.abs(dy) <= 255) {
      f |= 0x04 | (dy > 0 ? 0x20 : 0);
      ys.u8(Math.abs(dy));
    } else ys.i16(dy);
    flags.push(f);
    px = p.x;
    py = p.y;
  }
  for (const f of flags) w.u8(f);
  w.bytes(xs.toBytes()).bytes(ys.toBytes()).padTo4();
  return { bytes: w.toBytes(), bounds, points: flat.length };
};

export class TrueTypeEncoder implements OutlineEncoder {
  readonly sfntVersion = SFNT_TRUETYPE;

  async encode(glyphs: readonly Glyph[], _info: unknown, progress: ProgressFn): Promise<EncodedOutlines> {
    const glyf = new BinaryWriter(1 << 16);
    const offsets: number[] = [];
    const bounds: Rect[] = [];
    let maxPoints = 0, maxContours = 0;
    await forEachChunked(glyphs, (g) => {
      const contours = toTrueTypeContours(g);
      const enc = encodeGlyph(contours);
      offsets.push(glyf.length);
      glyf.bytes(enc.bytes);
      bounds.push(enc.bounds);
      maxPoints = Math.max(maxPoints, enc.points);
      maxContours = Math.max(maxContours, contours.length);
    }, progress);
    offsets.push(glyf.length);

    const loca = new BinaryWriter(offsets.length * 4);
    for (const o of offsets) loca.u32(o);

    const maxp = new BinaryWriter(32);
    maxp.u32(0x00010000).u16(glyphs.length).u16(maxPoints).u16(maxContours);
    maxp.u16(0).u16(0).u16(2); // composite points/contours, maxZones
    for (let i = 0; i < 8; i++) maxp.u16(0);

    return {
      tables: new Map([['glyf', glyf.toBytes()], ['loca', loca.toBytes()]]),
      bounds,
      maxp: maxp.toBytes(),
      locFormat: 1,
    };
  }
}
