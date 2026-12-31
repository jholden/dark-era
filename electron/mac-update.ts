// Electron can only update a Mac app that is signed with a paid certificate, so here the game fetches the new version and takes its own place.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { app, dialog, shell } from 'electron';

const run = promisify(execFile);
const work = () => join(app.getPath('temp'), 'dark-era-update');
const installer = () => join(work(), 'Dark Era.dmg'), unpacked = () => join(work(), 'Dark Era.app'), replaced = () => join(work(), 'Old Dark Era.app');

/** Fetches an installer, makes sure that it is the one that was published, and unpacks it. */
export async function fetchMacUpdate(url: string, sha512: string, progress: (percent: number) => void) {
  await rm(work(), { recursive: true, force: true }); // the version before this one, too
  await mkdir(work(), { recursive: true });
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`The download answered ${response.status}`);
  const size = Number(response.headers.get('content-length')), hash = createHash('sha512');
  let had = 0, shown = 0;
  await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      hash.update(chunk);
      had += chunk.length;
      const percent = Math.floor((had / size) * 100);
      if (percent > shown) progress((shown = percent));
      yield chunk;
    }
  }, createWriteStream(installer()));
  if (hash.digest('base64') !== sha512) throw new Error('The download is damaged');
  await unpack().catch((error) => console.error('Not unpacked:', error)); // he can still open the installer himself
}
async function unpack() {
  const disk = join(work(), 'disk');
  await run('hdiutil', ['attach', installer(), '-nobrowse', '-readonly', '-mountpoint', disk]);
  try { await run('ditto', [join(disk, 'Dark Era.app'), unpacked()]); } finally { await run('hdiutil', ['detach', disk, '-force']); }
}

/** Puts the new version where this one is and starts it. If the Mac doesn't allow that, it opens the installer instead. */
export async function installMacUpdate() {
  const here = app.getPath('exe').split('/Contents/MacOS/')[0];
  try {
    await rename(here, replaced());
    try { await rename(unpacked(), here); } catch (error) { await rename(replaced(), here); throw error; }
    app.relaunch();
  } catch (error) {
    console.error('Not replaced:', error);
    await dialog.showMessageBox({ message: 'Your Mac wants you to finish the update', detail: 'A window opens next. Drag Dark Era into Applications and choose Replace. Then start the game again.', buttons: ['OK'] });
    await shell.openPath(installer());
  }
  app.quit();
}
