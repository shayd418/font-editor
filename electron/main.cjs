// Desktop shell: one window that loads the built editor, native save dialog, and GitHub updates.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { autoUpdater } = require('electron-updater');

let win = null;

const createWindow = () => {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 360,
    minHeight: 500,
    title: 'עורך הגופנים',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // External links open in the default browser, never inside the editor.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
};

// One copy of the app at a time; a second launch focuses the first window.
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) (win.isMinimized() && win.restore(), win.focus());
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}

// ---- Files ----
ipcMain.handle('file:save', async (_e, filename, bytes) => {
  const ext = path.extname(filename).slice(1) || 'ttf';
  const r = await dialog.showSaveDialog(win, {
    title: 'שמירת גופן',
    defaultPath: filename,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (r.canceled || !r.filePath) return 'declined';
  await fs.writeFile(r.filePath, Buffer.from(bytes));
  return 'saved';
});

// ---- Updates (GitHub Releases). Nothing downloads or installs without the user's OK. ----
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;

ipcMain.handle('app:version', () => app.getVersion());

ipcMain.handle('update:check', async () => {
  if (!app.isPackaged) return { status: 'dev', current: app.getVersion() };
  try {
    const r = await autoUpdater.checkForUpdates();
    if (!r?.updateInfo) return { status: 'error', current: app.getVersion(), message: 'לא נמצא מידע על גרסאות ב־GitHub' };
    const latest = r?.updateInfo?.version;
    const available = !!latest && r.isUpdateAvailable !== false && latest !== app.getVersion();
    return { status: available ? 'available' : 'latest', current: app.getVersion(), latest, notes: r?.updateInfo?.releaseNotes ?? '' };
  } catch (e) {
    return { status: 'error', current: app.getVersion(), message: String(e?.message ?? e) };
  }
});

ipcMain.handle('update:download', async (e) => {
  const onProgress = (p) => e.sender.send('update:progress', p.percent / 100);
  autoUpdater.on('download-progress', onProgress);
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    return { ok: false, message: String(err?.message ?? err) };
  } finally {
    autoUpdater.off('download-progress', onProgress);
  }
});

ipcMain.handle('update:install', () => {
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
});
