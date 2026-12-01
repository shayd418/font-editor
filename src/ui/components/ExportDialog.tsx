/** Choose format and family name, then build with the progress bar and save. */
import { useState } from 'react';
import { EXPORT_FORMATS } from '../../io/exportFormats';
import { resolveFileSaver } from '../../platform/fileSaver';
import { useAppStore } from '../hooks';

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const store = useAppStore();
  const doc = store.doc!;
  const [formatId, setFormatId] = useState(EXPORT_FORMATS[0].id);
  const [family, setFamily] = useState(`${doc.info.familyName} Edit`);
  const format = EXPORT_FORMATS.find((f) => f.id === formatId)!;

  const run = async () => {
    onClose();
    const name = family.trim() || doc.info.familyName;
    const bytes = await store.runTask(`מייצא ${format.label}`, async (p) => {
      p(0, 'בונה את קובץ הגופן');
      return format.build(doc, (f) => p(f * 0.97, f < 0.85 ? 'ממיר קווי מתאר' : 'אורז טבלאות'), { familyName: name });
    });
    if (!bytes) return;
    try {
      const saver = await resolveFileSaver();
      const fileName = `${name.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-')}.${format.extension}`;
      const res = await saver.save(fileName, bytes);
      store.notify('info', res === 'saved' ? `הקובץ ${fileName} נשמר.` : 'השמירה בוטלה.');
    } catch (e) {
      store.notify('error', `השמירה נכשלה: ${(e as Error).message}`);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="export-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog">
        <h2 id="export-title">ייצוא הגופן</h2>
        <label className="field">
          <span>שם משפחת הגופן</span>
          <input value={family} onChange={(e) => setFamily(e.target.value)} dir="auto" />
          <small className="muted">שם חדש מאפשר להתקין את הגופן הערוך לצד המקורי.</small>
        </label>
        <div className="formats" role="radiogroup" aria-label="פורמט">
          {EXPORT_FORMATS.map((f) => (
            <button key={f.id} role="radio" aria-checked={f.id === formatId} className={`format ${f.id === formatId ? 'on' : ''}`} onClick={() => setFormatId(f.id)}>
              <b dir="ltr">.{f.extension}</b>
              <span>{f.description}</span>
            </button>
          ))}
        </div>
        <p className="muted small">קרנינג, ניקוד, ליגטורות ושאר הנתונים של הגופן המקורי נשמרים. הוראות רמזים (hinting) של TrueType מוסרות, כי הן כבר לא מתאימות לצורות הערוכות.</p>
        <div className="dialog-actions">
          <button className="btn primary" onClick={run}>ייצוא</button>
          <button className="btn" onClick={onClose}>ביטול</button>
        </div>
      </div>
    </div>
  );
}
