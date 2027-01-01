// Electron can only update a Mac app that is signed with a paid certificate, so here the game fetches the new version and takes its own place.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { app, dialog, net, shell } from 'electron';

const run = promisify(execFile);
const FOLDER = 'dark-era-update';
let work = ''; // a new folder for every try, so that nothing left from an earlier one is in the way
const installer = () => join(work, 'Dark Era.dmg'), unpacked = () => join(work, 'Dark Era.app'), replaced = () => join(work, 'Old Dark Era.app');
/** Throws away what earlier updates left, such as the version before this one. If the game was closed in the middle of one, its disk image is still open and has to be let go first. */
async function tidy() {
  const temp = app.getPath('temp');
  for (const name of (await readdir(temp)).filter((entry) => entry.startsWith(FOLDER))) {
    await run('hdiutil', ['detach', join(temp, name, 'disk'), '-force'], { timeout: 20_000 }).catch(() => {}); // it usually isn't open
    await rm(join(temp, name), { recursive: true, force: true }).catch((error) => console.error('Left behind:', error)); // it doesn't matter
  }
}

const RELEASES = 'https://github.com/jholden/dark-era/releases', TRIES = 3;
export const MAC_DOWNLOAD = `${RELEASES}/latest/download/Dark-Era-mac-universal.dmg`;
export interface Release { version: string; url: string; sha512: string }
/** Looks up the newest version in the one small file that is published with it. The network may hiccup, so it asks a few times. */
export async function latestMacRelease(): Promise<Release> {
  for (let left = TRIES - 1; ; left--) try {
    const response = await net.fetch(`${RELEASES}/latest/download/latest-mac.yml`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const text = await response.text(), value = (name: string) => new RegExp(`${name}: *(\\S+)`).exec(text)?.[1];
    const version = value('version'), file = value('url'), sha512 = value('sha512');
    if (!version || !file || !sha512) throw new Error('GitHub sent something unexpected');
    return { version, url: `${RELEASES}/download/v${version}/${file}`, sha512 };
  } catch (error) {
    if (!left) throw error;
    await new Promise((resume) => setTimeout(resume, 2500));
  }
}
/** Whether version `a` came out after `b`. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number)), i = x.findIndex((part, k) => part !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** Fetches an installer, makes sure that it is the one that was published, and unpacks it. */
export async function fetchMacUpdate({ url, sha512 }: Release, progress: (percent: number) => void, unpacking: () => void) {
  await tidy();
  work = await mkdtemp(join(app.getPath('temp'), `${FOLDER}-`));
  const response = await net.fetch(url);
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
  unpacking();
  await unpack().catch((error) => console.error('Not unpacked:', error)); // he can still open the installer himself
}
async function unpack() {
  const disk = join(work, 'disk'), timeout = 180_000; // should the Mac never finish, he opens the installer himself
  await run('hdiutil', ['attach', installer(), '-nobrowse', '-readonly', '-noverify', '-noautoopen', '-mountpoint', disk], { timeout }); // it has been verified already
  try { await run('ditto', [join(disk, 'Dark Era.app'), unpacked()], { timeout }); }
  catch (error) { await rm(unpacked(), { recursive: true, force: true }); throw error; } // half a game is worse than none
  finally { await run('hdiutil', ['detach', disk, '-force'], { timeout }).catch((error) => console.error('Still open:', error)); }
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
