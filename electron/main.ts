// Desktop app: runs the game server inside the app and shows the game in its own window.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, Menu, app, dialog, session, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { createGameServer } from '../server/server';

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

const DOWNLOADS = 'https://github.com/jholden/dark-era/releases/latest';
/** Fetches a new version in the background, and installs it when the game is closed. Without an internet connection nothing happens. */
function keepUpToDate() {
  if (!app.isPackaged) return;
  // A Mac only lets an app replace itself if it is signed with a paid certificate, so there the player downloads it himself.
  autoUpdater.autoDownload = process.platform !== 'darwin';
  if (process.platform === 'darwin') autoUpdater.on('update-available', async ({ version }) => {
    const { response } = await dialog.showMessageBox({ message: `Dark Era ${version} is out.`, buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1 });
    if (response === 0) void shell.openExternal(DOWNLOADS);
  });
  autoUpdater.on('error', (error) => console.error('No update:', error.message));
  autoUpdater.checkForUpdates().catch(() => {}); // the error handler has already told why
}

app.whenReady().then(async () => {
  const clientDir = join(__dirname, '../dist');
  const port = await listen(createGameServer(clientDir), PREFERRED_PORT)
    .catch(() => listen(createGameServer(clientDir), 0)); // port taken: use any free one
  const home = `http://${localAddress()}:${port}/`;

  // A friend's game is a page from another computer, so it gets no extra powers.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) => allow(permission === 'fullscreen'));
  const window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 640, show: false,
    title: 'Dark Era', icon: join(__dirname, '../dist/icon.png'), backgroundColor: '#14181a', autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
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
  await window.loadURL(home);
  keepUpToDate();
});

app.on('window-all-closed', () => app.quit());
