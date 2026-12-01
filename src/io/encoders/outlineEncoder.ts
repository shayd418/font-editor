/** Strategy interface: turn glyph outlines into an sfnt's outline tables. */
import type { Glyph } from '../../core/glyph';
import type { FontInfo } from '../../core/fontDocument';
import type { Rect } from '../../core/geometry';
import type { ProgressFn } from '../../core/progress';
import type { TableMap } from '../sfnt';

export interface EncodedOutlines {
  /** Outline tables to add (e.g. glyf+loca, or CFF). */
  readonly tables: TableMap;
  /** Bounds per glyph, as the outline format defines them. */
  readonly bounds: readonly Rect[];
  /** maxp table for this outline format. */
  readonly maxp: Uint8Array;
  /** head.indexToLocFormat value. */
  readonly locFormat: number;
}

export interface OutlineEncoder {
  readonly sfntVersion: number;
  encode(glyphs: readonly Glyph[], info: FontInfo, progress: ProgressFn): Promise<EncodedOutlines>;
}

export const roundCoord = (n: number): number => Math.round(n);
