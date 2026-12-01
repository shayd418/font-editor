/**
 * The alphabet board: all 27 letters before and after "make writing font",
 * check everything (pen + gaps and touches), size calculator, and font ranking.
 */
import { useMemo, useState } from 'react';
import { useAppStore, useSettings } from '../hooks';
import { penContext } from '../penContext';
import { checkLetter, type PenCheck } from '../../core/pen/penPass';
import { makeWritingGlyph, type WritingResult } from '../../core/pen/penFix';
import { thinMaterialInside, checkPairs, type PairIssue } from '../../core/pen/spacing';
import { hebrewLetters, minimumLetterHeight } from '../../core/pen/sizing';
import { nextFrame } from '../../core/progress';
import { BatchCommand } from '../../core/history';
import { ReplaceGlyphCommand } from '../../core/fontDocument';
import { loadFont } from '../../io/fontReader';
import { LetterCanvas } from './LetterCanvas';

interface LetterState {
  before?: PenCheck;
  material?: number;
  writing?: WritingResult;
  materialAfter?: number;
}

export function AlphabetBoard({ onClose }: { onClose: () => void }) {
  const store = useAppStore();
  const { pen } = useSettings();
  const doc = store.doc!;
  const ctx = useMemo(() => penContext(doc, pen), [doc, pen]);
  const letters = useMemo(() => hebrewLetters(doc.glyphs), [doc, doc.glyphs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [state, setState] = useState<Record<string, LetterState>>({});
  const [pairs, setPairs] = useState<PairIssue[] | null>(null);
  const [minHeight, setMinHeight] = useState<number | null | undefined>(undefined);
  const [ranking, setRanking] = useState<Array<{ name: string; height: number | null }>>([]);
  const lines: [number, number] = [ctx.baseline, ctx.topLine];

  const checkAll = () =>
    store.runTask('בודק את כל האותיות', async (p) => {
      const next: Record<string, LetterState> = { ...state };
      for (let i = 0; i < letters.length; i++) {
        const { ch, glyph } = letters[i];
        p(i / (letters.length + 1), `בודק את ${ch}`);
        await nextFrame();
        const slot = next[ch]?.writing?.glyph ?? glyph;
        next[ch] = {
          ...next[ch],
          before: checkLetter(glyph, glyph, pen, ctx.mmPerUnit, ctx.baseline, ctx.topLine),
          material: thinMaterialInside(glyph, ctx.mmPerUnit, pen.minMaterialMm).spots.length,
          materialAfter: next[ch]?.writing ? thinMaterialInside(slot, ctx.mmPerUnit, pen.minMaterialMm).spots.length : undefined,
        };
      }
      p(0.97, 'בודק רווחים בין אותיות');
      await nextFrame();
      setPairs(checkPairs(letters.map((l) => ({ ch: l.ch, glyph: next[l.ch]?.writing?.glyph ?? l.glyph })), ctx.mmPerUnit, pen.minMaterialMm));
      setState(next);
    });

  const makeWritingFont = () =>
    store.runTask('יוצר גופן לכתיבה', async (p) => {
      const next: Record<string, LetterState> = { ...state };
      for (let i = 0; i < letters.length; i++) {
        const { ch, glyph } = letters[i];
        p(i / letters.length, `מתאים את ${ch}`);
        await nextFrame();
        const w = makeWritingGlyph(glyph, pen, ctx.mmPerUnit, ctx.baseline, ctx.topLine);
        next[ch] = { ...next[ch], before: w.before, writing: w, materialAfter: thinMaterialInside(w.glyph, ctx.mmPerUnit, pen.minMaterialMm).spots.length };
      }
      setPairs(checkPairs(letters.map((l) => ({ ch: l.ch, glyph: next[l.ch]?.writing?.glyph ?? l.glyph })), ctx.mmPerUnit, pen.minMaterialMm));
      setState(next);
    });

  const applyAll = () => {
    const cmds = letters
      .map((l) => ({ l, w: state[l.ch]?.writing }))
      .filter(({ w, l }) => w && w.changed && doc.glyph(l.glyph.index) === l.glyph)
      .map(({ l, w }) => new ReplaceGlyphCommand(doc, l.glyph, { ...w!.glyph, index: l.glyph.index }, 'גופן לכתיבה'));
    if (!cmds.length) return;
    store.history.run(new BatchCommand(cmds, 'צור גופן לכתיבה'));
    store.notify('info', `${cmds.length} אותיות הותאמו. אפשר לבטל בלחיצה אחת, ולייצא ל־TTF.`);
    setState({});
  };

  const calcSize = () =>
    store.runTask('מחשבון גודל', async (p) => {
      setMinHeight(await minimumLetterHeight(doc.glyphs, pen, p));
    });

  const rank = (files: FileList | null) => {
    if (!files?.length) return;
    store.runTask('מדרג גופנים', async (p) => {
      const rows: Array<{ name: string; height: number | null }> = [];
      const all = [{ name: doc.info.familyName, glyphs: doc.glyphs }];
      for (const f of Array.from(files)) {
        try {
          const data = await loadFont(new Uint8Array(await f.arrayBuffer()), f.name, () => {});
          all.push({ name: data.info.familyName, glyphs: data.glyphs });
        } catch (e) {
          store.notify('error', `${f.name}: ${(e as Error).message}`);
        }
      }
      for (let i = 0; i < all.length; i++) {
        const h = await minimumLetterHeight(all[i].glyphs, pen, (f, d) => p((i + f) / all.length, `${all[i].name}: ${d ?? ''}`));
        rows.push({ name: all[i].name, height: h });
      }
      setRanking(rows.sort((a, b) => (a.height ?? 1e9) - (b.height ?? 1e9)));
    });
  };

  const anyWriting = letters.some((l) => state[l.ch]?.writing?.changed);
  const f2 = (v?: number) => (v === undefined ? '—' : v.toFixed(2));

  return (
    <div className="board" role="dialog" aria-modal="true" aria-label="לוח אלף־בית">
      <header className="board-head">
        <div>
          <h2>לוח אלף־בית</h2>
          <small className="muted">
            {doc.info.familyName} · גובה {pen.letterHeightMm} מ״מ · {pen.nib === 'round' ? 'חוד עגול' : 'חוד שטוח'} {pen.nibWidthMm} מ״מ · קולמוס {pen.penAngleDeg}° · שבלונה {pen.stencilMm} מ״מ
          </small>
        </div>
        <div className="btn-row">
          <button className="btn" onClick={checkAll}>
            בדוק הכל
          </button>
          <button className="btn primary" onClick={makeWritingFont}>
            צור גופן לכתיבה
          </button>
          {anyWriting && (
            <button className="btn primary" onClick={applyAll}>
              החל על הגופן
            </button>
          )}
          <button className="btn" onClick={calcSize}>
            מחשבון גודל
          </button>
          <label className="btn file-btn">
            דירוג גופנים
            <input type="file" accept=".ttf,.otf,.woff" multiple hidden onChange={(e) => (rank(e.target.files), (e.target.value = ''))} />
          </label>
          <button className="icon-btn" onClick={onClose} aria-label="סגירה">
            ✕
          </button>
        </div>
      </header>

      {(minHeight !== undefined || ranking.length > 0 || pairs) && (
        <section className="board-results">
          {minHeight !== undefined && (
            <div className="result-card">
              <span>מחשבון גודל</span>
              <b>{minHeight === null ? 'לא עובר גם ב־40 מ״מ' : `הגופן עובר כמו שהוא מגובה ${minHeight} מ״מ`}</b>
              <small className="muted">{minHeight !== null && minHeight > pen.letterHeightMm ? `בגובה ${pen.letterHeightMm} מ״מ צריך התאמה, או להגדיל את האותיות.` : 'בגובה שבחרת לא צריך לעבות. פיצוי הצל עדיין מומלץ כדי שהכתב יישב על הקו.'}</small>
            </div>
          )}
          {ranking.length > 0 && (
            <div className="result-card">
              <span>דירוג גופנים לכתיבה (גובה מינימלי)</span>
              <ol>
                {ranking.map((r) => (
                  <li key={r.name}>
                    {r.name}: <b>{r.height === null ? 'מעל 40' : r.height} מ״מ</b>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {pairs && (
            <div className="result-card">
              <span>רווחים ונגיעות בין אותיות (חומר מינימלי {pen.minMaterialMm} מ״מ)</span>
              {pairs.length === 0 ? (
                <b className="ok">כל הזוגות בסדר</b>
              ) : (
                <>
                  <b className="bad">{pairs.length} זוגות קרובים מדי</b>
                  <small>
                    {pairs.slice(0, 12).map((p) => `${p.first}${p.second} ${Math.max(0, p.gapMm).toFixed(2)}`).join(' · ')}
                    {pairs.length > 12 ? ' …' : ''}
                  </small>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <div className="board-grid">
        {letters.map(({ ch, glyph }) => {
          const s = state[ch];
          const fix = s?.before?.nib.issues.filter((i) => i.severity === 'fix').length;
          const w = s?.writing;
          return (
            <article key={ch} className="letter-card" onClick={() => (store.selectGlyph(glyph.index), onClose())}>
              <h3>{ch}</h3>
              <div className="pair">
                <figure>
                  <LetterCanvas glyph={glyph} check={s?.before} lines={lines} size={132} />
                  <figcaption>
                    {s?.before ? (
                      <>
                        <span className={fix ? 'bad' : 'ok'}>{fix ? `${fix} לתיקון` : 'הקולמוס עובר'}</span>
                        <span>בסיס {f2(s.before.offsets.bottomMm)} · עליון {f2(s.before.offsets.topMm)}</span>
                        {s.material ? <span className="bad">{s.material} חומר דק</span> : null}
                      </>
                    ) : (
                      'לפני'
                    )}
                  </figcaption>
                </figure>
                {w && (
                  <figure>
                    <LetterCanvas glyph={w.glyph} check={w.after} ghost={glyph} lines={lines} size={132} />
                    <figcaption>
                      <span className={w.after.passes ? 'ok' : 'bad'}>{w.after.passes ? 'על הקו' : 'לבדוק'}</span>
                      <span>
                        בסיס {f2(w.after.offsets.bottomMm)} · עליון {f2(w.after.offsets.topMm)}
                      </span>
                      <span>תזוזה עד {w.maxMoveMm.toFixed(2)} מ״מ</span>
                      {s?.materialAfter ? <span className="bad">{s.materialAfter} חומר דק</span> : null}
                    </figcaption>
                  </figure>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <p className="muted small board-legend">
        סגול: הקולמוס לא עובר · אפור: עוקצים ופינות, לידיעה · כחול: מה שנכתב בפועל · כתום: החריץ אחרי התאמה · מקווקו: האות המקורית · אדום: קווי השורה. המספרים במ״מ. חיובי = הכתב נעצר לפני הקו.
      </p>
    </div>
  );
}
