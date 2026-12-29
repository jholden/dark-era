import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, it } from 'vitest';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/server';
import type { ClientMessage, ServerMessage } from '../src/protocol';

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
      for (let i = 0; i < 300; i++) {
        const found = received.find((m) => m.type === type && match(m as never));
        if (found) return found as Extract<ServerMessage, { type: T }>;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`no matching "${type}" message`);
    },
  };
}
const army = { infantry: 5, cavalry: 2, artillery: 1 };

async function startMatch() {
  const a = connect();
  await a.until('lobby');
  const b = connect();
  await b.until('lobby');
  a.send({ type: 'ready', nation: 'france', loadout: army });
  await b.until('lobby', (m) => m.opponentNation === 'france');
  b.send({ type: 'ready', nation: 'britain', loadout: army });
  await Promise.all([a.until('start'), b.until('start')]);
  return { a, b };
}

it('plays a match: orders obeyed, enemy orders refused, leaving forfeits, rematch works', async () => {
  const { a, b } = await startMatch();
  const first = await a.until('state');
  const mine = first.battle.units.find((u) => u.side === 'attacker')!;

  b.send({ type: 'order', orders: [{ unitId: mine.id, order: { kind: 'move', x: -69, z: 0 } }] });
  a.send({ type: 'order', orders: [{ unitId: mine.id, order: { kind: 'move', x: 0, z: mine.z } }] });
  await b.until('state', (m) => m.battle.units.find((u) => u.id === mine.id)!.x > mine.x + 1);

  b.socket.close();
  await a.until('state', (m) => m.battle.winner === 'attacker');
  a.send({ type: 'rematch' });
  await a.until('lobby', (m) => !m.ready && m.opponent === 'none');
});

it('turns away a third player, bad armies, duplicate nations and garbage', async () => {
  const a = connect();
  await a.until('lobby');
  const b = connect();
  await b.until('lobby');
  await connect().until('error', (m) => m.fatal);

  a.socket.send('not json');
  a.socket.send('null');
  a.send({ type: 'ready', nation: 'france', loadout: { infantry: 99, cavalry: 0, artillery: 0 } });
  await a.until('error', (m) => m.message.includes('not allowed'));
  a.send({ type: 'ready', nation: 'france', loadout: army });
  await b.until('lobby', (m) => m.opponentNation === 'france');
  b.send({ type: 'ready', nation: 'france', loadout: army });
  await b.until('error', (m) => m.message.includes('already chose'));
});

it('plays a match against the computer', async () => {
  const a = connect('solo1');
  await a.until('lobby');
  a.send({ type: 'swapSides' });
  a.send({ type: 'addComputer' });
  await a.until('lobby', (m) => m.opponent === 'computer' && m.side === 'defender');
  a.send({ type: 'ready', nation: 'britain', loadout: army });
  const start = await a.until('start');
  if (start.nations.attacker !== 'france') throw new Error('computer took the wrong nation');
  const first = await a.until('state');
  const enemy = first.battle.units.find((u) => u.side === 'attacker')!;
  await a.until('state', (m) => m.battle.units.find((u) => u.id === enemy.id)!.x > enemy.x + 1);
});

it('reports a taken port to the caller instead of crashing', async () => {
  const second = createGameServer('.');
  const code = await new Promise((done) => {
    second.on('error', (error: NodeJS.ErrnoException) => done(error.code));
    second.listen((server.address() as AddressInfo).port);
  });
  if (code !== 'EADDRINUSE') throw new Error(`unexpected ${code}`);
});
