/** User preferences: pen model, overlays, auto-merge. Persisted per browser. */
import { Observable } from '../core/observable';
import { DEFAULT_PEN, type PenSettings } from '../core/pen/penSettings';

export interface ViewPrefs {
  showLengths: boolean;
  showThickness: boolean;
  showPen: boolean;
  autoMerge: boolean;
  /** Show measurements in mm (needs the letter height) instead of font units. */
  unitsMm: boolean;
}

const KEY = 'font-editor-settings-v1';

const load = (): { pen: PenSettings; view: ViewPrefs } => {
  const fallback = { pen: DEFAULT_PEN, view: { showLengths: true, showThickness: true, showPen: false, autoMerge: true, unitsMm: true } };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return raw ? { pen: { ...fallback.pen, ...raw.pen }, view: { ...fallback.view, ...raw.view } } : fallback;
  } catch {
    return fallback;
  }
};

export class SettingsStore extends Observable {
  pen: PenSettings;
  view: ViewPrefs;
  constructor() {
    super();
    const s = load();
    this.pen = s.pen;
    this.view = s.view;
  }
  setPen(patch: Partial<PenSettings>): void {
    this.pen = { ...this.pen, ...patch };
    this.save();
  }
  setView(patch: Partial<ViewPrefs>): void {
    this.view = { ...this.view, ...patch };
    this.save();
  }
  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ pen: this.pen, view: this.view }));
    } catch {
      /* storage may be unavailable */
    }
    this.emit();
  }
}

export const settingsStore = new SettingsStore();
