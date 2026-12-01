/** Live text preview using the edited glyphs. Hebrew lays out right to left. */
import { useMemo, useState } from 'react';
import { useAppStore } from '../hooks';
import { svgPathOf } from '../glyphPaths';

const RTL = /[֐-׿יִ-ﭏ]/;

export function PreviewStrip() {
  const store = useAppStore();
  const doc = store.doc!;
  const [text, setText] = useState('בראשית ברא אלהים את השמים ואת הארץ');
  const [size, setSize] = useState(56);
  const cmap = useMemo(() => doc.cmap(), [doc]);

  const chars = [...text];
  const rtl = RTL.test(chars.find((c) => /\p{L}/u.test(c)) ?? '');
  const visual = rtl ? [...chars].reverse() : chars;
  let x = 0;
  const items = visual.map((c, i) => {
    const gi = cmap.get(c.codePointAt(0)!);
    const g = gi !== undefined ? doc.glyph(gi) : undefined;
    const item = { key: i, g, x };
    x += g ? g.advanceWidth : doc.info.unitsPerEm * 0.3;
    return item;
  });
  const { ascender, descender } = doc.info;
  const h = ascender - descender;

  return (
    <div className="preview">
      <div className="preview-controls">
        <input value={text} onChange={(e) => setText(e.target.value)} aria-label="טקסט לתצוגה מקדימה" dir="auto" />
        <label className="size">
          <span>גודל</span>
          <input type="range" min={20} max={160} value={size} onChange={(e) => setSize(+e.target.value)} />
        </label>
      </div>
      <div className="preview-text" dir="ltr">
        <svg height={size} viewBox={`0 ${-ascender} ${Math.max(1, x)} ${h}`} style={{ width: (Math.max(1, x) / h) * size }} role="img" aria-label={text}>
          {items.map(({ key, g, x: gx }) =>
            g ? (
              <path
                key={key}
                d={svgPathOf(g)}
                transform={`translate(${gx} 0) scale(1 -1)`}
                className={g.index === store.currentGlyph ? 'current' : ''}
                onClick={() => store.selectGlyph(g.index)}
              />
            ) : null,
          )}
        </svg>
      </div>
    </div>
  );
}
