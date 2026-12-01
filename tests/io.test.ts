import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'opentype.js';
import { loadFont } from '../src/io/fontReader';
import { FontDocument, ReplaceGlyphCommand } from '../src/core/fontDocument';
import { EXPORT_FORMATS } from '../src/io/exportFormats';
import { translatePoints } from '../src/core/glyph';
import { getName, readNameRecords } from '../src/io/nameTable';
import { readSfnt } from '../src/io/sfnt';
import { decodeWoff } from '../src/io/woff';

const SRC = new URL('./fixtures/DejaVuSans.ttf', import.meta.url);
const noop = () => {};

describe('font IO round trip', async () => {
  const bytes = new Uint8Array(readFileSync(SRC));
  const data = await loadFont(bytes, 'DejaVuSans.ttf', noop);
  const doc = new FontDocument(data);
  const alef = doc.glyphs.find((g) => g.unicodes.includes(0x5d0))!;
  const edited = translatePoints(alef, new Set(['0:0']), 40, 0);
  new ReplaceGlyphCommand(doc, alef, edited, 'move').execute();

  it('loads Hebrew glyphs', () => {
    expect(alef).toBeDefined();
    expect(doc.glyphs.length).toBeGreaterThan(5000);
  });

  for (const fmt of EXPORT_FORMATS) {
    it(`exports ${fmt.label} that re-parses with the edit and keeps layout tables`, async () => {
      const out = await fmt.build(doc, noop, { familyName: 'DejaVu Stencil' });
      writeFileSync(join(tmpdir(), `out.${fmt.extension}`), out);
      const sfnt = fmt.id === 'woff' ? decodeWoff(out) : out;
      const tables = readSfnt(sfnt).tables;
      expect(tables.has('GPOS')).toBe(true);
      expect(tables.has('GSUB')).toBe(true);
      expect(getName(tables.get('name')!, 1)).toBe('DejaVu Stencil');
      expect(readNameRecords(tables.get('name')!).length).toBeGreaterThan(3);
      const f = parse(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength));
      expect(f.glyphs.length).toBe(doc.glyphs.length);
      const g = f.charToGlyph('א');
      const first = g.path.commands[0];
      expect(first.x).toBe(Math.round(edited.contours[0].points[0].x));
      expect(g.advanceWidth).toBe(alef.advanceWidth);
    }, 60_000);
  }
});
