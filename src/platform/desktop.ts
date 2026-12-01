/** The desktop (Electron) bridge from electron/preload.cjs. Absent in the browser. */
export type UpdateCheck =
  | { status: 'available'; current: string; latest: string; notes: string }
  | { status: 'latest'; current: string; latest?: string }
  | { status: 'dev'; current: string }
  | { status: 'error'; current: string; message: string };

export interface DesktopBridge {
  version(): Promise<string>;
  saveFile(filename: string, bytes: Uint8Array): Promise<'saved' | 'declined'>;
  checkForUpdates(): Promise<UpdateCheck>;
  downloadUpdate(onProgress: (fraction: number) => void): Promise<{ ok: boolean; message?: string }>;
  installUpdate(): Promise<void>;
}

export const desktop: DesktopBridge | undefined = (globalThis as unknown as { desktop?: DesktopBridge }).desktop;
