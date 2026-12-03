import { useRef, useState, useEffect } from 'react';
import { useAppStore, useMediaQuery } from './hooks';
import { useFontOpener } from './useFontOpener';
import { GlyphGrid } from './components/GlyphGrid';
import { GlyphEditor } from './editor/GlyphEditor';
import { PreviewStrip } from './components/PreviewStrip';
import { ProgressOverlay, Toasts } from './components/ProgressOverlay';
import { ExportDialog } from './components/ExportDialog';
import { Icon } from './components/Icon';
import { PenPanel } from './components/PenPanel';
import { AlphabetBoard } from './components/AlphabetBoard';
import { UpdateButton } from './components/UpdateButton';
import { useStencilLink } from './useStencilLink';

const ACCEPT = '.ttf,.otf,.woff,font/ttf,font/otf,font/woff';
type Tab = 'glyphs' | 'edit' | 'preview';

export function App() {
  const store = useAppStore();
  const open = useFontOpener();
  const stencil = useStencilLink();
  const fileInput = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [penOpen, setPenOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const narrow = useMediaQuery('(max-width: 820px)');
  const [tab, setTab] = useState<Tab>('glyphs');
  const doc = store.doc;
  const h = store.history;

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (store.doc?.modifiedCount) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [store]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    open(e.dataTransfer.files[0]);
  };

  return (
    <div
      className={`app ${narrow ? 'narrow' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      <header className="topbar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect x="3" y="3" width="26" height="26" rx="5" fill="var(--accent)" />
            <path d="M9 9h14v4h-5v10h-4V13H9z" fill="#fff" />
            <rect x="7" y="7" width="4" height="4" fill="#fff" stroke="var(--accent)" />
            <rect x="21" y="21" width="4" height="4" fill="#fff" stroke="var(--accent)" />
          </svg>
          <div>
            <b>
              עורך הגופנים <span className="app-version">גרסה {__APP_VERSION__}</span>
            </b>
            {doc && <small dir="auto">{doc.info.familyName} · {doc.info.styleName}</small>}
          </div>
        </div>
        <div className="actions">
          {doc && (
            <>
              <button className="icon-btn" disabled={!h.canUndo} onClick={() => h.undo()} title={h.undoLabel ? `ביטול: ${h.undoLabel} (Ctrl+Z)` : 'ביטול'} aria-label="ביטול">
                <Icon d="M12.5 8c-2.6 0-5 1-6.9 2.6L2 7v9h9l-3.6-3.6A8 8 0 0120.5 16l2.4-.8A10.5 10.5 0 0012.5 8z" />
              </button>
              <button className="icon-btn" disabled={!h.canRedo} onClick={() => h.redo()} title={h.redoLabel ? `חזרה: ${h.redoLabel} (Ctrl+Shift+Z)` : 'חזרה'} aria-label="חזרה">
                <Icon d="M11.5 8c2.6 0 5 1 6.9 2.6L22 7v9h-9l3.6-3.6A8 8 0 003.5 16l-2.4-.8A10.5 10.5 0 0111.5 8z" />
              </button>
            </>
          )}
          <button className={narrow ? 'icon-btn' : 'btn'} onClick={() => fileInput.current?.click()} aria-label="פתיחת גופן" title="פתיחת גופן">
            {narrow ? <Icon d="M4 4h6l2 2h8v12H4zm2 4v8h12V8z" /> : 'פתיחת גופן'}
          </button>
          {doc && (
            <button className={narrow ? 'icon-btn' : 'btn'} onClick={() => setPenOpen((v) => !v)} aria-pressed={penOpen} title="קולמוס ושבלונה" aria-label="קולמוס ושבלונה">
              {narrow ? <Icon d="M20.7 5.6l-2.3-2.3a1 1 0 00-1.4 0L4 16.3V20h3.7l13-13a1 1 0 000-1.4z" /> : 'קולמוס ושבלונה'}
            </button>
          )}
          {doc && stencil.link && (
            <button className="btn primary" onClick={stencil.sendBack} title={`מחזיר את ${stencil.link.name} לסטודיו השבלונות`}>
              שמור וחזור לסטודיו שבלונות
            </button>
          )}
          {doc && (
            <button className={stencil.link ? 'btn' : 'btn primary'} onClick={() => setExporting(true)}>
              ייצוא
            </button>
          )}
          <UpdateButton narrow={narrow} />
          <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={(e) => (open(e.target.files?.[0]), (e.target.value = ''))} />
        </div>
      </header>

      {!doc ? (
        <main className="empty">
          <button className={`dropzone ${dragging ? 'over' : ''}`} onClick={() => fileInput.current?.click()}>
            <svg viewBox="0 0 220 150" aria-hidden="true">
              <path className="ghost" d="M40 30h120v22h-40v70H95V52H40z" />
              {[[40, 30], [160, 30], [160, 52], [120, 52], [120, 122], [95, 122], [95, 52], [40, 52]].map(([x, y]) => (
                <rect key={`${x}-${y}`} x={x - 5} y={y - 5} width="10" height="10" className="h" />
              ))}
            </svg>
            <b>גרור לכאן קובץ גופן, או לחץ כדי לבחור</b>
            <span>TTF · OTF · WOFF</span>
          </button>
          <ul className="hints">
            <li>כל פינה באות מקבלת ריבוע שאפשר לגרור, כדי למתוח או לקצר קווים.</li>
            <li>ביטול וחזרה בלי הגבלה, ותצוגה מקדימה חיה של טקסט בעברית.</li>
            <li>הייצוא שומר על הקרנינג, הניקוד והליגטורות של הגופן המקורי.</li>
          </ul>
        </main>
      ) : narrow ? (
        <main className="mobile">
          <div className="mobile-view">
            {tab === 'glyphs' && <GlyphGrid onPicked={() => setTab('edit')} />}
            {tab === 'edit' && <GlyphEditor />}
            {tab === 'preview' && <PreviewStrip />}
          </div>
          <nav className="tabbar" aria-label="תצוגות">
            {(
              [
                ['glyphs', 'אותיות', 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z'],
                ['edit', 'עריכה', 'M3 17.2V21h3.8L17.8 10l-3.8-3.8zM20.7 7a1 1 0 000-1.4l-2.3-2.3a1 1 0 00-1.4 0l-1.8 1.8 3.8 3.8z'],
                ['preview', 'תצוגה', 'M12 5C7 5 2.7 8.1 1 12c1.7 3.9 6 7 11 7s9.3-3.1 11-7c-1.7-3.9-6-7-11-7zm0 11a4 4 0 110-8 4 4 0 010 8z'],
              ] as Array<[Tab, string, string]>
            ).map(([id, label, icon]) => (
              <button key={id} className={tab === id ? 'on' : ''} aria-current={tab === id} onClick={() => setTab(id)}>
                <Icon d={icon} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </main>
      ) : (
        <main className="workspace">
          <aside className="side">
            <GlyphGrid />
          </aside>
          <section className="center">
            <GlyphEditor />
            <PreviewStrip />
          </section>
        </main>
      )}

      {dragging && doc && <div className="drop-hint">שחרר כדי לפתוח את הגופן</div>}
      {doc && penOpen && <PenPanel onClose={() => setPenOpen(false)} onBoard={() => setBoardOpen(true)} />}
      {doc && boardOpen && <AlphabetBoard onClose={() => setBoardOpen(false)} />}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      <ProgressOverlay />
      <Toasts />
    </div>
  );
}
