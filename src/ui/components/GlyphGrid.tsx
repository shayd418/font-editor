/** Virtualized, searchable grid of every glyph in the font. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Glyph } from '../../core/glyph';
import type { FontDocument } from '../../core/fontDocument';
import { useAppStore } from '../hooks';
import { svgPathOf, charLabel } from '../glyphPaths';

type Filter = 'all' | 'hebrew' | 'mapped' | 'edited';
const FILTERS: Array<[Filter, string]> = [
  ['all', 'הכל'],
  ['hebrew', 'עברית'],
  ['mapped', 'עם תו'],
  ['edited', 'נערכו'],
];

const isHebrew = (g: Glyph) => g.unicodes.some((u) => u >= 0x590 && u <= 0x5ff) || g.unicodes.some((u) => u >= 0xfb1d && u <= 0xfb4f);

const isHebrewLetter = (g: Glyph) => g.unicodes.some((u) => u >= 0x5d0 && u <= 0x5ea);

const matches = (g: Glyph, q: string): boolean => {
  if (!q) return true;
  const hex = q.match(/^(?:u\+|0x)?([0-9a-f]{4,6})$/i);
  if (hex && g.unicodes.includes(parseInt(hex[1], 16))) return true;
  if ([...q].length === 1 && g.unicodes.includes(q.codePointAt(0)!)) return true;
  return g.name.toLowerCase().includes(q.toLowerCase());
};

const Thumb = memo(function Thumb({ glyph, doc, selected, edited, onSelect }: { glyph: Glyph; doc: FontDocument; selected: boolean; edited: boolean; onSelect: (i: number) => void }) {
  const { ascender, descender } = doc.info;
  const h = ascender - descender;
  const w = Math.max(glyph.advanceWidth, h * 0.3);
  return (
    <button className={`cell ${selected ? 'selected' : ''}`} onClick={() => onSelect(glyph.index)} title={`${glyph.name}`} aria-label={`אות ${charLabel(glyph) || glyph.name}`}>
      <svg viewBox={`${-(w - glyph.advanceWidth) / 2 - h * 0.08} ${-ascender - h * 0.04} ${w + h * 0.16} ${h * 1.08}`} aria-hidden="true">
        <path d={svgPathOf(glyph)} transform="scale(1 -1)" />
      </svg>
      <span className="cell-label">{charLabel(glyph) || glyph.name}</span>
      {edited && <span className="dot" aria-label="נערך" />}
    </button>
  );
});

const CELL = 76;

export function GlyphGrid({ onPicked }: { onPicked?: () => void }) {
  const store = useAppStore();
  const doc = store.doc!;
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>(() => (doc.glyphs.some(isHebrew) ? 'hebrew' : 'all'));
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 300, h: 600, top: 0 });

  const list = useMemo(
    () => {
      const out = doc.glyphs.filter(
        (g) =>
          matches(g, q.trim()) &&
          (filter === 'all' || (filter === 'hebrew' && isHebrew(g)) || (filter === 'mapped' && g.unicodes.length > 0) || (filter === 'edited' && doc.isModified(g.index))),
      );
      // Letters before niqqud and cantillation marks.
      return filter === 'hebrew' ? [...out.filter(isHebrewLetter), ...out.filter((g) => !isHebrewLetter(g))] : out;
    },
    [doc, doc.glyphs, q, filter, store.getVersion()], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setSize((s) => ({ ...s, w: el.clientWidth, h: el.clientHeight })));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cols = Math.max(1, Math.floor(size.w / CELL));
  const rows = Math.ceil(list.length / cols);
  const first = Math.max(0, Math.floor(size.top / CELL) - 2);
  const last = Math.min(rows, Math.ceil((size.top + size.h) / CELL) + 2);
  const visible = list.slice(first * cols, last * cols);

  const pick = (i: number) => {
    store.selectGlyph(i);
    onPicked?.();
  };

  return (
    <div className="glyph-panel">
      <div className="glyph-search">
        <input type="search" placeholder="חיפוש: אות, שם או U+05D0" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש אותיות" />
        <div className="chips" role="radiogroup" aria-label="סינון">
          {FILTERS.map(([id, label]) => (
            <button key={id} role="radio" aria-checked={filter === id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </div>
        <small className="muted">{list.length} אותיות{doc.modifiedCount ? ` · ${doc.modifiedCount} נערכו` : ''}</small>
      </div>
      <div className="grid-scroll" ref={scroller} onScroll={(e) => setSize((s) => ({ ...s, top: (e.target as HTMLElement).scrollTop }))}>
        <div style={{ height: rows * CELL, position: 'relative' }}>
          <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, transform: `translateY(${first * CELL}px)` }}>
            {visible.map((g) => (
              <Thumb key={g.index} glyph={g} doc={doc} selected={g.index === store.currentGlyph} edited={doc.isModified(g.index)} onSelect={pick} />
            ))}
          </div>
        </div>
        {list.length === 0 && <p className="empty-note">לא נמצאו אותיות שמתאימות לחיפוש.</p>}
      </div>
    </div>
  );
}
