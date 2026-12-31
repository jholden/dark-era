import { createServer } from 'node:http';
import sirv from 'sirv';
import { WebSocketServer } from 'ws';
import { Room } from './room';

/** Serves the built client and hosts matches at /ws?room=NAME. */
export function createGameServer(clientDir: string) {
  const http = createServer(sirv(clientDir, { dev: true }));
  const sockets = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 });
  const rooms = new Map<string, Room>();
  // ws re-emits the HTTP server's errors here and would crash. Whoever calls listen() handles them.
  sockets.on('error', () => {});

  sockets.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate()); // 'close' follows and cleans up
    const name = new URL(request.url!, 'http://localhost').searchParams.get('room') ?? '';
    if (!/^[a-z0-9]{4,20}$/.test(name)) return socket.close();

    let room = rooms.get(name);
    if (!room) rooms.set(name, (room = new Room()));
    if (!room.join(socket)) {
      socket.send(JSON.stringify({ type: 'error', message: 'This battle is full, or has already begun.', fatal: true }));
      return socket.close();
    }
    socket.on('close', () => {
      room.leave(socket);
      if (room.isEmpty) rooms.delete(name);
    });
  });
  return http;
}
