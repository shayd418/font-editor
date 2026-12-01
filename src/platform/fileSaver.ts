/** Saving files. The app depends on the FileSaver interface only (Dependency Inversion). */
import { zipSync } from 'fflate';
import { desktop, type DesktopBridge } from './desktop';

export interface FileSaver {
  save(filename: string, data: Uint8Array): Promise<'saved' | 'declined'>;
}

/** Plain browser download (used when running outside Claude). */
export class BrowserFileSaver implements FileSaver {
  async save(filename: string, data: Uint8Array) {
    const url = URL.createObjectURL(new Blob([data as BlobPart]));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return 'saved' as const;
  }
}

interface ClaudeDownloads {
  save(req: { filename: string; data: Blob | Uint8Array }): Promise<{ status: string }>;
}

const ALLOWED = new Set(['ttf', 'zip', 'svg', 'json', 'txt', 'png']);

/** Claude artifact downloads. Extensions outside the allowlist (otf, woff) are zipped. */
export class ClaudeFileSaver implements FileSaver {
  constructor(private readonly api: ClaudeDownloads) {}

  async save(filename: string, data: Uint8Array) {
    const ext = filename.split('.').pop()!.toLowerCase();
    const [name, bytes] = ALLOWED.has(ext) ? [filename, data] : [`${filename}.zip`, zipSync({ [filename]: data })];
    try {
      await this.api.save({ filename: name, data: new Blob([bytes as BlobPart]) });
      return 'saved' as const;
    } catch (e) {
      if ((e as { code?: string }).code === 'declined') return 'declined' as const;
      throw new Error((e as { message?: string }).message ?? 'השמירה נכשלה');
    }
  }
}

/** Desktop app: native "Save as" dialog, any format. */
export class DesktopFileSaver implements FileSaver {
  constructor(private readonly bridge: DesktopBridge) {}

  save(filename: string, data: Uint8Array) {
    return this.bridge.saveFile(filename, data);
  }
}

export const resolveFileSaver = async (): Promise<FileSaver> => {
  if (desktop) return new DesktopFileSaver(desktop);
  const claude = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (claude?.use) {
    try {
      const api = (await claude.use('downloads')) as ClaudeDownloads | null;
      if (api) return new ClaudeFileSaver(api);
    } catch {
      /* fall through */
    }
  }
  return new BrowserFileSaver();
};
