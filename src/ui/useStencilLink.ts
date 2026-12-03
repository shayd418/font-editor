import { useCallback, useEffect, useState } from 'react';
import { FontDocument } from '../core/fontDocument';
import { loadFont } from '../io/fontReader';
import { EXPORT_FORMATS } from '../io/exportFormats';
import { desktop } from '../platform/desktop';
import { appStore } from './appStore';
import { settingsStore } from './settingsStore';
import { referenceHeight } from '../core/pen/penPass';
import type { PenSettings } from '../core/pen/penSettings';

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
    desktop.onLinkOpen(async (raw) => {
      // older shells pass only id, name and bytes: the studio also tucks its numbers into the name, after \u0001
      const [name, extra] = raw.name.split('\u0001');
      let meta = raw.meta;
      if ((!meta || !Object.keys(meta).length) && extra) try { meta = JSON.parse(extra); } catch { meta = {}; }
      const job = { ...raw, name, meta };
      const data = await appStore.runTask(`פותח את ${job.name} מסטודיו השבלונות`, (p) => loadFont(job.bytes, `${job.name}.ttf`, p));
      if (!data) return;
      const doc = new FontDocument(data);
      // measure in the studio's millimetres: the same letter size and pen as there
      const m = job.meta ?? {};
      const patch: Partial<PenSettings> = {};
      if (m.pen) for (const k of ['nib', 'nibWidthMm', 'nibThicknessMm', 'nibAngleDeg', 'penAngleDeg', 'includeShadow', 'stencilMm', 'minMaterialMm'] as const) if (m.pen[k] !== undefined) (patch as Record<string, unknown>)[k] = m.pen[k];
      if (m.mmPerUnit && m.mmPerUnit > 0) patch.letterHeightMm = +(m.mmPerUnit * referenceHeight(doc.glyphs, doc.info.capHeight || doc.info.ascender * 0.7)).toFixed(3);
      if (Object.keys(patch).length) settingsStore.setPen(patch);
      if (m.mmPerUnit) settingsStore.setView({ unitsMm: true });
      appStore.openDocument(doc);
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
