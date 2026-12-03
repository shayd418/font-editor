// The only bridge between the editor page and the computer. Exposes exactly these calls.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  version: () => ipcRenderer.invoke('app:version'),
  saveFile: (filename, bytes) => ipcRenderer.invoke('file:save', filename, bytes),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: (onProgress) => {
    const listener = (_e, fraction) => onProgress(fraction);
    ipcRenderer.on('update:progress', listener);
    return ipcRenderer.invoke('update:download').finally(() => ipcRenderer.removeListener('update:progress', listener));
  },
  installUpdate: () => ipcRenderer.invoke('update:install'),
  // Live link with the stencil studio.
  onLinkOpen: (fn) => ipcRenderer.on('link:open', (_e, job) => fn(job)),
  onLinkCancel: (fn) => ipcRenderer.on('link:cancel', (_e, id) => fn(id)),
  linkDone: (id, bytes) => ipcRenderer.invoke('link:done', id, bytes),
});
