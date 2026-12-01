/** Export format registry. Adding a format = adding one entry (Open/Closed). */
import type { FontDocument } from '../core/fontDocument';
import type { ProgressFn } from '../core/progress';
import { buildFont, type BuildOptions } from './fontBuilder';
import { TrueTypeEncoder } from './encoders/trueTypeEncoder';
import { CffEncoder } from './encoders/cffEncoder';
import { encodeWoff } from './woff';

export interface ExportFormat {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly extension: string;
  build(doc: FontDocument, progress: ProgressFn, options: BuildOptions): Promise<Uint8Array>;
}

const ttf = (doc: FontDocument, p: ProgressFn, o: BuildOptions) => buildFont(doc, new TrueTypeEncoder(), p, o);

export const EXPORT_FORMATS: readonly ExportFormat[] = [
  {
    id: 'ttf',
    label: 'TTF',
    description: 'TrueType. מתאים לכל מערכת, לתוכנות חיתוך ולהתקנה במחשב.',
    extension: 'ttf',
    build: ttf,
  },
  {
    id: 'otf',
    label: 'OTF',
    description: 'OpenType עם עקומות PostScript, שומר על עקומות מעוקבות בלי המרה.',
    extension: 'otf',
    build: (doc, p, o) => buildFont(doc, new CffEncoder(), p, o),
  },
  {
    id: 'woff',
    label: 'WOFF',
    description: 'גופן דחוס לאתרי אינטרנט.',
    extension: 'woff',
    build: async (doc, p, o) => encodeWoff(await ttf(doc, (f) => p(f * 0.9), o)),
  },
];
