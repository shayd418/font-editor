import { useEffect, useState } from 'react';
import { useAppStore } from '../hooks';
import { Icon } from './Icon';
import { desktop, type DesktopBridge } from '../../platform/desktop';

type Ask = { kind: 'download'; latest: string; current: string; notes: string } | { kind: 'install'; latest: string };

/** "בדוק עדכונים": shown only in the desktop app. Asks before downloading and before installing. */
export function UpdateButton({ narrow }: { narrow: boolean }) {
  if (!desktop) return null;
  return <UpdateFlow bridge={desktop} narrow={narrow} />;
}

function UpdateFlow({ bridge, narrow }: { bridge: DesktopBridge; narrow: boolean }) {
  const store = useAppStore();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [version, setVersion] = useState('');
  useEffect(() => void bridge.version().then(setVersion), [bridge]);

  const check = async () => {
    const r = await store.runTask('בודק עדכונים…', async (progress) => {
      progress(0.3, 'פונה ל־GitHub');
      return bridge.checkForUpdates();
    });
    if (!r) return;
    if (r.status === 'available') setAsk({ kind: 'download', latest: r.latest, current: r.current, notes: plain(r.notes) });
    else if (r.status === 'latest') store.notify('info', `יש לך את הגרסה האחרונה (${r.current}).`);
    else if (r.status === 'dev') store.notify('info', 'בדיקת עדכונים פועלת רק בתוכנה המותקנת.');
    else store.notify('error', `לא הצלחתי לבדוק עדכונים: ${r.message}`);
  };

  const download = async (latest: string) => {
    setAsk(null);
    const r = await store.runTask(`מוריד את גרסה ${latest}`, (progress) =>
      bridge.downloadUpdate((f) => progress(f, `${Math.round(f * 100)}%`)),
    );
    if (r?.ok) setAsk({ kind: 'install', latest });
    else if (r) store.notify('error', `ההורדה נכשלה: ${r.message ?? ''}`);
  };

  return (
    <>
      <button className={narrow ? 'icon-btn' : 'btn'} onClick={check} title={`בדוק עדכונים${version ? ` · גרסה ${version}` : ''}`} aria-label="בדוק עדכונים">
        {narrow ? <Icon d="M12 4V1L8 5l4 4V6a6 6 0 11-6 6H4a8 8 0 108-8z" /> : 'בדוק עדכונים'}
      </button>
      {ask && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="upd-title">
          <div className="dialog">
            {ask.kind === 'download' ? (
              <>
                <h2 id="upd-title">יש גרסה חדשה: {ask.latest}</h2>
                <p className="muted">הגרסה שלך: {ask.current}. להוריד את העדכון עכשיו?</p>
                {ask.notes && <pre className="release-notes">{ask.notes}</pre>}
                <div className="dialog-actions">
                  <button className="btn primary" onClick={() => download(ask.latest)}>הורד</button>
                  <button className="btn" onClick={() => setAsk(null)}>לא עכשיו</button>
                </div>
              </>
            ) : (
              <>
                <h2 id="upd-title">העדכון ירד</h2>
                <p className="muted">להתקין את גרסה {ask.latest} ולהפעיל מחדש? שמור קודם עבודה פתוחה (ייצוא), כי התוכנה תיסגר.</p>
                <div className="dialog-actions">
                  <button className="btn primary" onClick={() => bridge.installUpdate()}>התקן והפעל מחדש</button>
                  <button className="btn" onClick={() => setAsk(null)}>אחר כך</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Release notes come as HTML from GitHub; show them as plain text. */
const plain = (html: unknown): string =>
  typeof html === 'string' ? html.replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim() : '';
