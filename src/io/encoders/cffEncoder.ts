/** CFF encoder (OpenType/PostScript outlines) using opentype.js's writer. */
import { Font, Glyph as OtGlyph, Path } from 'opentype.js';
import type { Glyph } from '../../core/glyph';
import { glyphBounds } from '../../core/glyph';
import type { FontInfo } from '../../core/fontDocument';
import { contoursToCommands } from '../../core/pathCodec';
import { type Rect, EMPTY_RECT } from '../../core/geometry';
import { forEachChunked, nextFrame, type ProgressFn } from '../../core/progress';
import { BinaryWriter } from '../binary';
import { readSfnt, SFNT_CFF } from '../sfnt';
import { type OutlineEncoder, type EncodedOutlines, roundCoord } from './outlineEncoder';

const roundGlyph = (g: Glyph): Glyph => ({
  ...g,
  contours: g.contours.map((c) => ({ points: c.points.map((p) => ({ x: roundCoord(p.x), y: roundCoord(p.y), on: p.on })) })),
});

export class CffEncoder implements OutlineEncoder {
  readonly sfntVersion = SFNT_CFF;

  async encode(glyphs: readonly Glyph[], info: FontInfo, progress: ProgressFn): Promise<EncodedOutlines> {
    const otGlyphs: unknown[] = [];
    const bounds: Rect[] = [];
    const used = new Set<string>();
    await forEachChunked(glyphs, (g0, i) => {
      const g = roundGlyph(g0);
      const path = new Path();
      path.commands = contoursToCommands(g.contours);
      let name = g.name || `glyph${i}`;
      while (used.has(name)) name += '_';
      used.add(name);
      otGlyphs.push(new OtGlyph({ name, unicodes: [...g.unicodes], unicode: g.unicodes[0], advanceWidth: g.advanceWidth, path }));
      const b = glyphBounds(g);
      bounds.push(g.contours.length ? { xMin: Math.floor(b.xMin), yMin: Math.floor(b.yMin), xMax: Math.ceil(b.xMax), yMax: Math.ceil(b.yMax) } : EMPTY_RECT);
    }, (f) => progress(f * 0.7));
    await nextFrame();
    const font = new Font({
      familyName: info.familyName,
      styleName: info.styleName,
      unitsPerEm: info.unitsPerEm,
      ascender: info.ascender,
      descender: info.descender,
      glyphs: otGlyphs,
    });
    const sfnt = new Uint8Array(font.toArrayBuffer());
    progress(1);
    const cff = readSfnt(sfnt).tables.get('CFF ')!;
    const maxp = new BinaryWriter(6).u32(0x00005000).u16(glyphs.length).toBytes();
    return { tables: new Map([['CFF ', cff]]), bounds, maxp, locFormat: 0 };
  }
}
