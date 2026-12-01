/** Pen and stencil settings, and "fit to pen" for the current letter. */
import { useMemo, useState } from 'react';
import { useAppStore, useSettings } from '../hooks';
import { shadowMm, requiredWidthMm, type PenSettings } from '../../core/pen/penSettings';
import { makeWritingGlyph, compensateShadow, type WritingResult } from '../../core/pen/penFix';
import { penContext } from '../penContext';
import { usePenCheck } from '../usePenCheck';

type NumKey = { [K in keyof PenSettings]: PenSettings[K] extends number ? K : never }[keyof PenSettings];

const Num = ({ k, label, unit, step = 0.05, min = 0 }: { k: NumKey; label: string; unit: string; step?: number; min?: number }) => {
  const s = useSettings();
  return (
    <label className="pen-field">
      <span>{label}</span>
      <span className="pen-input">
        <input type="number" inputMode="decimal" dir="ltr" step={step} min={min} value={s.pen[k]} onChange={(e) => Number.isFinite(+e.target.value) && s.setPen({ [k]: +e.target.value })} />
        <small>{unit}</small>
      </span>
    </label>
  );
};

export function PenPanel({ onClose, onBoard }: { onClose: () => void; onBoard: () => void }) {
  const store = useAppStore();
  const settings = useSettings();
  const pen = settings.pen;
  const doc = store.doc!;
  const glyph = store.currentGlyph !== null ? doc.glyph(store.currentGlyph) ?? null : null;
  const ctx = useMemo(() => penContext(doc, pen), [doc, pen]);
  const check = usePenCheck(glyph, null, pen, ctx, true);
  const [result, setResult] = useState<WritingResult | null>(null);

  const sh = shadowMm(pen);
  const standing = requiredWidthMm(pen, { x: 1, y: 0 });
  const lying = requiredWidthMm(pen, { x: 0, y: 1 });

  const fit = () => {
    if (!glyph) return;
    const r = makeWritingGlyph(glyph, pen, ctx.mmPerUnit, ctx.baseline, ctx.topLine);
    setResult(r);
    store.setPreview(r.changed ? r.glyph : null, glyph);
    settings.setView({ showPen: true });
  };
  const shadowOnly = () => {
    if (!glyph) return;
    const g = compensateShadow(glyph, pen, ctx.mmPerUnit);
    store.setPreview(g, glyph);
    setResult(null);
    settings.setView({ showPen: true });
  };
  const apply = () => {
    if (store.preview) store.commitGlyph(store.preview, 'התאמה לקולמוס');
    setResult(null);
  };
  const cancel = () => {
    store.setPreview(null);
    setResult(null);
  };
  const fixCount = check?.nib.issues.filter((i) => i.severity === 'fix').length ?? 0;
  const f2 = (v?: number) => (v === undefined ? '—' : `${v.toFixed(2)} מ״מ`);

  return (
    <aside className="drawer" aria-label="קולמוס ושבלונה">
      <div className="drawer-head">
        <h2>קולמוס ושבלונה</h2>
        <button className="icon-btn" onClick={onClose} aria-label="סגירה">
          ✕
        </button>
      </div>

      <section className="pen-section">
        <h3>השבלונה והאות</h3>
        <Num k="letterHeightMm" label="גובה האות (ה׳)" unit="מ״מ" step={0.5} min={2} />
        <Num k="stencilMm" label="עובי השבלונה" unit="מ״מ" />
        <Num k="minMaterialMm" label="חומר מינימלי בין חריצים" unit="מ״מ" />
      </section>

      <section className="pen-section">
        <h3>הקולמוס</h3>
        <div className="seg" role="radiogroup" aria-label="סוג החוד">
          {(['round', 'flat'] as const).map((n) => (
            <button key={n} role="radio" aria-checked={pen.nib === n} className={pen.nib === n ? 'on' : ''} onClick={() => settings.setPen({ nib: n })}>
              {n === 'round' ? 'חוד עגול (טוש, עט)' : 'חוד שטוח (קולמוס סת״ם)'}
            </button>
          ))}
        </div>
        <Num k="nibWidthMm" label={pen.nib === 'round' ? 'רוחב קו מינימלי (מפס ניסיון)' : 'רוחב החוד'} unit="מ״מ" />
        {pen.nib === 'flat' && (
          <>
            <Num k="nibThicknessMm" label="עובי החוד" unit="מ״מ" step={0.01} />
            <Num k="nibAngleDeg" label="זווית החוד" unit="°" step={1} />
          </>
        )}
        <Num k="penAngleDeg" label="זווית הקולמוס מהנייר" unit="°" step={1} min={20} />
        <label className="pen-field">
          <span>כיוון היד</span>
          <select value={pen.hand} onChange={(e) => settings.setPen({ hand: e.target.value as PenSettings['hand'] })}>
            <option value="bottom">מלמטה</option>
            <option value="bottom-right">מלמטה ומימין</option>
            <option value="bottom-left">מלמטה ומשמאל</option>
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={pen.includeShadow} onChange={(e) => settings.setPen({ includeShadow: e.target.checked })} />
          <span>כולל צל הדופן (מחשב את שיפוע הקולמוס)</span>
        </label>
        <div className="pen-summary">
          <div>
            <span>צל הדופן</span>
            <b>{sh.toFixed(2)} מ״מ</b>
          </div>
          <div>
            <span>קו עומד צריך</span>
            <b>{standing.toFixed(2)} מ״מ</b>
          </div>
          <div>
            <span>קו שוכב צריך</span>
            <b>{lying.toFixed(2)} מ״מ</b>
          </div>
        </div>
      </section>

      {glyph && (
        <section className="pen-section">
          <h3>האות הנוכחית: {glyph.unicodes.length ? String.fromCodePoint(glyph.unicodes[0]) : glyph.name}</h3>
          {check ? (
            <p className={check.passes ? 'ok' : 'bad'}>
              {check.passes ? 'הקולמוס עובר והכתב יושב על הקו.' : fixCount ? `${fixCount} מקומות שהקולמוס לא עובר בהם (בסגול).` : 'הקולמוס עובר, אבל הכתב לא יושב בדיוק על הקו.'}
              <br />
              <small>
                סטייה מקו הבסיס: {f2(check.offsets.bottomMm)} · מהקו העליון: {f2(check.offsets.topMm)}
              </small>
            </p>
          ) : (
            <p className="muted">בודק…</p>
          )}
          <div className="btn-row">
            <button className="btn primary" onClick={fit}>
              התאם לקולמוס
            </button>
            <button className="btn" onClick={shadowOnly} disabled={!pen.includeShadow}>
              הרחב לפי הקולמוס
            </button>
          </div>
          {store.preview && store.ghost && (
            <div className="preview-box">
              {result && (
                <p>
                  {result.changed ? `התזוזה הגדולה ביותר ${result.maxMoveMm.toFixed(2)} מ״מ. ` : 'אין מה לשנות. '}
                  אחרי: סטייה {f2(result.after.offsets.bottomMm)} למטה, {f2(result.after.offsets.topMm)} למעלה.
                  {result.after.nib.issues.some((i) => i.severity === 'fix') ? ' נשארו מקומות שצריך לתקן ידנית.' : ''}
                </p>
              )}
              <p className="muted small">על הקנבס: החריץ החדש, האות המקורית מקווקו, והכחול הוא מה שייכתב.</p>
              <div className="btn-row">
                <button className="btn primary" onClick={apply}>
                  החל על האות
                </button>
                <button className="btn" onClick={cancel}>
                  בטל
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="pen-section">
        <button className="btn wide" onClick={onBoard}>
          לוח אלף־בית: כל האותיות, צור גופן לכתיבה, מחשבון גודל
        </button>
      </section>
    </aside>
  );
}
