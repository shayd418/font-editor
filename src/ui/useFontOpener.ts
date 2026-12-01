import { useCallback } from 'react';
import { FontDocument } from '../core/fontDocument';
import { loadFont } from '../io/fontReader';
import { appStore } from './appStore';

/** Shared by the open button, the empty-state drop zone and drag-and-drop anywhere. */
export const useFontOpener = () =>
  useCallback(async (file: File | undefined) => {
    if (!file) return;
    if (appStore.doc?.modifiedCount) {
      // Built-in dialogs are blocked in the sandbox, so warn with a toast instead of confirm().
      appStore.notify('info', `נפתח גופן חדש. השינויים ב־${appStore.doc.info.familyName} לא יוצאו.`);
    }
    const data = await appStore.runTask(`פותח את ${file.name}`, async (p) => {
      p(0, 'קורא את הקובץ');
      const bytes = new Uint8Array(await file.arrayBuffer());
      return loadFont(bytes, file.name, p);
    });
    if (data) {
      appStore.openDocument(new FontDocument(data));
      appStore.notify('info', `נטענו ${data.glyphs.length} אותיות מ־${data.info.familyName}.`);
    }
  }, []);
