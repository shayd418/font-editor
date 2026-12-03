import { useCallback, useEffect, useState } from 'react';
import { FontDocument } from '../core/fontDocument';
import { loadFont } from '../io/fontReader';
import { EXPORT_FORMATS } from '../io/exportFormats';
import { desktop } from '../platform/desktop';
import { appStore } from './appStore';

export interface StencilLink {
  readonly id: string;
  readonly name: string;
}

/**
 * Live link with the stencil studio: it sends a font here, the person edits it, and
 * "שמור וחזור" hands the edited TTF back. Only in the desktop app (shell 1.0.8+).
 */
export function useStencilLink() {
  const [link, setLink] = useState<StencilLink | null>(null);

  useEffect(() => {
    if (!desktop?.onLinkOpen) return;
    desktop.onLinkOpen(async (job) => {
      const data = await appStore.runTask(`פותח את ${job.name} מסטודיו השבלונות`, (p) => loadFont(job.bytes, `${job.name}.ttf`, p));
      if (!data) return;
      appStore.openDocument(new FontDocument(data));
      setLink({ id: job.id, name: job.name });
      appStore.notify('info', 'הגופן הגיע מסטודיו השבלונות. בסיום לחץ "שמור וחזור".');
    });
    desktop.onLinkCancel?.((id) => {
      setLink((l) => (l && l.id === id ? null : l));
      appStore.notify('info', 'סטודיו השבלונות ביטל את העריכה.');
    });
  }, []);

  const sendBack = useCallback(async () => {
    const doc = appStore.doc;
    if (!link || !doc || !desktop?.linkDone) return;
    const ttf = EXPORT_FORMATS.find((f) => f.id === 'ttf')!;
    const bytes = await appStore.runTask('מכין את הגופן לסטודיו השבלונות', (p) => ttf.build(doc, p, {}));
    if (!bytes) return;
    const ok = await desktop.linkDone(link.id, bytes);
    setLink(null);
    appStore.notify('info', ok ? 'נשלח! השינויים מופיעים עכשיו בסטודיו השבלונות.' : 'סטודיו השבלונות כבר לא מחכה לגופן הזה.');
  }, [link]);

  return { link, sendBack, unlink: () => setLink(null) };
}
