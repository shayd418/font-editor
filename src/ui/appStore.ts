/** Application state: open document, history, current glyph, running task. */
import { Observable } from '../core/observable';
import { History } from '../core/history';
import { FontDocument, ReplaceGlyphCommand } from '../core/fontDocument';
import type { Glyph } from '../core/glyph';
import { removeOverlaps } from '../core/boolean';
import { settingsStore } from './settingsStore';
import type { ProgressFn } from '../core/progress';

export interface TaskState {
  readonly label: string;
  readonly fraction: number;
  readonly detail?: string;
}

export interface Toast {
  readonly id: number;
  readonly kind: 'info' | 'error';
  readonly text: string;
}

export class AppStore extends Observable {
  doc: FontDocument | null = null;
  readonly history = new History();
  currentGlyph: number | null = null;
  /** Uncommitted version of the current glyph shown on the canvas (drag, action or pen preview). */
  preview: Glyph | null = null;
  /** Outline drawn dashed for comparison (e.g. the original letter while previewing a pen fit). */
  ghost: Glyph | null = null;
  task: TaskState | null = null;
  toasts: Toast[] = [];
  private unsubDoc: (() => void) | null = null;
  private toastSeq = 0;

  constructor() {
    super();
    this.history.subscribe(() => this.emit());
  }

  openDocument(doc: FontDocument): void {
    this.unsubDoc?.();
    this.doc = doc;
    this.unsubDoc = doc.subscribe(() => this.emit());
    this.history.clear();
    const firstHebrew = doc.glyphs.find((g) => g.unicodes.some((u) => u >= 0x5d0 && u <= 0x5ea));
    this.currentGlyph = (firstHebrew ?? doc.glyphs.find((g) => g.contours.length) ?? doc.glyphs[0])?.index ?? null;
    this.emit();
  }

  selectGlyph(index: number): void {
    this.currentGlyph = index;
    this.preview = null;
    this.ghost = null;
    this.emit();
  }

  setPreview(g: Glyph | null, ghost: Glyph | null = null): void {
    this.preview = g;
    this.ghost = g ? ghost : null;
    this.emit();
  }

  /** Commit an edit to one glyph through history; optional auto-merge of touching shapes. */
  commitGlyph(after: Glyph, label: string): void {
    const doc = this.doc;
    if (!doc) return;
    const before = doc.glyph(after.index)!;
    const merged = settingsStore.view.autoMerge ? removeOverlaps(after) : after;
    this.preview = null;
    this.ghost = null;
    if (before !== merged) this.history.run(new ReplaceGlyphCommand(doc, before, merged, label));
    else this.emit();
  }

  /** Run a long operation behind the progress bar. One task at a time. */
  async runTask<T>(label: string, fn: (progress: ProgressFn) => Promise<T>): Promise<T | undefined> {
    if (this.task) return undefined;
    this.task = { label, fraction: 0 };
    this.emit();
    try {
      return await fn((fraction, detail) => {
        this.task = { label, fraction: Math.max(0, Math.min(1, fraction)), detail };
        this.emit();
      });
    } catch (e) {
      this.notify('error', (e as Error).message || String(e));
      return undefined;
    } finally {
      this.task = null;
      this.emit();
    }
  }

  notify(kind: Toast['kind'], text: string): void {
    const t = { id: ++this.toastSeq, kind, text };
    this.toasts = [...this.toasts, t];
    this.emit();
    setTimeout(() => this.dismiss(t.id), kind === 'error' ? 8000 : 4000);
  }

  dismiss(id: number): void {
    this.toasts = this.toasts.filter((t) => t.id !== id);
    this.emit();
  }
}

export const appStore = new AppStore();
