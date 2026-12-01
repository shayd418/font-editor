/** The editable font: metadata, glyphs and the raw source tables kept for lossless export. */
import { Observable } from './observable';
import type { Glyph } from './glyph';
import type { Command } from './history';

export type OutlineFlavor = 'truetype' | 'cff';

export interface FontInfo {
  readonly familyName: string;
  readonly styleName: string;
  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  readonly xHeight?: number;
  readonly capHeight?: number;
}

export interface SourceFont {
  readonly fileName: string;
  readonly flavor: OutlineFlavor;
  /** Raw sfnt tables of the loaded file, by tag. */
  readonly tables: ReadonlyMap<string, Uint8Array>;
}

export interface FontData {
  readonly info: FontInfo;
  readonly glyphs: readonly Glyph[];
  readonly source: SourceFont;
}

export class FontDocument extends Observable {
  private _glyphs: Glyph[];
  private readonly original: readonly Glyph[];

  constructor(private readonly data: FontData) {
    super();
    this._glyphs = [...data.glyphs];
    this.original = data.glyphs;
  }

  get info(): FontInfo {
    return this.data.info;
  }
  get source(): SourceFont {
    return this.data.source;
  }
  get glyphs(): readonly Glyph[] {
    return this._glyphs;
  }

  glyph(index: number): Glyph | undefined {
    return this._glyphs[index];
  }

  /** True when the glyph differs from the loaded file (undo back to the original clears it). */
  isModified(index: number): boolean {
    return this._glyphs[index] !== this.original[index];
  }

  get modifiedCount(): number {
    return this._glyphs.reduce((n, g, i) => n + (g !== this.original[i] ? 1 : 0), 0);
  }

  replaceGlyph(glyph: Glyph): void {
    this._glyphs[glyph.index] = glyph;
    this.emit();
  }

  /** Map of code point → glyph index, built from the current glyphs. */
  cmap(): Map<number, number> {
    const m = new Map<number, number>();
    for (const g of this._glyphs) for (const u of g.unicodes) if (!m.has(u)) m.set(u, g.index);
    return m;
  }
}

/** The one command used for every glyph edit: swap a before/after snapshot (memento). */
export class ReplaceGlyphCommand implements Command {
  constructor(
    private readonly doc: FontDocument,
    private readonly before: Glyph,
    private readonly after: Glyph,
    readonly label: string,
  ) {}
  execute(): void {
    this.doc.replaceGlyph(this.after);
  }
  undo(): void {
    this.doc.replaceGlyph(this.before);
  }
}
