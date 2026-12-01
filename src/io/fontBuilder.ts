/**
 * Builds a complete sfnt from the document. Everything the editor does not touch
 * (cmap, OS/2, kerning, GSUB/GPOS, niqqud anchors…) is carried over from the source file.
 */
import type { FontDocument } from '../core/fontDocument';
import { isEmptyRect, unionRect, EMPTY_RECT } from '../core/geometry';
import type { ProgressFn } from '../core/progress';
import { BinaryWriter, cloneBytes } from './binary';
import { writeSfnt, type TableMap } from './sfnt';
import type { OutlineEncoder } from './encoders/outlineEncoder';
import { renameFamily } from './nameTable';

/** Tables that are invalid once outlines change, or replaced by the encoder. */
const DROPPED = new Set([
  'glyf', 'loca', 'CFF ', 'CFF2', 'VORG', 'maxp', 'hmtx',
  // TrueType hinting refers to point numbers
  'fpgm', 'prep', 'cvt ', 'hdmx', 'LTSH', 'VDMX', 'cvar',
  // variations and bitmaps no longer match the edited outlines
  'gvar', 'fvar', 'avar', 'HVAR', 'VVAR', 'MVAR', 'STAT',
  'sbix', 'CBDT', 'CBLC', 'EBDT', 'EBLC', 'EBSC', 'SVG ',
  'DSIG',
]);

export interface BuildOptions {
  readonly familyName?: string;
}

const secondsSince1904 = () => Math.floor(Date.now() / 1000) + 2082844800;

export async function buildFont(
  doc: FontDocument,
  encoder: OutlineEncoder,
  progress: ProgressFn,
  options: BuildOptions = {},
): Promise<Uint8Array> {
  const glyphs = doc.glyphs;
  const info = options.familyName ? { ...doc.info, familyName: options.familyName } : doc.info;
  const enc = await encoder.encode(glyphs, info, (f) => progress(f * 0.85));

  const tables: TableMap = new Map();
  for (const [tag, bytes] of doc.source.tables) if (!DROPPED.has(tag)) tables.set(tag, cloneBytes(bytes));
  for (const [tag, bytes] of enc.tables) tables.set(tag, bytes);
  tables.set('maxp', enc.maxp);

  // hmtx: one full metric per glyph; lsb = xMin.
  const hmtx = new BinaryWriter(glyphs.length * 4);
  let advMax = 0, minLsb = 0x7fff, minRsb = 0x7fff, maxExtent = -0x8000, all = EMPTY_RECT;
  glyphs.forEach((g, i) => {
    const b = enc.bounds[i];
    const adv = Math.max(0, Math.round(g.advanceWidth));
    advMax = Math.max(advMax, adv);
    const empty = isEmptyRect(b);
    const lsb = empty ? 0 : b.xMin;
    hmtx.u16(adv).i16(lsb);
    if (!empty) {
      all = unionRect(all, b);
      minLsb = Math.min(minLsb, b.xMin);
      minRsb = Math.min(minRsb, adv - b.xMax);
      maxExtent = Math.max(maxExtent, b.xMax);
    }
  });
  tables.set('hmtx', hmtx.toBytes());
  if (isEmptyRect(all)) all = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };

  const head = tables.get('head');
  if (!head) throw new Error('בגופן המקור חסרה טבלת head.');
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const date = secondsSince1904();
  hv.setUint32(28, Math.floor(date / 2 ** 32));
  hv.setUint32(32, date >>> 0);
  hv.setInt16(36, all.xMin);
  hv.setInt16(38, all.yMin);
  hv.setInt16(40, all.xMax);
  hv.setInt16(42, all.yMax);
  hv.setInt16(50, enc.locFormat);

  const hhea = tables.get('hhea');
  if (hhea) {
    const v = new DataView(hhea.buffer, hhea.byteOffset, hhea.byteLength);
    v.setUint16(10, advMax);
    v.setInt16(12, minLsb === 0x7fff ? 0 : minLsb);
    v.setInt16(14, minRsb === 0x7fff ? 0 : minRsb);
    v.setInt16(16, maxExtent === -0x8000 ? 0 : maxExtent);
    v.setUint16(34, glyphs.length);
  }

  if (options.familyName && tables.has('name')) {
    tables.set('name', renameFamily(tables.get('name')!, options.familyName, doc.info.styleName));
  }

  // post v2 glyph names must match glyph count; v3 (no names) is always valid.
  const post = tables.get('post');
  if (post && new DataView(post.buffer, post.byteOffset).getUint32(0) === 0x00020000 && encoder.sfntVersion !== 0x00010000) {
    const v3 = post.slice(0, 32);
    new DataView(v3.buffer).setUint32(0, 0x00030000);
    tables.set('post', v3);
  }

  progress(0.95);
  const out = writeSfnt(encoder.sfntVersion, tables);
  progress(1);
  return out;
}
