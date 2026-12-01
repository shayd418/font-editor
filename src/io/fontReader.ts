/** Load TTF / OTF / WOFF bytes into a FontData. */
import { parse } from 'opentype.js';
import type { FontData, OutlineFlavor } from '../core/fontDocument';
import type { Glyph } from '../core/glyph';
import { commandsToContours, type PathCommand } from '../core/pathCodec';
import { forEachChunked, nextFrame, type ProgressFn } from '../core/progress';
import { readTag, viewOf } from './binary';
import { readSfnt } from './sfnt';
import { decodeWoff } from './woff';

export class FontLoadError extends Error {}

/** Normalize any supported container to raw sfnt bytes. */
export const toSfnt = (bytes: Uint8Array): Uint8Array => {
  if (bytes.length < 12) throw new FontLoadError('הקובץ קטן מדי ואינו קובץ גופן.');
  const sig = readTag(viewOf(bytes), 0);
  if (sig === 'wOFF') return decodeWoff(bytes);
  if (sig === 'wOF2') throw new FontLoadError('קובצי WOFF2 עדיין לא נתמכים. אפשר לטעון TTF, OTF או WOFF.');
  if (sig === 'OTTO' || sig === 'true' || sig === '\u0000\u0001\u0000\u0000') return bytes;
  throw new FontLoadError('זה לא נראה כמו קובץ גופן (TTF, OTF או WOFF).');
};

export async function loadFont(bytes: Uint8Array, fileName: string, progress: ProgressFn): Promise<FontData> {
  progress(0.02, 'קורא את הקובץ');
  await nextFrame();
  const sfnt = toSfnt(bytes);
  const { tables } = readSfnt(sfnt);
  progress(0.1, 'מפענח טבלאות');
  await nextFrame();

  let font: any;
  try {
    font = parse(sfnt.buffer.slice(sfnt.byteOffset, sfnt.byteOffset + sfnt.byteLength), { lowMemory: false });
  } catch (e) {
    throw new FontLoadError(`לא הצלחתי לקרוא את הגופן: ${(e as Error).message}`);
  }
  const flavor: OutlineFlavor = tables.has('CFF ') || tables.has('CFF2') ? 'cff' : 'truetype';
  const count: number = font.glyphs.length;
  const glyphs: Glyph[] = new Array(count);
  const indices = Array.from({ length: count }, (_, i) => i);

  await forEachChunked(
    indices,
    (i) => {
      const g = font.glyphs.get(i);
      glyphs[i] = {
        index: i,
        name: g.name ?? `glyph${i}`,
        unicodes: g.unicodes ?? (g.unicode !== undefined ? [g.unicode] : []),
        advanceWidth: g.advanceWidth ?? 0,
        contours: commandsToContours((g.path?.commands ?? []) as PathCommand[]),
      };
    },
    (f) => progress(f, `טוען אותיות (${Math.round(((f - 0.15) / 0.85) * count)} מתוך ${count})`),
    { from: 0.15, to: 1 },
  );

  const os2 = font.tables.os2 ?? {};
  return {
    info: {
      familyName: font.getEnglishName?.('fontFamily') ?? font.names?.fontFamily?.en ?? fileName,
      styleName: font.getEnglishName?.('fontSubfamily') ?? 'Regular',
      unitsPerEm: font.unitsPerEm,
      ascender: font.ascender,
      descender: font.descender,
      xHeight: os2.sxHeight || undefined,
      capHeight: os2.sCapHeight || undefined,
    },
    glyphs,
    source: { fileName, flavor, tables },
  };
}
