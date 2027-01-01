// Desktop app: runs the game server inside the app and shows the game in its own window.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, Menu, app, ipcMain, session, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { createGameServer } from '../server/server';
import { MAC_DOWNLOAD, fetchMacUpdate, installMacUpdate, isNewer, latestMacRelease } from './mac-update';
import type { UpdateState } from '../src/updates';

const PREFERRED_PORT = 3000;

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve((server.address() as AddressInfo).port));
  });
}

/** This computer's home-network address, so the invite link works for a friend on the same network. */
function localAddress(): string {
  const addresses = Object.values(networkInterfaces()).flat();
  return addresses.find((a) => a && a.family === 'IPv4' && !a.internal)?.address ?? 'localhost';
}

const isInvite = (link: string) => {
  const url = new URL(link);
  return url.protocol === 'http:' && url.pathname === '/' && url.searchParams.has('room');
};

// Some laptops would otherwise draw the whole game without their graphics chip, or on the slower of two.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('force_high_performance_gpu');

/** Fetches new versions in the background, and tells the menu about it. A new one is installed when the player asks for it, or else, except on a Mac, when he closes the game. */
function keepUpToDate(window: BrowserWindow, home: string) {
  if (!app.isPackaged) return;
  const version = app.getVersion(), mac = process.platform === 'darwin';
  let state: UpdateState = { step: 'checking', version };
  const isHome = () => window.webContents.getURL().startsWith(home); // a friend's page has no say in this
  const tell = (next: UpdateState) => { state = next; if (!window.isDestroyed() && isHome()) window.webContents.send('update', state); };
  let failures = 0;
  const failed = (error: Error) => {
    console.error('No update:', error);
    try { appendFileSync(join(app.getPath('userData'), 'update.log'), `${new Date().toISOString()} ${version} ${error.stack ?? error.message}\n`); } catch { /* then nobody can read it */ }
    tell({ step: 'failed', version, why: error.message.slice(0, 200), byHand: mac && ++failures > 1 });
  };
  const updateMac = async () => {
    const release = await latestMacRelease();
    if (!isNewer(release.version, version)) return tell({ step: 'latest', version });
    tell({ step: 'downloading', version, percent: 0 });
    await fetchMacUpdate(release, (percent) => tell({ step: 'downloading', version, percent }), () => tell({ step: 'unpacking', version }));
    tell({ step: 'ready', version, next: release.version });
  };
  const check = () => {
    tell({ step: 'checking', version });
    if (mac) updateMac().catch(failed); else autoUpdater.checkForUpdates().catch(() => {}); // its error handler has already told why
  };
  autoUpdater.on('update-not-available', () => tell({ step: 'latest', version }));
  autoUpdater.on('update-available', () => tell({ step: 'downloading', version, percent: 0 }));
  autoUpdater.on('download-progress', ({ percent }) => tell({ step: 'downloading', version, percent: Math.round(percent) }));
  autoUpdater.on('update-downloaded', (info) => tell({ step: 'ready', version, next: info.version }));
  autoUpdater.on('error', failed);
  ipcMain.on('update-watch', () => tell(state));
  ipcMain.on('update-act', () => {
    if (!isHome()) return;
    if (state.step === 'ready') {
      state = { step: 'checking', version }; // a second click does nothing
      if (mac) void installMacUpdate(); else autoUpdater.quitAndInstall();
    }
    else if (state.step === 'failed' && state.byHand) void shell.openExternal(MAC_DOWNLOAD);
    else if (state.step === 'latest' || state.step === 'failed') check();
  });
  check();
}

/** Keeps the player's name and settings in one small file. A friend's page may use it too, so that he keeps his name there. */
function rememberSettings() {
  const file = join(app.getPath('userData'), 'settings.json'), MOST = 4000; // characters
  ipcMain.on('saved-read', (event) => { try { event.returnValue = readFileSync(file, 'utf8'); } catch { event.returnValue = null; } }); // nothing saved yet
  ipcMain.on('saved-write', (_event, text: unknown) => {
    if (typeof text !== 'string' || text.length > MOST) return;
    try { writeFileSync(file, text); } catch (error) { console.error('Settings not saved:', error); }
  });
}

app.whenReady().then(async () => {
  rememberSettings();
  const clientDir = join(__dirname, '../dist');
  const port = await listen(createGameServer(clientDir), PREFERRED_PORT)
    .catch(() => listen(createGameServer(clientDir), 0)); // port taken: use any free one
  const home = `http://${localAddress()}:${port}/`;

  // A friend's game is a page from another computer, so it gets no extra powers.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) => allow(permission === 'fullscreen'));
  const window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 640, show: false,
    title: 'Dark Era', icon: join(__dirname, '../dist/icon.png'), backgroundColor: '#14181a', autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: join(__dirname, 'preload.cjs'), autoplayPolicy: 'no-user-gesture-required' },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => {
    if (!isInvite(event.url)) event.preventDefault();
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'Game',
      submenu: [
        { label: 'New Game', accelerator: 'CmdOrCtrl+N', click: () => void window.loadURL(home) },
        { role: 'togglefullscreen' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
  ]));
  window.once('ready-to-show', () => window.maximize()); // not before there is something to see
  // If a friend's computer can't be reached, come back rather than leave a blank window.
  window.webContents.on('did-fail-load', (_event, code, _description, failedUrl, isMainFrame) => {
    const ABORTED = -3;
    if (isMainFrame && code !== ABORTED && !failedUrl.startsWith(home)) void window.loadURL(`${home}?unreachable`);
  });
  keepUpToDate(window, home);
  await window.loadURL(home);
});

app.on('window-all-closed', () => app.quit());
