/** Exact numbers for the selected points and the glyph's width. */
import type { ReactNode } from 'react';
import type { Glyph } from '../../core/glyph';
import { getPoint, parsePointKey, setPointPosition, translatePoints } from '../../core/glyph';
import { NumberField } from '../components/NumberField';
import { charLabel, unicodeLabel } from '../glyphPaths';

interface Props {
  glyph: Glyph;
  selection: ReadonlySet<string>;
  onCommit: (g: Glyph, label: string) => void;
  fmt: (u: number) => string;
  children?: ReactNode;
}

export function PointInspector({ glyph, selection, onCommit, children }: Props) {
  const keys = [...selection];
  const single = keys.length === 1 ? parsePointKey(keys[0]) : null;
  const p = single ? getPoint(glyph, single) : undefined;
  const pts = keys.map((k) => getPoint(glyph, parsePointKey(k))!).filter(Boolean);
  const minX = Math.min(...pts.map((q) => q.x)), minY = Math.min(...pts.map((q) => q.y));

  return (
    <div className="inspector">
      <div className="inspector-glyph">
        <span className="big-char">{charLabel(glyph) || '·'}</span>
        <span>
          <b>{glyph.name}</b>
          <small dir="ltr">{unicodeLabel(glyph)}</small>
        </span>
      </div>
      <NumberField label="רוחב" value={glyph.advanceWidth} onCommit={(v) => onCommit({ ...glyph, advanceWidth: Math.max(0, Math.round(v)) }, 'שינוי רוחב')} />
      {p && single && (
        <>
          <NumberField label="X" value={p.x} onCommit={(x) => onCommit(setPointPosition(glyph, single, { x, y: p.y }), 'מיקום נקודה')} />
          <NumberField label="Y" value={p.y} onCommit={(y) => onCommit(setPointPosition(glyph, single, { x: p.x, y }), 'מיקום נקודה')} />
          <span className="tag">{p.on ? 'נקודת פינה' : 'ידית עקומה'}</span>
        </>
      )}
      {pts.length > 1 && (
        <>
          <NumberField label="X" value={minX} onCommit={(x) => onCommit(translatePoints(glyph, selection, x - minX, 0), 'הזזת נקודות')} />
          <NumberField label="Y" value={minY} onCommit={(y) => onCommit(translatePoints(glyph, selection, 0, y - minY), 'הזזת נקודות')} />
          <span className="tag">{pts.length} נקודות נבחרו</span>
        </>
      )}
      {pts.length === 0 && <span className="muted">לחץ על נקודה, על קו, או בתוך האות כדי למדוד ולשנות</span>}
      {children}
    </div>
  );
}
