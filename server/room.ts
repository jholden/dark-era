import type { WebSocket } from 'ws';
import { AI_LOADOUTS, commandArmy } from '../src/ai';
import { NATIONS, type ClientMessage, type Nation, type ServerMessage } from '../src/protocol';
import {
  TICK, createBattle, finish, giveOrder, isValidLoadout, otherSide, step,
  type Battle, type Loadout, type Order, type Side,
} from '../src/sim';

const TICKS_PER_AI_DECISION = 10;

interface Player {
  socket: WebSocket | null; // null for the computer
  side: Side;
  choice: { nation: Nation; loadout: Loadout } | null; // null until ready
}

export class Room {
  private players: Player[] = [];
  private battle: Battle | null = null;
  private timer: NodeJS.Timeout | undefined;
  private ticks = 0;

  get isEmpty() { return !this.players.some((p) => p.socket); }

  join(socket: WebSocket): boolean {
    if (this.players.length >= 2 || this.battle) return false;
    const side = this.players[0] ? otherSide(this.players[0].side) : 'attacker';
    const player: Player = { socket, side, choice: null };
    this.players.push(player);
    socket.on('message', (raw) => {
      const message = parse(raw.toString());
      if (message) this.handle(player, message);
    });
    this.sendLobby();
    return true;
  }

  leave(socket: WebSocket) {
    const leaver = this.players.find((p) => p.socket === socket);
    if (!leaver) return;
    this.players = this.players.filter((p) => p !== leaver);
    if (this.battle && !this.battle.winner) {
      finish(this.battle, otherSide(leaver.side), 'The enemy commander left the field.');
      this.endBattle([]);
    } else if (!this.battle) {
      this.sendLobby();
    }
  }

  private handle(player: Player, message: ClientMessage) {
    if (message.type === 'order') {
      if (!this.battle || !Array.isArray(message.orders)) return;
      for (const item of message.orders.slice(0, 20)) {
        if (item && isValidOrder(item.order)) giveOrder(this.battle, player.side, item.unitId, item.order);
      }
      return;
    }
    if (message.type === 'rematch') {
      if (!this.battle?.winner) return;
      this.battle = null;
      for (const p of this.players) p.choice = null;
      this.sendLobby();
      return;
    }
    if (this.battle) return;

    if (message.type === 'addComputer') {
      if (this.opponentOf(player)) return;
      this.players.push({ socket: null, side: otherSide(player.side), choice: null });
      this.sendLobby();
    } else if (message.type === 'swapSides') {
      if (this.players.some((p) => p.choice)) return; // loadouts were picked for a side
      for (const p of this.players) p.side = otherSide(p.side);
      this.sendLobby();
    } else if (message.type === 'ready') {
      if (!Object.hasOwn(NATIONS, message.nation) || !isValidLoadout(message.loadout)) {
        return send(player, { type: 'error', message: 'That army is not allowed.', fatal: false });
      }
      if (this.opponentOf(player)?.choice?.nation === message.nation) {
        return send(player, { type: 'error', message: 'Your opponent already chose that nation.', fatal: false });
      }
      player.choice = { nation: message.nation, loadout: message.loadout };
      const opponent = this.opponentOf(player);
      if (opponent && !opponent.socket) {
        opponent.choice = {
          nation: (Object.keys(NATIONS) as Nation[]).find((n) => n !== message.nation)!,
          loadout: AI_LOADOUTS[Math.floor(Math.random() * AI_LOADOUTS.length)],
        };
      }
      this.sendLobby();
      this.startIfReady();
    }
  }

  private startIfReady() {
    const attacker = this.players.find((p) => p.side === 'attacker')?.choice;
    const defender = this.players.find((p) => p.side === 'defender')?.choice;
    if (!attacker || !defender) return;
    this.battle = createBattle({ attacker: attacker.loadout, defender: defender.loadout });
    const nations = { attacker: attacker.nation, defender: defender.nation };
    for (const p of this.players) send(p, { type: 'start', side: p.side, nations });
    this.timer = setInterval(() => this.tick(), TICK * 1000);
  }

  private tick() {
    if (this.ticks++ % TICKS_PER_AI_DECISION === 0) {
      for (const p of this.players) if (!p.socket) commandArmy(this.battle!, p.side);
    }
    const shots = step(this.battle!, TICK);
    if (this.battle!.winner) this.endBattle(shots);
    else this.sendState(shots);
  }

  private endBattle(shots: ReturnType<typeof step>) {
    clearInterval(this.timer);
    this.sendState(shots);
  }

  private sendState(shots: ReturnType<typeof step>) {
    for (const p of this.players) send(p, { type: 'state', battle: this.battle!, shots });
  }

  private sendLobby() {
    for (const p of this.players) {
      const opponent = this.opponentOf(p);
      send(p, {
        type: 'lobby', side: p.side, ready: p.choice !== null,
        opponent: !opponent ? 'none' : opponent.socket ? 'human' : 'computer', opponentNation: opponent?.choice?.nation ?? null,
      });
    }
  }

  private opponentOf(player: Player) { return this.players.find((p) => p !== player); }
}

function send(player: Player, message: ServerMessage) {
  const { socket } = player;
  if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function parse(raw: string): ClientMessage | null {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

function isValidOrder(order: unknown): order is Order {
  if (typeof order !== 'object' || order === null) return false;
  const o = order as Order;
  if (o.kind === 'move') return Number.isFinite(o.x) && Number.isFinite(o.z);
  if (o.kind === 'attack') return Number.isInteger(o.targetId);
  return o.kind === 'idle';
}
