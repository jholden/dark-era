import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/server';
import type { ClientMessage, ServerMessage } from '../src/protocol';
import type { Loadout } from '../src/sim';

let server: ReturnType<typeof createGameServer>;
let sockets: WebSocket[];
beforeEach(async () => {
  sockets = [];
  server = createGameServer('.');
  await new Promise<void>((done) => server.listen(0, done));
});
afterEach(() => {
  sockets.forEach((s) => s.terminate());
  server.close();
});

function connect(room = 'test1') {
  const socket = new WebSocket(`ws://localhost:${(server.address() as AddressInfo).port}/ws?room=${room}`);
  sockets.push(socket);
  const received: ServerMessage[] = [];
  socket.on('message', (raw) => received.push(JSON.parse(raw.toString())));
  return {
    socket,
    send: (message: ClientMessage) => socket.send(JSON.stringify(message)),
    /** Waits for the first message, past or future, that matches. */
    async until<T extends ServerMessage['type']>(
      type: T, match: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true,
    ) {
      for (let i = 0; i < 12000; i++) {
        const found = received.find((m) => m.type === type && match(m as never));
        if (found) return found as Extract<ServerMessage, { type: T }>;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`no matching "${type}" message`);
    },
  };
}
const army: Loadout = ['infantry', 'infantry', 'infantry', 'sabers', 'lancers', 'artillery', null, null];

async function startMatch() {
  const a = connect();
  await a.until('lobby');
  const b = connect();
  await b.until('lobby');
  a.send({ type: 'ready', nation: 'france', loadout: army, reserves: [null] });
  await b.until('lobby', (m) => m.seats.some((s) => s.who === 'human' && s.ready));
  b.send({ type: 'ready', nation: 'britain', loadout: army, reserves: [null] });
  await Promise.all([a.until('start'), b.until('start')]);
  for (const player of [a, b]) player.send({ type: 'loaded' });
  return { a, b };
}

it('plays a match: orders obeyed, enemy orders refused, leaving forfeits, rematch works', { timeout: 15000 }, async () => {
  const { a, b } = await startMatch();
  const first = await a.until('state');
  const mine = first.view.recruits.find((r) => r.side === 'west')!;
  const [, startX, startZ] = first.view.men.find(([id]) => id === mine.id)!;

  b.send({ type: 'command', ids: [mine.id], command: { kind: 'move', x: -80, z: 0 } });
  a.send({ type: 'command', ids: [mine.id], command: { kind: 'move', x: 0, z: startZ } });
  await a.until('state', (m) => m.view.men.find(([id]) => id === mine.id)![1] > startX + 1);

  // The armies start out of each other's sight, so neither player may be told about the other's men.
  if (first.view.recruits.some((r) => r.side === 'east')) throw new Error('saw through the fog of war');

  b.socket.close();
  await a.until('state', (m) => m.view.winner === 'west');
  a.send({ type: 'rematch' });
  await a.until('lobby', (m) => !m.ready && m.seats.some((s) => s.who === 'empty'));
});

it('turns away a third player, bad armies, duplicate nations and garbage', async () => {
  const a = connect();
  await a.until('lobby');
  const b = connect();
  await b.until('lobby');
  await connect().until('error', (m) => m.fatal);

  a.socket.send('not json');
  a.socket.send('null');
  a.send({ type: 'ready', nation: 'france', loadout: ['general', null, null, null, null, null, null, null] as never, reserves: [null] });
  await a.until('error', (m) => m.message.includes('not allowed'));
  a.send({ type: 'ready', nation: 'france', loadout: army, reserves: [null] });
  await b.until('lobby', (m) => m.seats.some((s) => s.who === 'human' && s.ready));
  b.send({ type: 'ready', nation: 'france', loadout: army, reserves: [null] });
  await b.until('error', (m) => m.message.includes('already chose that nation'));
});

it('plays a match against the computer', async () => {
  const a = connect('solo1');
  await a.until('lobby');
  a.send({ type: 'chooseMap', map: 'lake' });
  a.send({ type: 'addComputer', difficulty: 'medium' });
  await a.until('lobby', (m) => m.seats.some((s) => s.who === 'computer') && m.map === 'lake');
  a.send({ type: 'ready', nation: 'britain', loadout: army, reserves: [null] });
  const start = await a.until('start');
  a.send({ type: 'loaded' });
  if (start.map !== 'lake') throw new Error('wrong map');
  if (start.armies.some((a) => a.side === 'east' && a.nation === 'britain')) throw new Error('computer took the wrong nation');
  // The computer advances, so its men come into view after a minute or so.
  await a.until('state', (m) => m.view.recruits.some((r) => r.side === 'east'));
}, 130000);

it('reports a taken port to the caller instead of crashing', async () => {
  const second = createGameServer('.');
  const code = await new Promise((done) => {
    second.on('error', (error: NodeJS.ErrnoException) => done(error.code));
    second.listen((server.address() as AddressInfo).port);
  });
  if (code !== 'EADDRINUSE') throw new Error(`unexpected ${code}`);
});
