// Playing with a friend anywhere by means of a short code. PeerJS, a free public service, introduces the two computers, and then they talk to each other directly.
import { Peer, type DataConnection } from 'peerjs';

declare const __BUILD__: string; // the same for both players only if they have the same version
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', LENGTH = 4; // no I or O, which look like 1 and 0
const PATIENCE = 20; // seconds
const idOf = (code: string) => `dark-era-${code}`;
const pickCode = () => Array.from(crypto.getRandomValues(new Uint32Array(LENGTH)), (n) => LETTERS[n % LETTERS.length]).join('');
/** What someone typed, as a code, or null if it can't be one. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[^A-Z]/g, '');
  return code.length === LENGTH && [...code].every((letter) => LETTERS.includes(letter)) ? code : null;
}

/** Opens a party and returns its code, and how to close it again. Whoever joins it is connected to this battle's `room` as if he sat at this computer. */
export function openParty(room: string): Promise<{ code: string; close(): void }> {
  return new Promise((resolve, reject) => {
    const code = pickCode(), peer = new Peer(idOf(code));
    const giveUp = setTimeout(() => { peer.destroy(); reject(new Error('timeout')); }, PATIENCE * 1000);
    peer.on('open', () => { clearTimeout(giveUp); resolve({ code, close: () => peer.destroy() }); });
    peer.on('error', (error) => {
      if (error.type !== 'unavailable-id' && error.type !== 'network' && error.type !== 'server-error' && error.type !== 'socket-error') return; // only one guest's trouble
      clearTimeout(giveUp);
      if (error.type === 'unavailable-id') { peer.destroy(); openParty(room).then(resolve, reject); } else reject(error); // someone else has this code: try another
    });
    peer.on('disconnected', () => setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 3000)); // so the code keeps working
    peer.on('connection', (guest) => guest.on('open', () => welcome(guest, room)));
  });
}
function welcome(guest: DataConnection, room: string) {
  if ((guest.metadata as { build?: string } | undefined)?.build !== __BUILD__) {
    void guest.send(JSON.stringify({ type: 'error', message: 'You and your friend have different versions of the game. Both of you need the newest one.', fatal: true }));
    setTimeout(() => guest.close(), 1000);
    return;
  }
  const seat = new WebSocket(room), early: string[] = [];
  seat.onopen = () => { for (const text of early) seat.send(text); };
  seat.onmessage = (event) => void guest.send(event.data);
  seat.onclose = () => setTimeout(() => guest.close(), 1000); // time for the last message to arrive
  guest.on('data', (text) => {
    if (typeof text !== 'string') return;
    if (seat.readyState === WebSocket.CONNECTING) early.push(text); else if (seat.readyState === WebSocket.OPEN) seat.send(text);
  });
  for (const gone of ['close', 'error'] as const) guest.on(gone, () => seat.close());
}

export interface Line { send(text: string): void; close(): void }
/** Joins the party with this code. Rejects with a reason to show if that doesn't work. */
export function joinParty(code: string, received: (text: string) => void, lost: () => void): Promise<Line> {
  return new Promise((resolve, reject) => {
    const peer = new Peer();
    let joined = false;
    const fail = (reason: string) => { if (joined) return; clearTimeout(giveUp); peer.destroy(); reject(new Error(reason)); };
    const giveUp = setTimeout(() => fail("Found no way to your friend's computer. Check the code, or try letting him create the party."), PATIENCE * 1000);
    peer.on('error', (error) => fail(error.type === 'peer-unavailable' ? 'There is no party with that code. Your friend has to keep his game open.' : "Couldn't reach the internet to find the party."));
    peer.on('open', () => {
      const host = peer.connect(idOf(code), { reliable: true, metadata: { build: __BUILD__ } });
      host.on('open', () => {
        joined = true;
        clearTimeout(giveUp);
        resolve({ send: (text) => void host.send(text), close: () => peer.destroy() });
      });
      host.on('data', (text) => { if (typeof text === 'string') received(text); });
      host.on('close', () => { if (joined) lost(); else fail('Your friend closed the party.'); });
    });
  });
}
