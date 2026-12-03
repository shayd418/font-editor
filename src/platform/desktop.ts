/** The desktop (Electron) bridge from electron/preload.cjs. Absent in the browser. */
export type UpdateCheck =
  | { status: 'available'; current: string; latest: string; notes: string; kind: 'editor' | 'full' }
  | { status: 'latest'; current: string; latest?: string }
  | { status: 'dev'; current: string }
  | { status: 'error'; current: string; message: string };

/** What the stencil studio sends with a font: its size on paper and its pen. */
export interface LinkMeta {
  /** Millimetres per font unit at the size the text has in the studio. */
  mmPerUnit?: number;
  pen?: Partial<import('../core/pen/penSettings').PenSettings>;
}

export interface DesktopBridge {
  version(): Promise<string>;
  saveFile(filename: string, bytes: Uint8Array): Promise<'saved' | 'declined'>;
  checkForUpdates(): Promise<UpdateCheck>;
  downloadUpdate(onProgress: (fraction: number) => void): Promise<{ ok: boolean; kind?: 'editor' | 'full'; message?: string }>;
  installUpdate(): Promise<void>;
  /** Live link with the stencil studio (shell 1.0.8 and later). */
  onLinkOpen?(fn: (job: { id: string; name: string; bytes: Uint8Array; meta?: LinkMeta }) => void): void;
  onLinkCancel?(fn: (id: string) => void): void;
  linkDone?(id: string, bytes: Uint8Array): Promise<boolean>;
}

export const desktop: DesktopBridge | undefined = (globalThis as unknown as { desktop?: DesktopBridge }).desktop;
