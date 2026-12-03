// Desktop shell: one window that loads the editor, native save dialog, and GitHub updates.
//
// Two kinds of update, both from GitHub Releases:
//  - Editor update (almost always): the release carries editor.html + editor.json. We download
//    that one file into the user's folder and reload the window. No installer, no restart.
//  - Shell update (rare, only when this file or the preload changes): editor.json says which
//    shell version the new editor needs. Then the full installer runs silently in the background.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const { autoUpdater } = require('electron-updater');
// The same HTTP client electron-updater uses for the installer (handles GitHub's redirects to storage).
const { ElectronHttpExecutor } = require('electron-updater/out/electronHttpExecutor');
const { CancellationToken } = require('builder-util-runtime');

const http = new ElectronHttpExecutor();
const getBuffer = (url) => http.downloadToBuffer(new URL(url), { cancellationToken: new CancellationToken(), headers: { 'Cache-Control': 'no-cache' } });
const getFile = (url, dest, onProgress) =>
  http.download(new URL(url), dest, { cancellationToken: new CancellationToken(), onProgress: (p) => onProgress(p.percent / 100) });

let win = null;
let installing = false;

// ---- Where the editor lives ----
const bundledEditor = path.join(__dirname, '..', 'dist', 'index.html');
const editorDir = () => path.join(app.getPath('userData'), 'editor');
const editorFile = () => path.join(editorDir(), 'index.html');
const editorMeta = () => path.join(editorDir(), 'editor.json');

/** Compare "1.2.3" versions: >0 when a is newer. */
const cmp = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

/** The editor version in use: a downloaded one if it is newer than the one inside the app. */
const currentEditor = () => {
  try {
    const meta = JSON.parse(fss.readFileSync(editorMeta(), 'utf8'));
    if (cmp(meta.version, app.getVersion()) > 0 && fss.existsSync(editorFile())) return { version: meta.version, file: editorFile() };
  } catch {
    /* none downloaded yet */
  }
  return { version: app.getVersion(), file: bundledEditor };
};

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
  win.loadFile(currentEditor().file);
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
  // Close at once: nothing is left to save, so skip Chromium's slow graceful shutdown.
  // (Not while a shell update is installing: the updater runs the installer on quit.)
  app.on('window-all-closed', () => (installing ? app.quit() : app.exit(0)));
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

// ---- Updates. Nothing downloads or changes without the user's OK. ----
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;

/** owner/repo from the app-update.yml that electron-builder writes into the installed app. */
const repo = () => {
  try {
    const y = fss.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const owner = /owner:\s*(\S+)/.exec(y)?.[1], name = /repo:\s*(\S+)/.exec(y)?.[1];
    return owner && name ? `${owner}/${name}` : null;
  } catch {
    return null;
  }
};
// FONT_EDITOR_UPDATE_BASE points the check at a local folder server for testing.
const latestAsset = (name) => `${process.env.FONT_EDITOR_UPDATE_BASE || `https://github.com/${repo()}/releases/latest/download`}/${name}`;

let pending = null; // what the last check found

ipcMain.handle('app:version', () => currentEditor().version);

ipcMain.handle('update:check', async () => {
  const current = currentEditor().version;
  if (!app.isPackaged || (!repo() && !process.env.FONT_EDITOR_UPDATE_BASE)) return { status: 'dev', current };
  try {
    const meta = JSON.parse((await getBuffer(latestAsset('editor.json'))).toString('utf8')); // { version, minShell, notes }
    if (cmp(meta.version, current) <= 0) return { status: 'latest', current };
    pending = cmp(meta.minShell || '0', app.getVersion()) > 0 ? { kind: 'full', ...meta } : { kind: 'editor', ...meta };
    return { status: 'available', current, latest: meta.version, notes: meta.notes || '', kind: pending.kind };
  } catch (e) {
    return { status: 'error', current, message: String(e?.message ?? e) };
  }
});

ipcMain.handle('update:download', async (e) => {
  const report = (f) => e.sender.send('update:progress', f);
  try {
    if (!pending) throw new Error('אין עדכון ממתין');
    if (pending.kind === 'editor') {
      await fs.mkdir(editorDir(), { recursive: true });
      const tmp = editorFile() + '.tmp';
      await getFile(latestAsset('editor.html'), tmp, report);
      const head = (await fs.readFile(tmp)).subarray(0, 200).toString('utf8').toLowerCase();
      if (!head.includes('<!doctype html')) throw new Error('הקובץ שהתקבל אינו העורך');
      await fs.rename(tmp, editorFile());
      await fs.writeFile(editorMeta(), JSON.stringify({ version: pending.version }));
      return { ok: true, kind: 'editor' };
    }
    // Shell update: full installer, downloaded through electron-updater.
    const onProgress = (p) => report(p.percent / 100);
    autoUpdater.on('download-progress', onProgress);
    try {
      await autoUpdater.checkForUpdates();
      await autoUpdater.downloadUpdate();
    } finally {
      autoUpdater.off('download-progress', onProgress);
    }
    return { ok: true, kind: 'full' };
  } catch (err) {
    return { ok: false, message: String(err?.message ?? err) };
  }
});

ipcMain.handle('update:install', () => {
  if (pending?.kind === 'editor') {
    pending = null;
    win.loadFile(currentEditor().file); // instant: just reload the window
    return;
  }
  // Silent install (no wizard), then the app starts again by itself.
  installing = true;
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
});

// ---- Live link with the stencil studio ----
// The stencil studio (another app on this computer) sends a font here to be edited, then waits
// for it to come back. Only this computer can reach the server (127.0.0.1).
const LINK_PORT = 47811;
const linkJobs = new Map(); // id -> { name, result: Buffer | null, cancelled }
const linkServer = require('node:http').createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname === '/ping') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ app: 'font-editor', link: 1 }));
  if (req.method === 'POST' && url.pathname === '/edit') {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 60e6) req.destroy();
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        const { id, name, ttf, meta } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!id || !ttf) throw new Error('bad request');
        linkJobs.set(String(id), { name: String(name || 'גופן'), result: null, cancelled: false });
        if (win) {
          win.webContents.send('link:open', { id: String(id), name: String(name || 'גופן'), bytes: new Uint8Array(Buffer.from(ttf, 'base64')), meta: meta && typeof meta === 'object' ? meta : {} });
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      } catch (e) {
        res.writeHead(400).end(String(e?.message ?? e));
      }
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/result') {
    const job = linkJobs.get(url.searchParams.get('id') || '');
    if (!job) return res.writeHead(404).end();
    if (job.cancelled) return res.writeHead(410).end();
    if (!job.result) return res.writeHead(204).end();
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ttf: job.result.toString('base64') }));
    return;
  }
  if (req.method === 'POST' && url.pathname === '/cancel') {
    const job = linkJobs.get(url.searchParams.get('id') || '');
    if (job) job.cancelled = true;
    if (win) win.webContents.send('link:cancel', url.searchParams.get('id'));
    return res.writeHead(204).end();
  }
  res.writeHead(404).end();
});
linkServer.on('error', () => {
  /* port taken: the live link is simply off */
});
app.whenReady().then(() => linkServer.listen(LINK_PORT, '127.0.0.1'));

ipcMain.handle('link:done', (_e, id, bytes) => {
  const job = linkJobs.get(String(id));
  if (!job || job.cancelled) return false;
  job.result = Buffer.from(bytes);
  return true;
});
